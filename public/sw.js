// minimalist-church-presentation-software/public/sw.js
// Custom auto-updating service worker for Cloud of Worship
// For APP to be updated, the service worker must be activated 
const BUILD_ID = "__COW_BUILD_ID__"

// The web app's compatibility cache version, written into the build output by
// the `nitro:build:public-assets` hook. This used to point at the API's /health,
// which reports the *API's* version — a string that does not move when the web
// app ships, so `latestVersion !== prevVersion` was never true and the cache
// below was never purged. A cache that is never purged can hand a whole
// months-old app back to a client the first time the network hiccups.
const VERSION_ENDPOINT = "/version.json"
const APP_VERSION_KEY = "appVersion"
const DB_NAME = "cow-sw-meta"
const DB_STORE = "meta"
const DEFAULT_APP_VERSION = `v0+${BUILD_ID}`
const CACHE_PREFIX = "app-cache-"
const CACHE_HISTORY_LIMIT = 3
const NAVIGATION_FALLBACK_URLS = ["/", "/login"]

// How long to wait for the network before using a saved copy.
// Church Wi-Fi often stays "connected" while nothing gets through.
const NETWORK_TIMEOUT_MS = 4000
// Once one request has hung, the rest of the page's files would each wait just
// as long. For a short while after, saved copies step in almost at once.
const STALLED_TIMEOUT_MS = 300
const STALLED_FOR_MS = 30_000
let stalledUntil = 0
// The dev server's /_nuxt/ files are not content-hashed; a build's are. Only a
// build replaces the marker above, so only a build may trust them forever.
const HAS_HASHED_ASSETS = !BUILD_ID.startsWith("__")

// IndexedDB helpers
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(DB_STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function getVersion() {
  const db = await openDB()
  return new Promise((resolve) => {
    const tx = db.transaction(DB_STORE, "readonly")
    const store = tx.objectStore(DB_STORE)
    const req = store.get(APP_VERSION_KEY)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(undefined)
  })
}
async function setVersion(version) {
  const db = await openDB()
  return new Promise((resolve) => {
    const tx = db.transaction(DB_STORE, "readwrite")
    const store = tx.objectStore(DB_STORE)
    store.put(version, APP_VERSION_KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

async function getCacheName() {
  const appVersion = (await getVersion()) || DEFAULT_APP_VERSION
  return `${CACHE_PREFIX}${appVersion}`
}

async function getFallbackCaches(currentName) {
  const names = (await caches.keys())
    .filter((name) => name.startsWith(CACHE_PREFIX) && name !== currentName)
    .reverse()
  return Promise.all([currentName, ...names].map((name) => caches.open(name)))
}

async function matchCachedResponse(cache, req) {
  return (
    (await cache.match(req)) ||
    (await cache.match(req, { ignoreSearch: true }))
  )
}

async function matchNavigationFallback(cache) {
  for (const url of NAVIGATION_FALLBACK_URLS) {
    const cachedResp = await cache.match(url)
    if (cachedResp) return cachedResp
  }
}

// Helper to get appVersion from API
async function fetchAppVersion() {
  try {
    const res = await fetch(VERSION_ENDPOINT, { cache: "no-store" })
    if (!res.ok) throw new Error("Failed to fetch version")
    const data = await res.json()
    return data.appVersion
  } catch (e) {
    return undefined
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const latestVersion = await fetchAppVersion()
      const prevVersion = await getVersion()

      if (!latestVersion) {
        await self.clients.claim()
        return
      }

      if (latestVersion !== prevVersion) {
        // Retain a few previous builds. An older tab can still be on screen
        // when this worker activates and may need its cached chunks offline.
        const currentName = `${CACHE_PREFIX}${latestVersion}`
        await caches.open(currentName)
        const cacheNames = (await caches.keys()).filter((name) =>
          name.startsWith(CACHE_PREFIX)
        )
        await Promise.all(
          cacheNames.slice(0, -CACHE_HISTORY_LIMIT).map((name) => caches.delete(name))
        )
        await setVersion(latestVersion)
        await self.clients.claim()
      }
      // else: do nothing, keep serving from cache
    })()
  )
})

async function saveResponse(req, response) {
  if (!response.ok || response.status !== 200) return
  // A page served in place of a missing script must never be saved as one.
  if (
    new URL(req.url).pathname.startsWith("/_nuxt/") &&
    (response.headers.get("content-type") || "").includes("text/html")
  ) {
    return
  }
  const cache = await caches.open(await getCacheName())
  await cache.put(req, response)
}

async function matchSaved(req, { fallbackToShell = false, exact = false } = {}) {
  const savedCaches = await getFallbackCaches(await getCacheName())
  for (const cache of savedCaches) {
    const cachedResp = exact
      ? await cache.match(req)
      : await matchCachedResponse(cache, req)
    if (cachedResp) return cachedResp
  }
  if (!fallbackToShell) return undefined
  for (const cache of savedCaches) {
    const shell = await matchNavigationFallback(cache)
    if (shell) return shell
  }
}

// Files whose address changes whenever their contents do: hashed build files,
// and stylesheets carrying the build id (`/css/main.css?v=<build>`).
function isVersioned(url) {
  return (
    HAS_HASHED_ASSETS &&
    (url.pathname.startsWith("/_nuxt/") ||
      (url.pathname.startsWith("/css/") && url.searchParams.has("v")))
  )
}

// Versioned files never change under the same name, so a saved copy is
// always right and there is no reason to wait for the network.
async function respondFromSavedFirst(event) {
  const req = event.request
  const currentCache = await caches.open(await getCacheName())
  const current = await currentCache.match(req)
  if (current) return current

  const older = await matchSaved(req, { exact: true })
  if (older) {
    // Still used by this build: carry it over so it outlives the old cache.
    event.waitUntil(currentCache.put(req, older.clone()).catch(() => {}))
    return older
  }

  return respondFromNetworkFirst(event)
}

async function respondFromNetworkFirst(event) {
  const req = event.request
  const network = fetch(req)
  // Keeps saving in the background even when the saved copy answered first.
  event.waitUntil(
    network.then((response) => saveResponse(req, response.clone())).catch(() => {})
  )

  let timer
  const timedOut = new Promise((resolve) => {
    const stalled = Date.now() < stalledUntil
    timer = setTimeout(() => {
      stalledUntil = Date.now() + STALLED_FOR_MS
      resolve(undefined)
    }, stalled ? STALLED_TIMEOUT_MS : NETWORK_TIMEOUT_MS)
  })
  const first = await Promise.race([network.catch(() => undefined), timedOut])
  clearTimeout(timer)
  if (first) return first

  const saved = await matchSaved(req, { fallbackToShell: req.mode === "navigate" })
  // Nothing saved: a slow answer, or the real error, still beats nothing.
  return saved || network
}

self.addEventListener("fetch", (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== "GET") return
  if (url.origin !== self.location.origin) return

  // Never the version file: serving a cached copy of it would tell a stale tab
  // it is up to date, which is the one answer that keeps it stale. Letting it
  // fail while offline is correct — the page treats "could not check" as
  // "assume fresh".
  if (url.pathname === VERSION_ENDPOINT) return
  if (url.pathname.endsWith("/api/v1/health")) return
  // Google sign-in's own pages. Swapping the app in for a slow one would break
  // the sign-in.
  if (url.pathname.startsWith("/__/")) return

  event.respondWith(
    isVersioned(url)
      ? respondFromSavedFirst(event)
      : respondFromNetworkFirst(event)
  )
})
