// Guarda o site no aparelho para abrir sem internet (o som já é gerado aqui).
// Com internet, busca sempre a versão nova e atualiza a cópia; sem, usa a cópia.
const CACHE = 'sintonia-1';
const FILES = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'engine.js',
  'pix.js',
  'uso.js',
  'manifest.webmanifest',
  'icone-32.png',
  'icone-180.png',
  'icone-192.png',
  'icone-512.png',
  'icone-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // contagem e downloads passam direto
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches
          .match(req, { ignoreSearch: true })
          .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./') : Response.error())),
      ),
  );
});
