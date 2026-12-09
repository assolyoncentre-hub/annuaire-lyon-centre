// [module billet] Service worker of the Entrées app: the app opens and works without network (page, scripts, styles,
// fonts kept in the phone). Database calls (Supabase) and Google sign-in are never cached.
// scripts/site.sh puts the version in CACHE and in the file list, and fixes the ../ paths like in index.html.
const CACHE = "entrees-__VERSION__";
const FICHIERS = ["./", "entrees.js?v=__VERSION__", "entrees.css?v=__VERSION__", "manifest.webmanifest?v=__VERSION__", "../../config.js?v=__VERSION__",
  "../api.js?v=__VERSION__", "../billet.css?v=__VERSION__", "../qrcode-generator.js?v=__VERSION__", "../icones.js?v=__VERSION__", "../jsqr.js?v=__VERSION__",
  "../demo.js?v=__VERSION__", "../../favicon.svg?v=__VERSION__", "../../apple-touch-icon.png"];

self.addEventListener("install", e => {
  // One file missing (demo.js exists only in the test version) must not block the others
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FICHIERS.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("entrees-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET") return;
  const ici = u.origin === location.origin, polices = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!ici && !polices) return;
  // The page: network first (3 s), the copy in the phone otherwise
  if (r.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const rep = await Promise.race([fetch(r), new Promise((_, ko) => setTimeout(ko, 3000))]);
        if (rep.ok) c.put("./", rep.clone());
        return rep;
      } catch { return (await c.match("./")) || Response.error(); }
    })());
    return;
  }
  // Scripts, styles, fonts: versioned, so the copy in the phone first
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(r)) || fetch(r).then(rep => { if (rep.ok || rep.type === "opaque") c.put(r, rep.clone()); return rep; })));
});
