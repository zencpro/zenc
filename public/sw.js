// Minimal service worker: it exists so the browser offers installation (Chrome requires a registered worker with a "fetch"
// listener). It deliberately caches nothing: the app depends on live Supabase data and a stale cache would serve old answers.
// Offline support would need its own design (cache only the static bundle, never API responses).
// The push handlers below show a notification and open the screen it is about.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Intentionally empty: without event.respondWith() the browser uses the network as usual.
});

// Web push. The dispatcher sends { title, body, url } (url = the shop's origin plus the screen the notification is about).
self.addEventListener("push", (event) => {
  const data = (() => {
    try {
      return event.data ? event.data.json() : {};
    } catch {
      return {};
    }
  })();

  event.waitUntil(
    self.registration.showNotification(data.title || "Zenc", {
      badge: "/icons/icon-192.png",
      body: data.body || "",
      data: { url: data.url || "/" },
      icon: "/icons/icon-192.png",
    }),
  );
});

// Allow the worker's own origin, or a single-label subdomain on the same scheme and port (so a hub worker can open a shop's address).
// Foreign hosts, nested subdomains, and cross-shop origins are rejected.
function isAllowedTarget(requested, worker) {
  if (requested.origin === worker.origin) return true;
  if (requested.protocol !== worker.protocol || requested.port !== worker.port) return false;
  if (requested.username || requested.password) return false;
  const suffix = `.${worker.hostname}`;
  if (!requested.hostname.endsWith(suffix)) return false;
  const label = requested.hostname.slice(0, -suffix.length);

  return Boolean(label) && !label.includes(".");
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const worker = new URL("/", self.location.origin);
  let target = worker.href;

  try {
    const requested = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);

    if (isAllowedTarget(requested, worker)) target = requested.href;
  } catch {
    // A malformed url opens the root.
  }

  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: "window" }).then((windows) => {
      const targetOrigin = new URL(target).origin;
      const open = windows.find((client) => new URL(client.url).origin === targetOrigin);

      if (!open) return self.clients.openWindow(target);

      return open.focus().then((focused) => (focused && "navigate" in focused ? focused.navigate(target) : self.clients.openWindow(target)));
    }),
  );
});
