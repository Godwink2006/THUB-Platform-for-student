const PLATFORM_CONFIG_CACHE_NAME = "thub-platform-config-v1";
const PLATFORM_CONFIG_CACHE_PATH = "/__platform-runtime-config.json";

async function resolveCachedPlatformName() {
  try {
    if (typeof caches === "undefined") return "";
    const cache = await caches.open(PLATFORM_CONFIG_CACHE_NAME);
    const response = await cache.match(PLATFORM_CONFIG_CACHE_PATH);
    if (!response) return "";
    const data = await response.json();
    return typeof data?.platform_name === "string" ? data.platform_name.trim() : "";
  } catch {
    return "";
  }
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() || "You have a new notification." };
  }

  const options = {
    body: payload.body || payload.message || "You have a new notification.",
    icon: "/icons/app-icon-192.png",
    badge: "/icons/app-icon-192.png",
    data: { url: payload.url || "/html/notifications.html" },
  };

  event.waitUntil((async () => {
    const cachedName = payload.title || payload.platform_name
      ? ""
      : await resolveCachedPlatformName();
    const title = payload.title || payload.platform_name || cachedName || "T-HUB Platform";
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requestedUrl = new URL(
    event.notification.data?.url || "/html/notifications.html",
    self.location.origin,
  );
  const targetUrl = requestedUrl.origin === self.location.origin
    ? requestedUrl.href
    : new URL("/html/notifications.html", self.location.origin).href;

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.navigate(targetUrl);
        return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});
