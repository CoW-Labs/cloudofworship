import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"
import type { Slide, SlidePair } from "~/types"

const mocks = vi.hoisted(() => ({ store: null as any, api: vi.fn(), emit: vi.fn() }))
// useSlidePairs calls Nuxt's auto-imported ref as it loads.
await vi.hoisted(async () => {
  ;(globalThis as any).ref = (await import("vue")).ref
})
vi.mock("~/store/app", () => ({ useAppStore: () => mocks.store }))
vi.mock("~/store/auth", () => ({
  useAuthStore: () => ({ user: { churchId: "church" }, church: { _id: "church" } }),
}))
vi.mock("~/composables/useRealtimeSlides", () => ({ tabSessionId: "tab" }))

import useIndexedDB from "~/composables/useIndexedDB"
import useSlidePairs from "~/composables/useSlidePairs"
import useBroadcastPost from "~/composables/useBroadcastPost"
import {
  DEFAULT_PAIR_BACKGROUND,
  drawnPairBackground,
  livePairChanged,
  pairBackgroundOf,
  stampPairForLive,
} from "~/utils/slidePairs"

const KEY = "/preset-image-bg-19"
const CLOUD = "https://cdn.example/19.jpg"
const DEVICE_LINKS = ["http://asset.localhost/C%3A/19.jpg", "blob:https://app.example/19"]
const image = (background: string) => ({
  background,
  backgroundType: "image",
  backgroundImageKey: KEY,
  backgroundVideoKey: null,
})
const pair = (overrides: Partial<SlidePair> = {}): SlidePair => ({
  id: "pair",
  scheduleId: "schedule",
  slideIds: ["cam", "words"],
  activeSlideId: "words",
  layout: "side-by-side",
  audioSlideId: null,
  hiddenSlideId: null,
  ...overrides,
})
const slides = new Map(
  ["cam", "words"].map((id) => [
    id,
    { id, scheduleId: "schedule", type: id === "cam" ? "camera" : "text" } as Slide,
  ])
)
const saveFile = (remoteUrl?: string) =>
  useIndexedDB().localMediaFiles.put({ key: KEY, remoteUrl } as any)

// The real message the live window gets, from the real sender.
const wire: string[] = []
const lastWirePayload = () => JSON.parse(wire.at(-1)!).payload
class FakeChannel {
  postMessage(message: string) {
    wire.push(message)
  }
}

beforeEach(async () => {
  wire.length = 0
  vi.stubGlobal("BroadcastChannel", FakeChannel)
  vi.stubGlobal("useTauri", () => ({ isTauri: false }))
  await useIndexedDB().localMediaFiles.clear()
  await useIndexedDB().mediaCloudSync.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a pair background on the live screen", () => {
  it.each(DEVICE_LINKS)("survives the trip to the live window: %s", (link) => {
    useBroadcastPost(stampPairForLive(pair({ ...image(link), hiddenSlideId: "words" }), slides))
    const received = pairBackgroundOf(lastWirePayload()[0].livePair)
    // The device's link stays behind; the key is how the window finds its copy.
    expect(received).toEqual(image(""))
  })

  it("keeps a video by its key too", () => {
    const video = {
      background: "",
      backgroundType: "video",
      backgroundImageKey: null,
      backgroundVideoKey: "/video-bg-1",
    }
    expect(pairBackgroundOf(video)).toEqual(video)
  })

  it("uses the default only when there is no background at all", () => {
    expect(pairBackgroundOf(null)).toEqual(DEFAULT_PAIR_BACKGROUND)
    expect(pairBackgroundOf({ background: "", backgroundType: "image" })).toEqual(
      DEFAULT_PAIR_BACKGROUND
    )
  })

  it("draws the default, not black, while a file has no link", () => {
    expect(drawnPairBackground(image(""), "")).toEqual(DEFAULT_PAIR_BACKGROUND)
    expect(drawnPairBackground(image(""), "blob:here").background).toBe("blob:here")
  })

  it("does not count a new link to the same file as a change", () => {
    const before = pair(image(DEVICE_LINKS[0]!))
    expect(livePairChanged(before, pair(image(CLOUD)))).toBe(false)
    expect(livePairChanged(before, pair({ ...image(CLOUD), backgroundImageKey: "/other" }))).toBe(true)
    const red = pair({ background: "#f00", backgroundType: "solid" })
    expect(livePairChanged(red, pair({ background: "#00f", backgroundType: "solid" }))).toBe(true)
  })
})

