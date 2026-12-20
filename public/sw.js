// Nokout service worker: works offline for the app shell, shows reminders, handles Done / Snooze buttons.
const SHELL = "nokout-v12";
const FILES = ["/", "/app.css", "/app.js", "/manifest.webmanifest", "/icon-192.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== SHELL).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  const key = r.mode === "navigate" ? "/" : r;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(SHELL).then(x => x.put(key, c)); } return res; }).catch(() => caches.match(key)));
});
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Nokout", body: e.data ? e.data.text() : "" }; }
  const opts = { body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", tag: d.tag, renotify: true,
    vibrate: d.stay ? [250, 120, 250, 120, 400] : [180, 90, 180], requireInteraction: !!d.stay, data: { task: d.task || null, u: d.u || null, k: d.k || null, alert: d.alert || null } };
  if (d.task) opts.actions = [{ action: "done", title: "Done" }, { action: "snooze", title: "10 more min" }];
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || "Nokout", opts);
    // app already open: slide up the alert screen right away
    if (d.alert) for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ type: "alert", alert: d.alert });
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const d = e.notification.data || {};
  const tell = () => self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => l.forEach(c => c.postMessage({ type: "refresh" })));
  if ((e.action === "done" || e.action === "snooze") && d.task) {
    e.waitUntil(fetch("/api/act", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ u: d.u, k: d.k, id: d.task, a: e.action }) }).then(tell).catch(() => {}));
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => {
    for (const c of l) if ("focus" in c) { c.postMessage({ type: "refresh" }); if (d.alert) c.postMessage({ type: "alert", alert: d.alert }); return c.focus(); }
    return self.clients.openWindow(d.alert ? "/?alert=" + encodeURIComponent(JSON.stringify(d.alert)) : "/");
  }));
});
