self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch (error) {
    console.error("Could not read payout push notification.", error);
    return;
  }
  if (!payload.data?.title || !payload.data?.body) return;
  event.waitUntil(Promise.all([
    self.registration.showNotification(payload.data.title, {
      body: payload.data.body,
      icon: new URL("icon-192.png", self.registration.scope).href,
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) client.postMessage({ type: "payout" });
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const client = clients.find((entry) => new URL(entry.url).origin === self.location.origin);
    return client ? client.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
