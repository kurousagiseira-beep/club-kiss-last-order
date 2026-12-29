importScripts('../checkout-badge.js?v=2026.12.29.3');
const updateCheckoutBadge=KissCheckoutBadge.worker('second');
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title = payload.title || 'SECOND';
  const options = {
    body: payload.body || 'お会計依頼が届きました',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: payload.tag || 'second-checkout-request',
    renotify: true,
    data: {
      url: payload.url || './',
      requestId: payload.requestId || null,
      receiptId: payload.receiptId || null,
    },
  };

  event.waitUntil(Promise.all([updateCheckoutBadge(payload),self.registration.showNotification(title, options)]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(
    (event.notification.data && event.notification.data.url) || './',
    self.registration.scope
  ).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (client.url === targetUrl && 'focus' in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
