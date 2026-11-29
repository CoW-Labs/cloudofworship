import { describe, expect, it, vi } from "vitest"
import {
  createNdiCommandClient,
  type NdiStatus,
} from "~/composables/useNdiBroadcast"
import {
  DEFAULT_NDI_ENABLED,
  preserveDeviceNdiSetting,
} from "~/utils/ndiSettings"
import type { AppSettings } from "~/types"

const status = (phase: NdiStatus["phase"]): NdiStatus => ({
  phase,
  sourceName: "CoW Live Output",
  runtimeAvailable: phase === "broadcasting",
  runtimeVersion: phase === "broadcasting" ? "NDI 6" : null,
  runtimePath: null,
  capturePermission: "notRequired",
  width: phase === "broadcasting" ? 1920 : null,
  height: phase === "broadcasting" ? 1080 : null,
  fps: 30,
  quality: "1080p30",
  framesSent: 0,
  connectionCount: 0,
  lastFrameAgeMs: null,
  stalled: false,
  error: null,
})

describe("NDI desktop command lifecycle", () => {
  it("subscribes before reading status and presents emitted full status payloads", async () => {
    const calls: string[] = []
    let emitStatus: ((value: NdiStatus) => void) | undefined
    const received: NdiStatus[] = []
    const client = createNdiCommandClient(
      {
        isDesktop: true,
        async listen(event, handler) {
          calls.push(event)
          emitStatus = handler
        },
        async invoke<T>(command: string) {
          calls.push(command)
          return status("idle") as T
        },
      },
      (value) => received.push(value)
    )

    await client.initialize()
    emitStatus?.({ ...status("broadcasting"), connectionCount: 2 })

    expect(calls).toEqual(["ndi://status", "ndi_status"])
    expect(received.at(-1)).toMatchObject({
      phase: "broadcasting",
      sourceName: "CoW Live Output",
      width: 1920,
      height: 1080,
      connectionCount: 2,
    })
  })

  it("starts, stops, and performs a clean stop before retry", async () => {
    const calls: string[] = []
    const client = createNdiCommandClient(
      {
        isDesktop: true,
        async listen() {},
        async invoke<T>(command: string) {
          calls.push(command)
          return status(command === "ndi_start" ? "broadcasting" : "idle") as T
        },
      },
      vi.fn()
    )

    await client.start()
    await client.stop()
    await client.retry()
    expect(calls).toEqual([
      "ndi_start",
      "ndi_stop",
      "ndi_stop",
      "ndi_start",
    ])
  })

  it("passes the chosen quality to the start command, and again after a retry", async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = []
    const client = createNdiCommandClient(
      {
        isDesktop: true,
        async listen() {},
        async invoke<T>(command: string, args?: Record<string, unknown>) {
          calls.push([command, args])
          return status("broadcasting") as T
        },
      },
      vi.fn()
    )

    await client.start("2160p60")
    await client.retry("1080p60")
    expect(calls).toEqual([
      ["ndi_start", { quality: "2160p60", source: "live", offscreen: false }],
      ["ndi_stop", { source: "live" }],
      ["ndi_start", { quality: "1080p60", source: "live", offscreen: false }],
    ])
  })

  it("routes commands and status events independently for all three sources", async () => {
    const handlers: Array<(value: NdiStatus) => void> = []
    const calls: unknown[] = []
    const received = { live: vi.fn(), stage: vi.fn(), slides: vi.fn() }
    const sources = ["live", "stage", "slides"] as const
    const clients = sources.map((source) => createNdiCommandClient({
      isDesktop: true,
      async listen(_event, handler) { handlers.push(handler) },
      async invoke<T>(command, args) {
        calls.push([command, args])
        return { ...status("idle"), source: args?.source } as T
      },
    }, received[source], source))
    await Promise.all(clients.map((client) => client.initialize()))
    for (const handler of Object.values(received)) handler.mockClear()
    for (const handler of handlers) handler({ ...status("broadcasting"), source: "stage" })
    expect(received.stage).toHaveBeenCalledOnce()
    expect(received.live).not.toHaveBeenCalled()
    expect(received.slides).not.toHaveBeenCalled()
    calls.length = 0
    await clients[1]!.retry("1080p30")
    await clients[2]!.stop()
    expect(calls).toEqual([
      ["ndi_stop", { source: "stage" }],
      ["ndi_start", { source: "stage", quality: "1080p30", offscreen: false }],
      ["ndi_stop", { source: "slides" }],
    ])
  })

  it("asks for the offscreen renderer only while the flag is on, read at each call", async () => {
    const calls: unknown[] = []
    let flag = false
    const client = createNdiCommandClient({
      isDesktop: true,
      async listen() {},
      async invoke<T>(command, args) {
        calls.push([command, args])
        return (command === "ndi_tiers" ? [] : status("idle")) as T
      },
    }, () => {}, "live", () => flag)
    await client.start("1080p30")
    flag = true
    await client.start("1080p30")
    await client.tiers()
    expect(calls).toEqual([
      ["ndi_start", { quality: "1080p30", source: "live", offscreen: false }],
      ["ndi_start", { quality: "1080p30", source: "live", offscreen: true }],
      ["ndi_tiers", { offscreen: true }],
    ])
  })

  it("lists the quality tiers from the desktop app, and none in web mode", async () => {
    const tiers = [
      { id: "1080p30", maxWidth: 1920, maxHeight: 1080, fps: 30, available: true, reason: null },
    ]
    const desktop = createNdiCommandClient(
      {
        isDesktop: true,
        async listen() {},
        async invoke<T>() {
          return tiers as T
        },
      },
      vi.fn()
    )
    const web = createNdiCommandClient(
      { isDesktop: false, invoke: vi.fn(), listen: vi.fn() },
      vi.fn()
    )
    expect(await desktop.tiers()).toEqual(tiers)
    expect(await web.tiers()).toEqual([])
  })

  it("does not listen or invoke commands in web mode", async () => {
    const invoke = vi.fn()
    const listen = vi.fn()
    const client = createNdiCommandClient(
      { isDesktop: false, invoke, listen },
      vi.fn()
    )

    await client.initialize()
    await client.start()
    await client.stop()
    await client.retry()
    await client.openCaptureSettings()
    expect(invoke).not.toHaveBeenCalled()
    expect(listen).not.toHaveBeenCalled()
  })
})

describe("device-only NDI persistence", () => {
  const settings = {
    appVersion: "test",
    defaultBibleVersion: "KJV",
    defaultFont: "Inter",
    defaultBackground: {
      hymn: { backgroundType: "image", background: "", backgroundVideoKey: null },
      bible: { backgroundType: "image", background: "", backgroundVideoKey: null },
      text: { backgroundType: "image", background: "", backgroundVideoKey: null },
    },
    slideStyles: {} as AppSettings["slideStyles"],
    bibleVersions: [],
    songAndHymnLabelsVisibility: false,
  } satisfies AppSettings

  it("defaults off and survives an incoming account settings payload", () => {
    expect(DEFAULT_NDI_ENABLED).toBe(false)
    expect(
      preserveDeviceNdiSetting(
        { ndiEnabled: true },
        { ...settings, ndiEnabled: undefined }
      ).ndiEnabled
    ).toBe(true)
  })
})
