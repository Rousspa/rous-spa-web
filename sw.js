// Primero la red (siempre la versión actual); la copia guardada solo sirve si no hay internet.
const COPIA = 'rous-spa-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Nunca se guardan datos de la base: solo los archivos de la propia app.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/version.json')) return;
  // 'no-cache' revalida con el servidor: así las actualizaciones llegan de inmediato.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(COPIA).then(x => x.put(e.request, c)); }
    return r;
  }).catch(async () => {
    // Cloudflare sirve admin.html como /admin e index.html como /: sin internet hay que probar las dos.
    const corta = url.pathname.replace(/index\.html$|\.html$/, '');
    return (await caches.match(e.request, { ignoreSearch: true })) || caches.match(corta, { ignoreSearch: true });
  }));
});
