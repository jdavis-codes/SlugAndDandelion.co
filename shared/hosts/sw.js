// The hosts' service worker: shows the notices the site pushes (see
// functions/_webpush.js). It only covers /hosts/, and does nothing else.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data.json();
  } catch {
    notice = { title: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(notice.title || "Something happened on the site", {
        body: notice.body || "",
        tag: notice.tag,
        icon: "/hosts/icon-192.png",
        badge: "/hosts/badge-96.png", // (Android shows only its shape, in white)
        data: { url: notice.url || "/" },
      }),
      // An open hosts app reloads its guest list.
      self.clients.matchAll({ type: "window" }).then((windows) => windows.forEach((w) => w.postMessage("notice"))),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data?.url || "/", self.location.origin).href));
});
