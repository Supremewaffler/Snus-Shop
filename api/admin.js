// Admin page API (snusshop.pl/admin): menu, private stock, can of the week and website orders.
// Replaces the Telegram bot. Every call is POST { op, ... } with "Authorization: Bearer <token>"
// from sign-in (op "login" with the ADMIN_PASSWORD from Vercel).
"use strict";
var L = require("./_lib.js");
var M = L.M;

var tries = {};
function tooManyLogins(ip) {
  var now = Date.now(), list = (tries[ip] || []).filter(function (t) { return now - t < 15 * 60e3; });
  list.push(now); tries[ip] = list;
  return list.length > 10;
}
function fail(status, message) { var e = new Error(message); e.status = status; e.public = true; return e; }
var LOCKED = "Zapisane stany są zablokowane innym kluczem (zmieniony TELEGRAM_BOT_TOKEN lub STOCK_KEY w Vercel?). Wklej menu z liczbami, żeby zacząć od nowa.";

function bySlug(m, slug) { return m.products.filter(function (p) { return M.slugOf(p) === slug; })[0]; }
// stock after publishing a pasted menu: numbers from the paste win; flavours pasted without a
// number keep their old count; flavours no longer on the menu are forgotten
function mergeStock(old, menu, pasted) {
  var out = {};
  menu.products.forEach(function (p) {
    var k = M.slugOf(p);
    if (pasted[k] != null) out[k] = pasted[k];
    else if (old[k] != null) out[k] = old[k];
  });
  return out;
}
function productView(m, stock) {
  var dp = M.dealProduct(m);
  return m.products.map(function (p) {
    var l = m.lines[p.line] || {};
    return { slug: M.slugOf(p), line: l.name || p.line, name: p.name, emoji: p.emoji || "", color: p.color, strength: p.strength || l.strength || "",
             soldOut: !!p.soldOut, stock: stock ? (stock[M.slugOf(p)] != null ? stock[M.slugOf(p)] : null) : null, deal: p === dp };
  });
}

async function state(me) {
  var r = await Promise.all([L.readMenu(), L.readStock(), L.readOrders()]);
  var m = r[0].menu, st = r[1], od = r[2];
  var open = od.data.orders.filter(function (o) { return o.status === "new"; }).reverse();
  var recent = od.data.orders.filter(function (o) { return o.status !== "new"; }).reverse().slice(0, 15);
  return {
    me: me.name, products: productView(m, st.unreadable ? null : st.data.stock), stockLocked: !!st.unreadable,
    deal: m.deal && M.dealProduct(m) ? { slug: M.slugOf(M.dealProduct(m)), price: m.deal.price } : null,
    orders: open, recent: recent, ordersLocked: !!od.unreadable, vapidKey: L.vapidKeys().publicKey
  };
}

// change the stock file (read → change → write, again if someone saved in between)
function changeStock(message, fn) {
  return L.retry(function () {
    return L.readStock().then(function (st) {
      if (st.unreadable) throw fail(409, LOCKED);
      var out = fn(st.data);
      return L.writeStock(st.data, st.sha, message).then(function () { return out; });
    });
  });
}
function changeMenu(message, fn) {
  return L.retry(function () {
    return L.readMenu().then(function (cur) {
      var out = fn(cur.menu);
      if (out === false) return null;
      return L.writeMenu(cur.menu, cur.sha, message).then(function () { return out; });
    });
  });
}

