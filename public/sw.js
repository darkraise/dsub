// Keep personal records and API responses out of the service worker cache.
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.mode !== 'navigate' || request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<title>dsub · Offline</title><style>body{font:16px/1.5 system-ui;max-width:28rem;padding:2rem;margin:10vh auto;color:#242341}a{color:#5042d9}</style>' +
            '<h1>dsub</h1><p>Connect to your server to view your subscriptions.</p><a href="/">Try again</a></html>',
          {
            status: 503,
            headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' },
          },
        ),
    ),
  )
})
