import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, describe, expect, it, vi } from "vitest"

const ORIGIN = "https://app.example"
const flush = () => new Promise((resolve) => setTimeout(resolve, 30))

const setup = (fetch: (req: any) => Promise<Response>, { built = true } = {}) => {
  const stores = new Map<string, Map<string, Response>>()
  const urlOf = (req: any) => new URL(typeof req === "string" ? req : req.url, ORIGIN).href
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return {
        match: async (req: any) => store.get(urlOf(req))?.clone(),
        put: async (req: any, res: Response) => void store.set(urlOf(req), res),
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const listeners = new Map<string, (event: any) => void>()
  let source = readFileSync("public/sw.js", "utf8")
  if (built) source = source.replace("__COW_BUILD_ID__", "build1")
  const spy = vi.fn(fetch)
  runInNewContext(source, {
    self: {
      location: { origin: ORIGIN },
      addEventListener: (n: string, h: any) => listeners.set(n, h),
    },
    caches,
    indexedDB: new IDBFactory(),
    fetch: spy,
    URL,
    // The wait for the network, shortened so the tests do not sit through it.
    setTimeout: (fn: () => void) => setTimeout(fn, 10),
    clearTimeout,
  })
  const request = (path: string, mode = "cors") => {
    let response: Promise<Response> | undefined
    listeners.get("fetch")!({
      request: { url: ORIGIN + path, method: "GET", mode },
      respondWith: (p: Promise<Response>) => (response = p),
      waitUntil: () => {},
    })
    return response
  }
  const save = async (cache: string, path: string, body: string) =>
    (await caches.open(cache)).put(path, new Response(body))
  return { request, save, spy, stores, current: `app-cache-v0+${built ? "build1" : "__COW_BUILD_ID__"}` }
}

afterEach(() => vi.useRealTimers())

describe("service worker requests", () => {
  it("opens the saved app when the network hangs", async () => {
    const sw = setup(() => new Promise(() => {}))
    await sw.save(sw.current, "/", "shell")
    expect(await (await sw.request("/mobile", "navigate"))!.text()).toBe("shell")
  })

  it("waits for a slow network when nothing is saved", async () => {
    const sw = setup(async () => {
      await new Promise((r) => setTimeout(r, 40))
      return new Response("fresh")
    })
    expect(await (await sw.request("/", "navigate"))!.text()).toBe("fresh")
  })

  it("prefers a working network for pages, and saves the result", async () => {
    const sw = setup(async () => new Response("fresh"))
    await sw.save(sw.current, "/", "old")
    expect(await (await sw.request("/", "navigate"))!.text()).toBe("fresh")
    await flush()
    expect(await sw.stores.get(sw.current)!.get(ORIGIN + "/")!.clone().text()).toBe("fresh")
  })

  it("serves a saved build file without the network, carrying it to the new cache", async () => {
    const sw = setup(async () => { throw new Error("offline") })
    await sw.save("app-cache-previous", "/_nuxt/a.js", "code")
    expect(await (await sw.request("/_nuxt/a.js"))!.text()).toBe("code")
    await flush()
    expect(sw.spy).not.toHaveBeenCalled()
    expect(sw.stores.get(sw.current)!.has(ORIGIN + "/_nuxt/a.js")).toBe(true)
  })

  it("loads saved styles when the network hangs, but never an older build's", async () => {
    const sw = setup(() => new Promise(() => {}))
    await sw.save(sw.current, "/css/main.css?v=build1", "styles")
    await sw.save(sw.current, "/css/fonts-critical.css", "fonts")
    expect(await (await sw.request("/css/main.css?v=build1"))!.text()).toBe("styles")
    expect(await (await sw.request("/css/fonts-critical.css"))!.text()).toBe("fonts")
    const online = setup(async () => new Response("new"))
    await online.save("app-cache-previous", "/css/main.css?v=build0", "old")
    expect(await (await online.request("/css/main.css?v=build1"))!.text()).toBe("new")
  })

  it("never saves a web page as a script", async () => {
    const sw = setup(async () => new Response("<html>", { headers: { "content-type": "text/html" } }))
    await sw.request("/_nuxt/gone.js")
    await flush()
    expect(sw.stores.get(sw.current)!.has(ORIGIN + "/_nuxt/gone.js")).toBe(false)
  })

  it("does not trust saved files on the dev server", async () => {
    const sw = setup(async () => new Response("edited"), { built: false })
    await sw.save(sw.current, "/_nuxt/app.vue", "stale")
    expect(await (await sw.request("/_nuxt/app.vue"))!.text()).toBe("edited")
  })

  it("leaves Google sign-in and the version check alone", () => {
    const sw = setup(async () => new Response(""))
    expect(sw.request("/__/auth/handler", "navigate")).toBeUndefined()
    expect(sw.request("/version.json")).toBeUndefined()
  })
})