var ops = {
  state: function (b, me) { return state(me); },

  // paste a new menu: preview first, then publish
  preview: async function (b) {
    var r = await Promise.all([L.readMenu(), L.readStock()]);
    var parsed = M.parseMenu(String(b.text || ""), r[0].menu);
    if (!parsed.menu.products.length) throw fail(400, "Nie rozpoznałem menu. Każda marka w osobnej linii z 📍 i mocą (np. „📍 CUBA — 66 mg/g”), a pod nią smaki — jeden w linii.");
    var stock = mergeStock(r[1].unreadable ? {} : r[1].data.stock, parsed.menu, parsed.stock);
    var d = M.diff(r[0].menu, parsed.menu), names = function (arr, m) { return arr.map(function (p) { return M.title(m, p); }); };
    return { products: productView(parsed.menu, stock), warnings: parsed.warnings,
             added: names(d.added, parsed.menu), removed: names(d.removed, r[0].menu), soldOut: names(d.soldOut, parsed.menu), restocked: names(d.restocked, parsed.menu) };
  },
  publish: async function (b, me) {
    var text = String(b.text || ""), count = 0;
    await L.retry(function () {
      return Promise.all([L.readMenu(), L.readStock()]).then(function (r) {
        var parsed = M.parseMenu(text, r[0].menu);
        if (!parsed.menu.products.length) throw fail(400, "Nie rozpoznałem menu.");
        count = parsed.menu.products.length;
        var st = r[1], stock = mergeStock(st.unreadable ? {} : st.data.stock, parsed.menu, parsed.stock);
        return L.writeMenu(parsed.menu, r[0].sha, "Admin: new menu (" + me.name + ")").then(function () {
          if (!st.unreadable && JSON.stringify(stock) === JSON.stringify(st.data.stock)) return null;
          st.data.stock = stock;
          return L.writeStock(st.data, st.sha, "Admin: stock update (" + me.name + ")");
        });
      });
    });
    return Object.assign(await state(me), { message: "Opublikowane — " + count + " smaków. Strona zaktualizuje się za ok. 30 s." });
  },

  // stock: set a number, or change it by delta (e.g. −2 for a sale outside the website)
  stock: async function (b, me) {
    var slug = String(b.slug || "");
    await changeStock("Admin: stock update (" + me.name + ")", function (d) {
      var now = d.stock[slug] != null ? d.stock[slug] : 0;
      var n = b.count != null ? Math.floor(+b.count) : now + Math.floor(+b.delta || 0);
      if (!(n >= 0 && n <= 9999)) throw fail(400, "Podaj liczbę od 0 do 9999.");
      d.stock[slug] = n;
    });
    return state(me);
  },
  avail: async function (b, me) {
    var slug = String(b.slug || ""), soldOut = !!b.soldOut;
    await changeMenu("Admin: stock status (" + me.name + ")", function (m) {
      var p = bySlug(m, slug);
      if (!p) throw fail(404, "Tego smaku nie ma już w menu.");
      if (!!p.soldOut === soldOut) return false;
      if (soldOut) p.soldOut = true; else delete p.soldOut;
    });
    return state(me);
  },
  deal: async function (b, me) {
    await changeMenu("Admin: can of the week (" + me.name + ")", function (m) {
      if (b.off) { if (!m.deal) return false; delete m.deal; return; }
      var p = bySlug(m, String(b.slug || ""));
      if (!p) throw fail(404, "Tego smaku nie ma w menu.");
      var price = String(b.price || "").trim().replace(/\s*(zł|zl|pln)$/i, "").replace(".", ",");
      if (!/^\d{1,4}(,\d{1,2})?$/.test(price)) throw fail(400, "Podaj cenę, np. 15 albo 14,99.");
      m.deal = { line: p.line, name: p.name, price: price + " zł" };
    });
    return state(me);
  },
  undo: async function (b, me) {
    var commits = await L.gh("/commits?path=" + L.MENU_FILE + "&per_page=2");
    if (commits.length < 2) throw fail(400, "Nie ma poprzedniej wersji menu.");
    var r = await Promise.all([L.readMenu(), L.readMenu(commits[1].sha)]);
    await L.writeMenu(r[1].menu, r[0].sha, "Admin: undo last menu change (" + me.name + ")");
    return Object.assign(await state(me), { message: "Przywrócono poprzednie menu." });
  },

  // website orders: ✅ sold (takes it off the stock) or ❌ rejected
  decide: async function (b, me) {
    var id = String(b.id || ""), accept = !!b.accept, order = null, already = false;
    await L.retry(function () {
      return L.readOrders().then(function (od) {
        if (od.unreadable) throw fail(409, LOCKED);
        order = od.data.orders.filter(function (o) { return o.id === id; })[0];
        if (!order) throw fail(404, "Nie ma takiego zamówienia.");
        if (order.status !== "new") { already = true; return null; }
        order.status = accept ? "sold" : "rejected"; order.by = me.name; order.doneAt = Date.now();
        return L.writeOrders(od.data, od.sha, "Admin: order " + order.status + " (" + me.name + ")");
      });
    });
    var emptied = [];
    if (accept && !already) {
      var m = (await L.readMenu()).menu;
      await changeStock("Admin: order confirmed (" + me.name + ")", function (d) {
        order.items.forEach(function (it) {
          if (d.stock[it.slug] == null) return;
          d.stock[it.slug] = Math.max(0, d.stock[it.slug] - it.qty);
          var p = bySlug(m, it.slug);
          if (d.stock[it.slug] === 0 && p && !p.soldOut) emptied.push({ slug: it.slug, title: M.title(m, p) });
        });
      }).catch(function (e) { if (e.message !== LOCKED) throw e; });
    }
    return Object.assign(await state(me), { emptied: emptied, message: already ? "To zamówienie było już " + (order.status === "sold" ? "potwierdzone" : "odrzucone") + " (" + (order.by || "?") + ")." : "" });
  },

  // phone notifications
  subscribe: async function (b, me) {
    var ep = String(b.endpoint || "");
    if (!/^https:\/\//.test(ep) || ep.length > 1000) throw fail(400, "Bad subscription");
    await L.retry(function () {
      return L.readPush().then(function (p) {
        p.data.subs = p.data.subs.filter(function (s) { return s.endpoint !== ep; });
        p.data.subs.push({ endpoint: ep, who: me.name, at: Date.now() });
        return L.writePush(p.data, p.sha, "Admin: notifications on (" + me.name + ")");
      });
    });
    return { ok: true };
  },
  testPush: async function (b) {
    var p = await L.readPush();
    var mine = p.data.subs.filter(function (s) { return s.endpoint === String(b.endpoint || ""); });
    await L.pushAll(mine);
    return { ok: true, sent: mine.length };
  },
  // what the notification shows (asked by the phone's service worker)
  pending: async function () {
    var od = await L.readOrders();
    var open = od.data.orders.filter(function (o) { return o.status === "new"; });
    var last = open[open.length - 1];
    return { count: open.length, last: last ? last.items.map(function (i) { return i.qty + "× " + i.title.replace(/^.*? – /, ""); }).join(", ") : "" };
  }
};

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!L.PASSWORD) return res.status(503).json({ error: "Ustaw ADMIN_PASSWORD w Vercel i zrób Redeploy. (" + L.envHint() + ")" });
  if (!L.KEY || !L.GH_TOKEN) return res.status(503).json({ error: "Brakuje GITHUB_TOKEN albo TELEGRAM_BOT_TOKEN/STOCK_KEY w Vercel." });
  var b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b || "{}"); } catch (e) { b = {}; } }
  b = b || {};
  try {
    if (b.op === "login") {
      var ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      if (tooManyLogins(ip)) return res.status(429).json({ error: "Za dużo prób. Spróbuj za 15 minut." });
      if (!L.checkPassword(b.password)) return res.status(401).json({ error: "Złe hasło." });
      var name = String(b.name || "").replace(/[^\p{L}\p{N} _.@-]/gu, "").trim().slice(0, 24) || "admin";
      return res.status(200).json({ token: L.sign({ name: name, exp: Date.now() + 90 * 864e5 }), name: name });
    }
    var me = L.verify(String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
    if (!me) return res.status(401).json({ error: "Zaloguj się ponownie." });
    var fn = ops[b.op];
    if (!fn) return res.status(400).json({ error: "Unknown op" });
    return res.status(200).json(await fn(b, me));
  } catch (e) {
    if (!e.public) console.error(e);
    return res.status(e.public ? e.status : 500).json({ error: e.public ? e.message : "Coś poszło nie tak: " + String(e.message || e).slice(0, 200) });
  }
};
