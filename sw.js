// Offline-Betrieb: App-Dateien und Regeldaten werden zwischengespeichert.
// Bei jeder Veröffentlichung VERSION erhöhen, damit Geräte die neue Fassung laden.
const VERSION = 'heldenbogen-14';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'fonts/cormorant-garamond-latin-wght-normal.woff2', 'fonts/source-sans-3-latin-wght-normal.woff2',
  'img/mw-vista.svg', 'img/mw-vista-band.svg', 'img/mw-sigil.svg',
  'js/app.js', 'js/rules.js', 'js/store.js', 'js/sync.js', 'js/character.js', 'js/firebase-config.js', 'js/dice3d.js',
  'vendor/dice-box-threejs/dice-box-threejs.es.js',
  'data/rules.json', 'data/spells.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];
const FIREBASE = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const own = url.origin === location.origin;
  if (!own && !req.url.startsWith(FIREBASE)) return; // Firestore/Anmeldung nie zwischenspeichern
  // Erst Netz, bei Ausfall Zwischenspeicher: so kommen Änderungen sofort an und offline geht es trotzdem
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
