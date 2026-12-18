import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { computed } from "vue"
import { createPinia, setActivePinia } from "pinia"
import { newOverlay, trackOverlayExpiry, unexpiredOverlays } from "~/utils/overlays"
import { createLogoTextureSource } from "~/utils/colorKey"
import { useOverlayStore } from "~/store/overlay"
import useOverlayLibrary from "~/composables/useOverlayLibrary"
import useLiveOverlays from "~/composables/useLiveOverlays"
import type { LiveOverlay } from "~/types"

const app = vi.hoisted(() => ({
  currentState: { activeSchedule: { _id: "a" }, liveOverlays: [] as LiveOverlay[] },
  setLiveOverlays(items: LiveOverlay[]) { this.currentState.liveOverlays = items },
}))
vi.mock("~/store/app", () => ({ useAppStore: () => app }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => ({ user: { _id: "user", churchId: "church" } }) }))
vi.mock("~/composables/useRealtimeSlides", () => ({ tabSessionId: "operator" }))

const socket = { connected: true, emit: vi.fn() }
const api = vi.fn()
const success = { error: { value: null }, data: { value: [] } }
beforeEach(() => {
  setActivePinia(createPinia())
  api.mockReset().mockResolvedValue(success)
  socket.emit.mockClear()
  app.currentState.liveOverlays = []
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("useNuxtApp", () => ({ $socketio: socket, runWithContext: (run: () => unknown) => run() }))
  vi.stubGlobal("useSubscription", () => ({ requireFeatureAccess: () => true }))
  vi.stubGlobal("appWideActions", { newOverlay: "new-overlay" })
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("useFeatureFlags", () => ({ checkFlag: () => false }))
  vi.stubGlobal("useAPIFetch", api)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("live overlays", () => {
  it("honours a cleared snapshot and ignores late messages from another schedule", () => {
    vi.useFakeTimers()
    const live = useLiveOverlays()
    live.show(newOverlay("clock", "first"))
    expect(socket.emit).toHaveBeenCalledWith("live-overlays", expect.objectContaining({ scheduleId: "a" }))
    live.receive({ scheduleId: "a", overlays: [] })
    live.receive({ scheduleId: "b", overlays: [{ ...newOverlay("clock", "late"), shownAt: Date.now() }] })
    vi.advanceTimersByTime(3000)
    expect(live.liveOverlays.value).toEqual([])
    expect(socket.emit).toHaveBeenCalledTimes(1)
  })

  it("expires every deadline without new messages and cleans up on replacement", () => {
    vi.useFakeTimers()
    const overlays = [1, 1, 2, 0].map(autoHideSec => ({
      ...newOverlay("clock", String(autoHideSec)), autoHideSec, shownAt: Date.now(),
    }))
    let count = 0
    const cancel = trackOverlayExpiry(overlays, time => { count = unexpiredOverlays(overlays, time).length })
    expect(count).toBe(4)
    vi.advanceTimersByTime(1050)
    expect(count).toBe(2)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(count).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    cancel()
    trackOverlayExpiry([{ ...overlays[0]!, shownAt: Date.now() }], vi.fn())()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("serializes writes across callers, coalesces superseded edits and never revives a deletion", async () => {
    const first = useOverlayLibrary()
    const second = useOverlayLibrary()
    const overlay = newOverlay("clock", "same")
    let finish!: () => void
    api.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(success) }))
    const initial = first.save(overlay)
    await Promise.resolve()
    const changed = second.save({ ...overlay, name: "new" })
    expect(useOverlayStore().overlays[0]?.name).toBe("new")
    const deleted = first.remove(overlay.id)
    expect(useOverlayStore().overlays).toEqual([])
    expect(api).toHaveBeenCalledTimes(1)
    finish()
    expect(await Promise.all([initial, changed, deleted])).toEqual([null, null, true])
    expect(api.mock.calls.map(call => call[1].method)).toEqual(["PUT", "DELETE"])
    expect(useOverlayStore().overlays).toEqual([])
  })

  it("keeps a local edit made during a slow library load", async () => {
    const lib = useOverlayLibrary()
    const old = newOverlay("clock", "old")
    let finish!: () => void
    api.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ ...success, data: { value: [old, newOverlay("clock", "other")] } })
    }))
    const loading = lib.load()
    await lib.save({ ...old, name: "new" })
    finish()
    expect((await loading).map(item => item.name)).toEqual(["new", ""])
  })

  it("reuses a bounded texture for 4K and leaves small media alone", () => {
    const drawImage = vi.fn()
    const canvas = { width: 0, height: 0 }
    const createElement = vi.fn(() => ({ getContext: () => ({ canvas, drawImage }) }))
    vi.stubGlobal("document", { createElement })
    const resize = createLogoTextureSource()
    const source = {} as HTMLVideoElement
    expect(resize(source, 320, 180).source).toBe(source)
    expect(createElement).not.toHaveBeenCalled()
    for (let i = 0; i < 60; i++) expect(resize(source, 3840, 2160).source).toBe(canvas)
    expect(canvas).toMatchObject({ width: 1280, height: 720 })
    expect(createElement).toHaveBeenCalledTimes(1)
    expect(drawImage).toHaveBeenCalledTimes(60)
  })
})
