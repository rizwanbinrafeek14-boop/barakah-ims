/* Notifications for Barakah IMS (loaded into the app's service worker). Sent by the team-actions edge function. */
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent);

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Barakah IMS';
  const opts = {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    requireInteraction: !!d.requireInteraction,
    icon: '/icon-192.png',
    badge: '/favicon-32.png',
    vibrate: d.kind === 'call' ? [400, 200, 400, 200, 400] : [200],
    timestamp: Date.now(),
    data: { url: d.url || '/', kind: d.kind || 'info' },
  };
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.some((w) => w.focused || w.visibilityState === 'visible');
    if (!open) return self.registration.showNotification(title, opts);
    // The app is on screen and shows this itself. Safari stops sending to apps that receive pushes
    // without showing anything, so there it shows a silent one and removes it straight away.
    if (!APPLE) return undefined;
    await self.registration.showNotification(title, { ...opts, silent: true, vibrate: undefined, requireInteraction: false });
    const shown = await self.registration.getNotifications({ tag: opts.tag });
    shown.forEach((n) => n.close());
    return undefined;
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      // The app moves to the page itself, so a call in progress isn't cut off by a reload.
      if (win.url !== target) win.postMessage({ type: 'bims-open', url: target });
      return;
    }
    await self.clients.openWindow(target);
  })());
});
