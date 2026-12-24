import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { computed, reactive, ref, shallowRef, toRaw } from "vue"
import useIndexedDB, { safeDBOperation } from "~/composables/useIndexedDB"
import useLibrary from "~/composables/useLibrary"
import useSongs from "~/composables/useSongs"
import { libraryTypes } from "~/utils/constants"
import { toStorableCopy } from "~/utils/storableCopy"

// useLibrary builds its shared lists as it loads, before any beforeEach runs.
await vi.hoisted(async () => {
  vi.stubGlobal("shallowRef", (await import("vue")).shallowRef)
})

/**
 * Songs and slides reach these saves as Vue proxies, which IndexedDB refuses
 * with a DataCloneError. The failures were only logged, so nothing looked
 * wrong until the song was needed again.
 */
vi.mock("~/store/auth", () => ({
  useAuthStore: () => ({ user: { _id: "user", churchId: "church" }, church: { _id: "church" } }),
}))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ currentState: {} }) }))

const toastAdd = vi.fn()
const apiFetch = vi.fn()
let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(async () => {
  const db = useIndexedDB()
  await Promise.all([db.library.clear(), db.cached.clear()])
  toastAdd.mockClear()
  apiFetch.mockReset()
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("libraryTypes", libraryTypes)
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("shallowRef", shallowRef)
  vi.stubGlobal("toRaw", toRaw)
  vi.stubGlobal("useIndexedDB", useIndexedDB)
  vi.stubGlobal("safeDBOperation", safeDBOperation)
  vi.stubGlobal("useToast", () => ({ add: toastAdd }))
  vi.stubGlobal("useAPIFetch", apiFetch)
  vi.stubGlobal("useApiSync", () => ref(true))
  vi.stubGlobal("useGuestMode", () => ({ isGuest: ref(false) }))
  vi.stubGlobal("useUsageQuotas", () => ({ refresh: vi.fn(), setSongsUsed: vi.fn() }))
  vi.stubGlobal("useLocalMediaStorage", () => ({}))
  vi.stubGlobal("useSlides", () => ({ saveSlideOnline: vi.fn().mockResolvedValue(true) }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const song = () => ({
  _id: "song-1",
  id: "song-1",
  title: "Way Maker",
  artist: "Sinach",
  lyrics: "You are here",
  verses: ["You are here"],
  updatedAt: "2026-12-20T08:00:00.000Z",
})

describe("toStorableCopy", () => {
  it("copies a proxy, and a spread copy that still holds proxies", () => {
    const proxy = reactive(song())
    expect(() => structuredClone(proxy)).toThrow()
    expect(() => structuredClone({ ...proxy })).toThrow()
    expect(structuredClone(toStorableCopy(proxy))).toEqual(song())
    expect(structuredClone(toStorableCopy({ ...proxy }))).toEqual(song())
  })

  it("keeps a Blob held by a reactive slide", () => {
    const slide = reactive({ id: "s", data: { blob: new Blob(["abc"]) } })
    expect((toStorableCopy(slide) as any).data.blob).toBeInstanceOf(Blob)
  })
})

describe("claimed songs", () => {
  it("are kept on the device, so the next pick needs no request", async () => {
    // useAPIFetch hands back a deep ref, which is what made the song a proxy.
    apiFetch.mockImplementation(async () => ({ data: ref({ data: song() }), error: ref(null) }))
    const picked = { _id: "song-1", updatedAt: song().updatedAt, isPreview: true }

    expect((await useSongs().claimSong(picked))?.lyrics).toBe("You are here")
    await vi.waitFor(async () => expect(await useIndexedDB().cached.count()).toBe(1))

    const again = await useSongs().claimSong(picked)
    expect(again).toMatchObject({ lyrics: "You are here", verses: ["You are here"], isPreview: false })
    expect(apiFetch).toHaveBeenCalledTimes(1)
    expect(consoleError).not.toHaveBeenCalled()
  })
})

describe("saving to the Library", () => {
  it("stores a reactive song", async () => {
    expect(await useLibrary().saveSong({ ...reactive(song()) } as any)).not.toBeNull()
    expect((await useIndexedDB().library.get("song-1"))?.content).toEqual(song())
    expect(consoleError).not.toHaveBeenCalled()
  })

  it("tells the operator when a song could not be stored", async () => {
    const put = vi.spyOn(useIndexedDB().library, "put").mockRejectedValue(new Error("disk full"))
    expect(await useLibrary().saveSong(song() as any)).toBeNull()
    expect(put).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Failed to save song" }))
  })

  it("stores a reactive slide", async () => {
    // The server refresh that follows a save fails, so only the device copy is left.
    apiFetch.mockImplementation(async () => ({ data: ref(null), error: ref(new Error("offline")) }))
    const slide = reactive({ id: "slide-1", type: "text", contents: ["Welcome"], slideStyle: { blur: 2 } })
    await useLibrary().saveSlide({ ...slide } as any)
    expect((await useIndexedDB().library.get("slide-1"))?.content).toEqual(toRaw(slide))
    expect(consoleError.mock.calls.flat().map(String).join()).not.toContain("DataCloneError")
  })
})
