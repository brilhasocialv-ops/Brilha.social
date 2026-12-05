const CACHE_NAME = "brilha-pwa-v11";
const APP_SHELL = ["/manifest.webmanifest", "/assets/brilha-pwa-icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("brilha-pwa-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) { payload = { title: "Brilha", body: event.data?.text() || "Você tem uma novidade!" }; }
  const title = payload.title || "Brilha ✨";
  const options = {
    body: payload.body || "Você tem uma novidade no Brilha.",
    icon: payload.icon || "/assets/brilha-pwa-icon.svg",
    badge: payload.badge || "/assets/brilha-pwa-icon.svg",
    tag: payload.tag || "brilha-update",
    renotify: !!payload.renotify,
    data: payload.data || { url: "/" },
    vibrate: [120, 60, 120]
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(new Request(request, { cache: "no-store" })).then((response) => response).catch(() => new Response("<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Brilha</title><body style=\"font:16px system-ui;text-align:center;padding:15vh 24px;color:#34264d\"><h1>Sem conexão</h1><p>Conecte-se à internet e tente abrir o Brilha novamente.</p><button onclick=\"location.reload()\">Tentar novamente</button></body></html>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)); }
    return response;
  })));
});
