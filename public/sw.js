// Only here so Chrome offers to install the game (its install prompt wants a fetch handler).
// Network only: nothing is cached, so it never serves an old game. Offline, pages get a short note.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return
  e.respondWith(
    fetch(e.request).catch(
      () =>
        new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#1b2430;color:#fff;font:18px sans-serif;text-align:center;padding-top:40vh">ENXA GAME a besoin d’internet. Reconnecte-toi puis recharge la page.', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    ),
  )
})
