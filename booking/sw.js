// GIG Booking Hub — tiny service worker for booking alerts: pop-ups on Android while the Booking Hub is open,
// and push notifications that arrive even when it's closed (new online bookings, cancellations, waitlist).
// (It doesn't cache anything or work offline.)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'New booking', {
    body: d.body || 'Open the Booking Hub to see it.',
    tag: d.tag || 'gig-booking',
    renotify: true,
    vibrate: [200, 100, 200],
    timestamp: d.at || Date.now(),
    icon: new URL('../icons/booking-192.png', self.registration.scope).href,
    badge: new URL('../icons/booking-192.png', self.registration.scope).href,
    data: { url: d.url || 'index.html' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './index.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = tabs.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { await open.focus(); open.navigate?.(url); } else await self.clients.openWindow(url);
  })());
});
