const APP = 'app-4', RUNTIME = 'runtime-4.3.2';
const SHELL = ['./', 'app.css', 'manifest.webmanifest', 'js/app.js', 'js/models.js', 'js/wer.js', 'js/db.js', 'js/audio.js', 'js/online.js', 'js/worker.js', 'js/engine.js',
  'fonts/bricolage.woff2', 'fonts/commissioner.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'sample/jfk.wav'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(APP).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));

// Only this app's own old caches go. Downloaded models live in "transformers-cache".
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^(app|runtime)-/.test(k) && k !== APP && k !== RUNTIME) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const page = e.request.mode === 'navigate';
    let r = await caches.match(page ? './' : e.request, { ignoreSearch: true });
    if (!r) {
      r = await fetch(e.request);
      if (r.ok && /\/vendor\/.*js$/.test(u.pathname)) { // Scripts only: js/worker.js stores the large .wasm engine itself. Store first, then serve the stored copy. If storing fails, still pass the file on.
        const c = await caches.open(RUNTIME);
        try { await c.put(e.request, r); r = await c.match(e.request); if (!r) throw 0; } catch { r = await fetch(e.request.url); }
      }
    }
    // GitHub Pages can't send these headers. They unlock multi-threaded models.
    const h = new Headers(r.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'require-corp');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
