/*
 * Seclusa WordPad service worker — offline-first, zero third-party contact.
 *
 * VERSION is the whole cache-invalidation mechanism. CACHE_PREFIX is unique to
 * this app because the Cache API is origin-wide: a shared prefix would let one
 * app delete another app's shell on activate.
 */
const VERSION = "0.1.7";
const CACHE_PREFIX = "seclusa-wordpad-";
const CACHE = `${CACHE_PREFIX}v${VERSION}`;

const PRECACHE = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.json",
  "./static/css/app.css",
  "./static/js/theme-boot.js",
  "./static/js/model.js",
  "./static/js/forum.js",
  "./static/js/crypto.js",
  "./static/js/store.js",
  "./static/js/theme.js",
  "./static/js/editor.js",
  "./static/js/app.js",
  "./static/icons/icon.svg",
  "./static/icons/icon-192.png",
  "./static/icons/icon-512.png",
  "./static/icons/icon-maskable-512.png"
];

function cacheable(url) {
  return url.search === "" || /^\?v=[0-9][\d.]*$/.test(url.search);
}

async function cachedShell(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const shell = await cache.match(request, { ignoreSearch: true });
  if (shell) return shell;
  const offline = await cache.match("./offline.html");
  if (offline) return offline;
  return cache.match("./");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // One at a time: addAll is all-or-nothing, so a single 404 can leave an
      // empty cache with a healthy-looking name.
      await Promise.allSettled(
        PRECACHE.map((url) => cache.add(new Request(url, { cache: "reload" })))
      );
      for (const url of PRECACHE) {
        if (!(await cache.match(url))) {
          await caches.delete(CACHE);
          throw new Error("precache incomplete: " + url);
        }
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!request.url.startsWith(self.registration.scope)) return;

  event.respondWith(
    // no-cache: revalidate with the server so an HTTP-cached old file never wins over a fresh one.
    fetch(request, { cache: "no-cache" })
      .then((response) => {
        if (
          response &&
          response.status === 200 &&
          cacheable(url) &&
          (request.mode === "navigate" || response.type === "basic")
        ) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {})
          );
        }
        return response;
      })
      .catch(async () => {
        if (request.mode === "navigate") return cachedShell(request);
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        return hit || Response.error();
      })
  );
});
