import { beforeEach, describe, expect, it, vi } from "vitest"
import { computed, ref } from "vue"

const mocks = vi.hoisted(() => ({ online: { value: true }, capture: vi.fn(), fetch: vi.fn() }))
vi.mock("@vueuse/core", () => ({ useOnline: () => mocks.online }))
vi.mock("posthog-js", () => ({ default: { capture: mocks.capture } }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ setBibleVersions: vi.fn() }) }))
vi.mock("~/composables/useIndexedDB", () => ({ safeDBOperation: vi.fn(async () => 0) }))

describe("Bible downloads", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.online.value = true
    vi.stubGlobal("ref", ref)
    vi.stubGlobal("computed", computed)
    vi.stubGlobal("storeToRefs", () => ({ currentState: ref({ settings: { bibleVersions: [] } }) }))
    vi.stubGlobal("useIndexedDB", () => ({}))
    vi.stubGlobal("bibleVersionAssetUrl", (id: string) => `https://example.com/${id}.json`)
    vi.stubGlobal("useDetailedFetch", mocks.fetch)
  })

  it("reports a failed request with version context and clears loading state", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"))
    const { useBibleVersionManager } = await import("~/composables/useBibleVersionManager")
    const manager = useBibleVersionManager()
    await expect(manager.downloadBibleVersion("KJV")).rejects.toThrow("Failed to fetch")
    expect(manager.bibleVersionLoading.value).toBe(false)
    expect(mocks.capture).toHaveBeenCalledWith("bible_version_download_failed", {
      version_id: "KJV", error_name: "TypeError", online: true,
    })
  })

  it("reports an offline download to the caller without starting a request", async () => {
    mocks.online.value = false
    const { useBibleVersionManager } = await import("~/composables/useBibleVersionManager")
    await expect(useBibleVersionManager().downloadBibleVersion("KJV")).rejects.toThrow("No internet connection")
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})
