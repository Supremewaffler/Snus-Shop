// Shared helpers for the admin page (admin.js) and website orders (order.js):
// GitHub (menu.js and the private, encrypted data files), sign-in and phone notifications.
// (Files starting with "_" in /api are not deployed as their own endpoints by Vercel.)
//
// Vercel environment variables (Settings → Environment Variables), never put them in the code:
//   ADMIN_PASSWORD      the password for snusshop.pl/admin
//   GITHUB_TOKEN        fine-grained GitHub token, this repository only, "Contents: Read and write"
//   TELEGRAM_BOT_TOKEN  no longer used for Telegram, but KEEP IT: it is the key that locks the private
//                       stock and orders (they were saved with it). STOCK_KEY, if set, is used instead.
//   GITHUB_REPO         optional, default "supremewaffler/Snus-Shop"
"use strict";
var crypto = require("crypto");
var M = require("./_menu.js");

var GH_TOKEN = process.env.GITHUB_TOKEN || "";
var REPO = process.env.GITHUB_REPO || "supremewaffler/Snus-Shop";
// tolerate stray spaces or a different letter case in the variable name, and spaces around the value
function envLoose(name) {
  if (process.env[name]) return String(process.env[name]).trim();
  var want = name.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  var k = Object.keys(process.env).filter(function (n) { return n.replace(/[^A-Z0-9]/gi, "").toUpperCase() === want; })[0];
  return k ? String(process.env[k]).trim() : "";
}
var PASSWORD = envLoose("ADMIN_PASSWORD");
var KEY = (process.env.STOCK_KEY || "").trim() || (process.env.TELEGRAM_BOT_TOKEN || "").trim();
var MENU_FILE = "menu.js";
// The repository is public, so private data is stored encrypted and only these functions can read it.
// Commits that only touch data/ don't redeploy the site (vercel.json ignoreCommand).
var STOCK_FILE = "data/stock.enc", ORDERS_FILE = "data/orders.enc", PUSH_FILE = "data/push.enc";

function derive(label) { return crypto.createHash("sha256").update(label + ":" + KEY).digest(); }

// ---------- GitHub ----------
function gh(path, opts) {
  opts = opts || {};
  return fetch("https://api.github.com/repos/" + REPO + path, {
    method: opts.method || "GET",
    headers: { "Authorization": "Bearer " + GH_TOKEN, "Accept": "application/vnd.github+json", "User-Agent": "snus-shop-admin", "X-GitHub-Api-Version": "2022-11-28" },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  }).then(function (r) {
    return r.json().then(function (j) { if (!r.ok) { var e = new Error("GitHub " + r.status + ": " + (j.message || "")); e.status = r.status; throw e; } return j; });
  });
}
function readFile(path, ref) {
  return gh("/contents/" + path + (ref ? "?ref=" + ref : "")).then(function (j) {
    return { text: Buffer.from(j.content, "base64").toString("utf8"), sha: j.sha };
  });
}
function writeFile(path, text, sha, message) {
  var body = { message: message, content: Buffer.from(text, "utf8").toString("base64") };
  if (sha) body.sha = sha;
  return gh("/contents/" + path, { method: "PUT", body: body });
}
// Run a read-change-write step again if someone else saved the same file in between (GitHub 409).
function retry(fn, tries) {
  tries = tries || 3;
  return fn().catch(function (e) {
    if ((e.status === 409 || e.status === 422) && tries > 1) return retry(fn, tries - 1);
    throw e;
  });
}

function readMenu(ref) {
  return readFile(MENU_FILE, ref).then(function (f) { return { menu: M.fromFile(f.text), sha: f.sha }; });
}
function writeMenu(menu, sha, message) { return writeFile(MENU_FILE, M.toFile(menu), sha, message); }

