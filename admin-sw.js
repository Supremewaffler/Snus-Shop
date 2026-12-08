// Service worker for snusshop.pl/admin: shows a notification when a customer sends an order.
// The push itself carries no content; the order summary is fetched from /api/admin.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  e.waitUntil(
    caches.open("ss24-admin").then(function (c) { return c.match("/__token"); })
      .then(function (r) { return r ? r.text() : ""; })
      .then(function (token) {
        if (!token) return null;
        return fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token }, body: '{"op":"pending"}' })
          .then(function (r) { return r.ok ? r.json() : null; });
      })
      .catch(function () { return null; })
      .then(function (p) {
        var title = "🧺 Nowe zamówienie ze strony", body = "Otwórz panel, żeby potwierdzić.";
        if (p && p.last) body = p.last + (p.count > 1 ? " · " + p.count + " czekają" : "") + "\nStuknij, żeby potwierdzić.";
        return self.registration.showNotification(title, { body: body, icon: "/assets/admin-icon-192.png", badge: "/assets/favicon.png", tag: "ss24-order", renotify: true, data: { url: "/admin#orders" } });
      })
  );
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if (list[i].url.indexOf("/admin") >= 0 && "focus" in list[i]) return list[i].focus();
    return self.clients.openWindow("/admin#orders");
  }));
});
