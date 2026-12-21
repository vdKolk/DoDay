/* Service worker voor DoDay: zorgt dat de app offline werkt.
   Network-first met cache-terugval, zodat een nieuwe versie direct wordt opgepikt.
   Verhoog CACHE_VERSIE bij elke wijziging aan de app-bestanden. */

const CACHE_VERSIE = "doday-1.12.21"; // gelijk aan APP_VERSIE in app.js
const KERN_BESTANDEN = [
  "./",
  "index.html",
  "vooraf.js",
  "styles.css",
  "app.js",
  "model.js",
  "kluis.js",
  "iconen.js",
  "browseropslag.js",
  "i18n.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_VERSIE).then((c) => c.addAll(KERN_BESTANDEN)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Alleen onze eigen oude caches: er kunnen andere apps op dezelfde origin draaien.
      .then((namen) => Promise.all(namen.filter((n) => n.startsWith("doday-") && n !== CACHE_VERSIE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Alleen eigen bestanden; verzoeken naar de brug (127.0.0.1) gaan er altijd langs.
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // versie.json is de versiecheck: altijd rechtstreeks van de server, nooit uit of in de cache.
  if (url.pathname.endsWith("/versie.json")) return;
  // Achtergrondfoto's veranderen nooit: eerst uit de cache, anders ophalen en bewaren.
  if (url.pathname.includes("/achtergronden/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {
      if (resp.ok) { const kopie = resp.clone(); caches.open(CACHE_VERSIE).then((c) => c.put(e.request, kopie)); }
      return resp;
    })));
    return;
  }
  // cache "no-cache": altijd bij de server navragen of er een nieuwe versie is (GitHub Pages laat browsers
  // bestanden 10 minuten bewaren); onveranderde bestanden komen als goedkope 304 terug.
  e.respondWith(
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((resp) => {
        const kopie = resp.clone();
        caches.open(CACHE_VERSIE).then((c) => c.put(e.request, kopie));
        return resp;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match("index.html")))
  );
});