// ---------- encrypted data files ----------
function encrypt(obj) {
  var iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", derive("snus-stock"), iv);
  var data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return "snus-stock-v1\n" + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64") + "\n";
}
function decrypt(text) {
  var raw = Buffer.from(String(text).split("\n")[1] || "", "base64");
  var d = crypto.createDecipheriv("aes-256-gcm", derive("snus-stock"), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
}
// → { data, sha, unreadable }. A missing file gives the empty value; a file locked with another key
// is reported as unreadable so it isn't silently overwritten.
function readData(path, empty) {
  return readFile(path).then(function (f) {
    try { return { data: Object.assign(empty(), decrypt(f.text)), sha: f.sha }; }
    catch (e) { return { data: empty(), sha: f.sha, unreadable: true }; }
  }, function (e) {
    if (e.status === 404) return { data: empty(), sha: null };
    throw e;
  });
}
function writeData(path, data, sha, message) { return writeFile(path, encrypt(data), sha, message); }

// stock: { stock: { "<line>-<flavour>": count } }
function readStock() { return readData(STOCK_FILE, function () { return { stock: {}, done: [] }; }); }
function writeStock(data, sha, message) { data.done = (data.done || []).slice(-200); return writeData(STOCK_FILE, data, sha, message); }
// orders: { orders: [{ id, at, items: [{ slug, title, qty }], ref, status: "new"|"sold"|"rejected", by, doneAt }] }
function readOrders() { return readData(ORDERS_FILE, function () { return { orders: [] }; }); }
function writeOrders(data, sha, message) {
  // keep every open order, and the 80 most recent decided ones
  var open = data.orders.filter(function (o) { return o.status === "new"; });
  var closed = data.orders.filter(function (o) { return o.status !== "new"; }).slice(-80);
  data.orders = open.concat(closed).sort(function (a, b) { return a.at - b.at; });
  return writeData(ORDERS_FILE, data, sha, message);
}
// phone notification subscriptions: { subs: [{ endpoint, who, at }] }
function readPush() { return readData(PUSH_FILE, function () { return { subs: [] }; }); }
function writePush(data, sha, message) { return writeData(PUSH_FILE, data, sha, message); }

// ---------- sign-in ----------
// After the password, the page gets a signed token (who + expiry) and sends it with every request.
function sessionKey() { return derive("snus-admin-session:" + PASSWORD); }
function sign(obj) {
  var body = Buffer.from(JSON.stringify(obj)).toString("base64url");
  return body + "." + crypto.createHmac("sha256", sessionKey()).update(body).digest("base64url");
}
function verify(token) {
  var parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  var want = crypto.createHmac("sha256", sessionKey()).update(parts[0]).digest();
  var got = Buffer.from(parts[1], "base64url");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { var s = JSON.parse(Buffer.from(parts[0], "base64url").toString()); return s.exp > Date.now() ? s : null; } catch (e) { return null; }
}
function checkPassword(pw) {
  var a = crypto.createHash("sha256").update(String(pw || "")).digest(), b = crypto.createHash("sha256").update(PASSWORD).digest();
  return !!PASSWORD && crypto.timingSafeEqual(a, b);
}

// ---------- phone notifications (Web Push) ----------
// The signing key pair is made from KEY, so there is no extra setting to manage.
// Notifications carry no content: the phone wakes the admin page's service worker, which asks
// /api/admin for the open orders and shows them.
var vapid = null;
function vapidKeys() {
  if (vapid) return vapid;
  var n = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
  var d = BigInt("0x" + derive("snus-vapid").toString("hex")) % (n - 1n) + 1n;
  var dBuf = Buffer.from(d.toString(16).padStart(64, "0"), "hex");
  var ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(dBuf);
  var pub = ecdh.getPublicKey();   // 65 bytes, uncompressed
  var key = crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", d: dBuf.toString("base64url"),
    x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") }, format: "jwk" });
  vapid = { publicKey: pub.toString("base64url"), privateKey: key };
  return vapid;
}
function vapidAuth(endpoint) {
  var k = vapidKeys(), aud = new URL(endpoint).origin;
  var head = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
  var claims = Buffer.from(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:admin@snusshop.pl" })).toString("base64url");
  var sig = crypto.sign("sha256", Buffer.from(head + "." + claims), { key: k.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return "vapid t=" + head + "." + claims + "." + sig + ", k=" + k.publicKey;
}
// Ping every subscribed phone; returns the endpoints that no longer exist (to forget them).
function pushAll(subs) {
  return Promise.all((subs || []).map(function (s) {
    return fetch(s.endpoint, { method: "POST", headers: { "TTL": "86400", "Urgency": "high", "Authorization": vapidAuth(s.endpoint), "Content-Length": "0" } })
      .then(function (r) { return r.status === 404 || r.status === 410 ? s.endpoint : null; }, function () { return null; });
  })).then(function (gone) { return gone.filter(Boolean); });
}

// for the setup error message: names only (never values) of settings that look related
function envHint() {
  var names = Object.keys(process.env).filter(function (n) { return /ADMIN|PASS|TELEGRAM|STOCK|GITHUB_T/i.test(n); });
  return "Widzę ustawienia: " + (names.join(", ") || "żadnych pasujących") + " · środowisko: " + (process.env.VERCEL_ENV || "?") + " · wersja: " + String(process.env.VERCEL_GIT_COMMIT_SHA || "?").slice(0, 7);
}

module.exports = {
  envHint: envHint,
  M: M, GH_TOKEN: GH_TOKEN, KEY: KEY, PASSWORD: PASSWORD, gh: gh, retry: retry,
  MENU_FILE: MENU_FILE, readMenu: readMenu, writeMenu: writeMenu,
  readStock: readStock, writeStock: writeStock, readOrders: readOrders, writeOrders: writeOrders,
  readPush: readPush, writePush: writePush,
  sign: sign, verify: verify, checkPassword: checkPassword, vapidKeys: vapidKeys, pushAll: pushAll
};
