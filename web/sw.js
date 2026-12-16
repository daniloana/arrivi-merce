// Service worker: fa partire l'app anche senza rete (le foto restano in coda).
// La versione viene sostituita a ogni deploy, così il telefono scarica i file nuovi.
const VERSIONE = '__VERSIONE__';
const CACHE = `arrivi-${VERSIONE}`;
const FILE = [
  './', 'index.html', 'manifest.webmanifest', 'css/stile.css',
  'js/main.js', 'js/store.js', 'js/coda.js', 'js/lettura.js', 'js/fotocamera.js', 'js/esporta.js',
  'js/ui.js', 'js/date.js', 'js/unione.js', 'js/immagini.js', 'js/codici.js', 'js/gs1.js', 'js/config.js',
  'vendor/supabase.js', 'vendor/zxing-reader.js', 'vendor/zxing_reader.wasm',
  'vendor/xlsx.mini.min.js', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js',
  'icone/icona-192.png', 'icone/icona-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomi) => Promise.all(nomi.filter((n) => n.startsWith('arrivi-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Prima la rete (per avere sempre l'ultima versione), la copia salvata se la rete manca.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copia = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia));
        }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
