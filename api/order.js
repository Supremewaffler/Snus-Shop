// Website order → admin page. When a customer taps "Send order on Instagram", the page posts the
// basket here. The order is saved (encrypted) as "new" and every phone that turned on notifications
// on snusshop.pl/admin gets a ping. Stock only changes when a seller confirms the order there,
// because the customer may still not send the Instagram message. Nothing about stock goes back to the page.
"use strict";
var L = require("./_lib.js");
var M = L.M;

// light protection against someone flooding the order list (per server instance)
var hits = {};
function tooMany(ip) {
  var now = Date.now(), list = (hits[ip] || []).filter(function (t) { return now - t < 10 * 60e3; });
  list.push(now); hits[ip] = list;
  return list.length > 8;
}

module.exports = async function (req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!L.KEY || !L.GH_TOKEN) return res.status(503).json({ ok: false });
  var ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
  if (tooMany(ip)) return res.status(429).json({ ok: false });

  var body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body || "{}"); } catch (e) { body = {}; } }
  body = body || {};
  var id = String(body.id || "");
  var items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
  var ref = String(body.ref || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 32);
  if (!/^[a-z0-9]{6,24}$/.test(id) || !items.length) return res.status(400).json({ ok: false });

  try {
    var m = (await L.readMenu()).menu, dp = M.dealProduct(m), list = [];
    items.forEach(function (it) {
      var qty = Math.floor(+(it && it.qty));
      if (!(qty >= 1 && qty <= 99)) return;
      var p = m.products.filter(function (x) { return M.webSlug(x) === String(it.slug || ""); })[0];
      if (!p || p.soldOut) return;
      var row = { slug: M.slugOf(p), title: M.title(m, p), qty: qty };
      if (p === dp) row.price = m.deal.price;
      list.push(row);
    });
    if (!list.length) return res.status(400).json({ ok: false });

    var added = false;
    await L.retry(function () {
      return L.readOrders().then(function (o) {
        if (o.unreadable) throw new Error("orders file locked with another key");
        if (o.data.orders.some(function (x) { return x.id === id; })) return null;   // already saved
        o.data.orders.push({ id: id, at: Date.now(), items: list, ref: ref, status: "new" });
        added = true;
        return L.writeOrders(o.data, o.sha, "Website order");
      });
    });

    if (added) {   // ping the sellers' phones; forget phones that turned notifications off
      var p = await L.readPush();
      var gone = await L.pushAll(p.data.subs);
      if (gone.length) {
        await L.retry(function () {
          return L.readPush().then(function (q) {
            q.data.subs = q.data.subs.filter(function (s) { return gone.indexOf(s.endpoint) < 0; });
            return L.writePush(q.data, q.sha, "Admin: remove expired notification");
          });
        }).catch(function () {});
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false });
  }
};
