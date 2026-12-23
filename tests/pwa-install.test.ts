import { existsSync, readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { appShellUrls } from "~/utils/appShellUrls"
import { needsManualInstall } from "~/utils/installPlatform"
import { shareLink } from "~/utils/shareLink"

afterEach(() => vi.unstubAllGlobals())

describe("install", () => {
  it("gives written steps to iPhones and iPads only", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1"
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15"
    expect(needsManualInstall(iphone, 5)).toBe(true)
    expect(needsManualInstall(mac, 5)).toBe(true)
    expect(needsManualInstall(mac, 0)).toBe(false)
    expect(needsManualInstall(`${iphone} Instagram 300`, 5)).toBe(false)
    expect(needsManualInstall("Mozilla/5.0 (Linux; Android 16) Chrome/158", 5)).toBe(false)
  })

  it.each(["manifest.json", "live-manifest.json"])("%s only lists icons that exist", (file) => {
    const manifest = JSON.parse(readFileSync(`public/${file}`, "utf8"))
    expect(manifest.id).toBe(manifest.start_url)
    for (const icon of manifest.icons) expect(existsSync(`public${icon.src}`)).toBe(true)
  })
})

it("saves the app's own files, not media or other sites", () => {
  const origin = "https://app.example"
  expect(
    appShellUrls(
      [`${origin}/_nuxt/a.js`, `${origin}/_nuxt/a.js`, `${origin}/css/main.css?v=1`,
        `${origin}/clip.mp4`, `${origin}/sw.js`, "https://other.example/x.js", "bad"],
      origin
    )
  ).toEqual([`${origin}/_nuxt/a.js`, `${origin}/css/main.css?v=1`])
})

describe("sharing a link", () => {
  const device = (coarse: boolean, share: () => Promise<void>) => {
    vi.stubGlobal("navigator", { share })
    vi.stubGlobal("window", { matchMedia: () => ({ matches: coarse }) })
  }
  it("shares on a phone, copies on a laptop", async () => {
    device(true, async () => {})
    expect(await shareLink("t", "u")).toBe("shared")
    device(false, async () => {})
    expect(await shareLink("t", "u")).toBe("unavailable")
  })
  it("does not fall back to copying when the person backs out", async () => {
    device(true, async () => { throw Object.assign(new Error(), { name: "AbortError" }) })
    expect(await shareLink("t", "u")).toBe("cancelled")
  })
})
