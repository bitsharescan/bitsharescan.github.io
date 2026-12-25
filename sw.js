/* BitSharesScan service worker. The build replaces __BUILD_ID__ so every deploy installs a new worker. */
const BUILD = "__BUILD_ID__"
const SHELL_CACHE = `bitscan-shell-${BUILD}`
/** Hashed build files never change, so they live in one cache shared across deploys (old tabs keep working). */
const ASSET_CACHE = "bitscan-assets"
const DATA_CACHE = "bitscan-data"
const MAX_ASSETS = 400
/** Data files and logos kept for offline use; the oldest entries are dropped past this count. */
const MAX_DATA = 60
const SCOPE = new URL(self.registration.scope)

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.add(new Request(SCOPE.href, { cache: "reload" })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key.startsWith("bitscan-shell-") && key !== SHELL_CACHE).map((key) => caches.delete(key)))
      await trimAssets()
      await self.clients.claim()
    })(),
  )
})

async function trimCache(name, max) {
  const cache = await caches.open(name)
  const keys = await cache.keys()
  for (const request of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(request)
}

async function trimAssets() {
  await trimCache(ASSET_CACHE, MAX_ASSETS)
  await trimCache(DATA_CACHE, MAX_DATA)
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))
}

/** Network first (so a new deploy shows up at once), cached copy when offline or the network is slow. */
async function networkFirst(request, cacheName, waitMs) {
  const cache = await caches.open(cacheName)
  try {
    const response = await Promise.race([fetch(request), timeout(waitMs)])
    if (response.ok) {
      await cache.put(request, response.clone())
      if (cacheName === DATA_CACHE) await trimCache(DATA_CACHE, MAX_DATA)
    }
    return response
  } catch (error) {
    const hit = await cache.match(request, { ignoreSearch: cacheName === SHELL_CACHE })
    if (hit) return hit
    throw error
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  // Never keep an HTML answer (a host's error or fallback page) under a script URL: cacheFirst would replay it forever.
  const type = response.headers.get("content-type") || ""
  if (response.ok && !response.redirected && !/text\/html/i.test(type)) await cache.put(request, response.clone())
  return response
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return
  const url = new URL(request.url)
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return
  const path = url.pathname.slice(SCOPE.pathname.length)
  if (request.mode === "navigate" || path === "" || path === "index.html") {
    event.respondWith(networkFirst(request, SHELL_CACHE, 4000))
    return
  }
  if (path.startsWith("assets/")) {
    event.respondWith(cacheFirst(request))
    return
  }
  // Exchange logos (exchanges/<slug>.png) are unhashed static images: refresh them from the network, keep a copy for offline use.
  if (path.startsWith("exchanges/")) {
    event.respondWith(networkFirst(request, DATA_CACHE, 3000))
    return
  }
  if (path.startsWith("data/") || path === "notice.json") {
    event.respondWith(networkFirst(request, DATA_CACHE, 6000))
    return
  }
  if (/\.(png|svg|ico)$/.test(path) || path === "manifest.webmanifest") {
    event.respondWith(networkFirst(request, SHELL_CACHE, 3000))
  }
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const path = event.notification.data && event.notification.data.path
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      const target = all[0]
      if (target) {
        await target.focus()
        if (path) target.navigate(`${SCOPE.href}#${path}`).catch(() => undefined)
      } else {
        await self.clients.openWindow(`${SCOPE.href}${path ? `#${path}` : ""}`)
      }
    })(),
  )
})
