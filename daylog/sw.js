const CACHE = "daylog-shell-v56";
const NETWORK_TIMEOUT = 3500;
const SHELL_FILES = [
  "./",
  "index.html",
  "fish.html",
  "fish-reset.html",
  "fish.js",
  "fish-static-api.js",
  "fish.css",
  "fish-avatar.webp",
  "app.js",
  "article.js",
  "boot.js",
  "version.js",
  "auth.js",
  "auth.css",
  "icons.js",
  "styles.css",
  "moments.css",
  "memories.js",
  "extras.js",
  "extras.css",
  "media.js",
  "media-worker.js",
  "insights.js",
  "journal.js",
  "journal-cloud.js",
  "journal-cloud-worker.js",
  "life-data.js",
  "life-ui.js",
  "stock-data.js",
  "portfolio.js",
  "portfolio.css",
  "ledger-categories.js",
  "life.css",
  "market.js",
  "market.json",
  "article.html",
  "article.css",
  "writing.js",
  "forest.webp",
  "lxgwwenkai-common.woff2",
  "manifest.webmanifest",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
];

function fetchWithTimeout(request, timeoutMs = NETWORK_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, {
    cache: "no-store",
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));
}

function canonicalRequest(url) {
  return new Request(url.origin + url.pathname, { method: "GET" });
}

async function networkFirst(event, timeoutMs = NETWORK_TIMEOUT) {
  const url = new URL(event.request.url);
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetchWithTimeout(event.request, timeoutMs);
    if (fresh.ok) {
      event.waitUntil(cache.put(canonicalRequest(url), fresh.clone()));
    }
    return fresh;
  } catch {
    return await cache.match(canonicalRequest(url))
      || await cache.match(event.request, { ignoreSearch: true })
      || Response.error();
  }
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("daylog-shell-") && key !== CACHE)
          .map(key => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (
    url.pathname === "/api"
    || url.pathname.startsWith("/api/")
    || url.pathname.endsWith("/sw.js")
  ) {
    return;
  }

  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;

  if (url.searchParams.has("release-check")) {
    event.respondWith(networkFirst(event, 2500));
    return;
  }

  if (/\.(?:js|css)$/.test(url.pathname)) {
    event.respondWith(networkFirst(event));
    return;
  }

  if (url.pathname.endsWith("/fish-library.json")) {
    event.respondWith(networkFirst(event, 4500));
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith((async () => {
      const fresh = await networkFirst(event, 4500);
      if (fresh.ok) return fresh;
      const cache = await caches.open(CACHE);
      if (url.pathname === scope || url.pathname === scope + "index.html") {
        return await cache.match("index.html", { ignoreSearch: true }) || fresh;
      }
      return fresh;
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request, { ignoreSearch: true });
    const network = fetch(event.request)
      .then(response => {
        if (response.ok) {
          event.waitUntil(cache.put(canonicalRequest(url), response.clone()));
        }
        return response;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    return await network || Response.error();
  })());
});
