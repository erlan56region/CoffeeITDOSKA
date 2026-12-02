/* CoffeeIT Service Worker — Web Push уведомления, фоновые события и переход в нужный раздел */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function buildNotificationOptions(payload) {
  const data = payload || {};
  const basePath = String(data.basePath || '').replace(/\/+$/, '');
  const icon = data.icon || (basePath + '/icon-180.png');
  const badge = data.badge || (basePath + '/icon-180.png');
  return {
    body: String(data.body || 'Откройте CoffeeIT, чтобы посмотреть подробности'),
    icon,
    badge,
    tag: String(data.tag || ('coffeeit-' + Date.now())),
    renotify: Boolean(data.renotify !== false),
    vibrate: [120, 60, 120],
    data: {
      url: String(data.url || '/'),
      basePath,
      notifId: data.id || null,
    },
  };
}

self.addEventListener('push', (event) => {
  let payload = { title: 'CoffeeIT', body: 'Новое уведомление на доске объявлений', url: '/' };
  if (event.data) {
    try {
      payload = Object.assign(payload, event.data.json());
    } catch (e) {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'CoffeeIT'), buildNotificationOptions(payload))
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'SHOW_PUSH') return;
  const p = msg.payload || {};
  event.waitUntil(
    self.registration.showNotification(String(p.title || 'CoffeeIT'), buildNotificationOptions(p))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = (event.notification && event.notification.data) || {};
  const basePath = String(d.basePath || '').replace(/\/+$/, '');
  const rawUrl = String(d.url || '/');
  const fullPath = rawUrl.startsWith('http')
    ? rawUrl
    : (basePath + (rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl));

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client && 'focus' in client) {
          try {
            client.postMessage({ type: 'COFFEEIT_PUSH_NAVIGATE', url: rawUrl, notifId: d.notifId || null });
          } catch (e) {}
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullPath);
      }
      return null;
    })
  );
});
