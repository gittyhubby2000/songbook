// Hält die App selbst (nicht die Noten) offline bereit: erst Netz, sonst Zwischenspeicher.
// Noten und Katalog aus Google Drive speichert js/quellen.js.
const NAME = 'songbook-app-1';
const DATEIEN = ['./', 'index.html', 'app.css', 'konfig.js', 'manifest.webmanifest', 'js/app.js', 'js/suche.js', 'js/vliste.js',
  'js/quellen.js', 'js/anzeige.js',
  'js/akkorde.js', 'js/ablage.js', 'js/rollen.js', 'js/neu.js', 'js/medien.js', 'js/leiste.js', 'js/tabulatur.js', 'js/druck.js', 'js/noten.js', 'js/klang.js', 'js/export.js', 'js/listen.js', 'js/offline.js', 'js/metronom.js', 'js/anmerkung.js', 'js/einstellungen.js', 'js/verschieben.js', 'js/listenansicht.js', 'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/osmd.min.js', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NAME).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('songbook-app-') && k !== NAME).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/daten/')) return;
  e.respondWith(fetch(e.request).then(antwort => {
    if (antwort.ok) {
      const kopie = antwort.clone();
      caches.open(NAME).then(c => c.put(url.pathname, kopie));
    }
    return antwort;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