describe("saving a pair background", () => {
  const setUp = (saved: SlidePair) => {
    const pairs = new Map([[saved.id, saved]])
    mocks.api.mockReset().mockImplementation(async (_url: string, options: any) => ({
      data: ref({ ...saved, ...options.body, updatedAt: "now" }),
      error: ref(null),
    }))
    mocks.emit.mockReset()
    mocks.store = {
      currentState: { livePairId: null, schedules: [], settings: {} },
      slidePairsById: pairs,
      activeSlidesById: slides,
      upsertSlidePair: (next: SlidePair) => pairs.set(next.id, { ...pairs.get(next.id), ...next }),
      removeSlidePair: (id: string) => pairs.delete(id),
    }
    vi.stubGlobal("useToast", () => ({ add: vi.fn() }))
    vi.stubGlobal("useApiSync", () => ref(true))
    vi.stubGlobal("useAPIFetch", mocks.api)
    vi.stubGlobal("usePosthogCapture", vi.fn())
    vi.stubGlobal("isGuestSchedule", () => false)
    vi.stubGlobal("useNuxtApp", () => ({ $socketio: { connected: true, emit: mocks.emit } }))
    return { pairs, api: useSlidePairs() }
  }

  it.each(DEVICE_LINKS)("saves and shares the cloud link in place of %s", async (link) => {
    await saveFile(CLOUD)
    const { pairs, api } = setUp(pair())
    await api.updatePair("pair", image(link))
    expect(mocks.api.mock.calls[0]![1].body).toEqual(image(CLOUD))
    await vi.waitFor(() => expect(mocks.emit).toHaveBeenCalled())
    expect(mocks.emit.mock.calls[0]![1].pair).toMatchObject(image(CLOUD))
    expect(pairs.get("pair")).toMatchObject(image(CLOUD))
  })

  it("never sends a device link for a file that is not in the cloud yet", async () => {
    await saveFile()
    const { pairs, api } = setUp(pair())
    await api.updatePair("pair", image(DEVICE_LINKS[0]!))
    expect(mocks.api.mock.calls[0]![1].body).toEqual(image(""))
    await vi.waitFor(() => expect(mocks.emit).toHaveBeenCalled())
    expect(mocks.emit.mock.calls[0]![1].pair).toMatchObject(image(""))
    // It still opens here.
    expect(pairs.get("pair")!.background).toBe(DEVICE_LINKS[0])
  })

  it("finds the cloud link in the upload record when the file row has none", async () => {
    await saveFile()
    await useIndexedDB().mediaCloudSync.put({ key: KEY, remoteUrl: CLOUD } as any)
    const { api } = setUp(pair())
    await api.updatePair("pair", image(DEVICE_LINKS[0]!))
    expect(mocks.api.mock.calls[0]![1].body.background).toBe(CLOUD)
  })

  it("keeps a newer pick made while the first was saving", async () => {
    await saveFile(CLOUD)
    const { pairs, api } = setUp(pair())
    const first = api.updatePair("pair", image(DEVICE_LINKS[0]!))
    const second = api.updatePair("pair", {
      background: "#f00", backgroundType: "solid", backgroundImageKey: null, backgroundVideoKey: null,
    })
    await Promise.all([first, second])
    expect(pairs.get("pair")).toMatchObject({ background: "#f00", backgroundType: "solid" })
  })

  it("sends other changes as they are, without touching the background", async () => {
    const { api } = setUp(pair(image(CLOUD)))
    await api.updatePair("pair", { hiddenSlideId: "words" })
    expect(mocks.api.mock.calls[0]![1].body).toEqual({ hiddenSlideId: "words" })
  })

  it("tells teammates of a delete only after the update before it", async () => {
    await saveFile(CLOUD)
    const { api } = setUp(pair())
    api.sendSlidePairUpdated(pair(image(DEVICE_LINKS[0]!)))
    api.sendSlidePairDeleted(pair())
    await vi.waitFor(() => expect(mocks.emit).toHaveBeenCalledTimes(2))
    expect(mocks.emit.mock.calls.map(([event]) => event)).toEqual([
      "update-slide-pair",
      "delete-slide-pair",
    ])
  })
})
