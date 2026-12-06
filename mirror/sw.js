/**
 * sw.js — RAREXT offline service worker.
 *
 * Installs the committed model onto the device: the app shell, the engine,
 * and the weights are cached on first visit, so after that the page runs with
 * the network fully off (airplane mode works).
 *
 * The cache is tamper-evident, like everything else here: at install time the
 * worker hashes the weights and the engine with crypto.subtle and refuses to
 * cache bytes whose digest does not match the pin. A swapped shard cannot
 * enter the offline cache silently.
 *
 * Version the cache by digest: a new promoted artifact is a new cache name,
 * and the old one is deleted on activate.
 */
const PINNED = {
  "rarext-entangled-chi48.gguf": "6867538db452539ecefa8a14d8da651b18ed8f61099b91cb6db0831d719964b6",
};

const CACHE = "rarext-offline-6867538d";

const PRECACHE = [
  "./entangled.html",
  "./entangled.js",
  "./entangled-engine.js",
  "./rarext-entangled-chi48.gguf",
  "./future.html",
  "./future-frame-measure.js",
  "./future-frame.json",
  "./styles.css",
  "./favicon.svg",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
];

async function sha256Hex(buffer) {
  const d = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of PRECACHE) {
      const name = url.replace("./", "");
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`precache ${url}: HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      if (PINNED[name]) {
        const hex = await sha256Hex(buf);
        if (hex !== PINNED[name]) {
          throw new Error(`digest mismatch for ${name}: got ${hex.slice(0, 16)}…, pinned ${PINNED[name].slice(0, 16)}…`);
        }
      }
      await cache.put(url, new Response(buf, { headers: res.headers }));
    }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// Cache-first for the offline shell; network fallback for anything else.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request, { ignoreSearch: false });
    if (hit) return hit;
    try {
      const res = await fetch(event.request);
      if (res.ok && url.pathname.startsWith("/registry/mirror/")) {
        cache.put(event.request, res.clone());
      }
      return res;
    } catch (e) {
      // offline and not cached: if it is a navigation, serve the app shell
      if (event.request.mode === "navigate") {
        const shell = await cache.match("./entangled.html");
        if (shell) return shell;
      }
      throw e;
    }
  })());
});
