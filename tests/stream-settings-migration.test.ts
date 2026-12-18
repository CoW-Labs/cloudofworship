import { afterEach, describe, expect, it, vi } from "vitest"
import { computed, readonly, ref } from "vue"
import { readSavedStreamSettings, useStreamOutput } from "~/composables/useStreamOutput"

describe("stream settings migration", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("migrates old settings without losing the selected device or stream key", () => {
    const values = new Map([["cow-youtube-stream-settings", JSON.stringify({
      streamKey: "example-key", streamOnGoLive: true, audioDevice: "device-1", quality: "1080p30",
    })]])
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    })
    expect(readSavedStreamSettings()).toMatchObject({ streamKey: "example-key", streamOnGoLive: true, audioDevice: "device-1" })
    expect(values.get("cow-stream-settings")).toBe(values.get("cow-youtube-stream-settings"))
    values.set("cow-stream-settings", JSON.stringify({ streamKey: "new-key" }))
    expect(readSavedStreamSettings()).toEqual({ streamKey: "new-key" })
  })

  it("still reads old settings when storage cannot save the migration", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "cow-youtube-stream-settings" ? '{"streamKey":"old-key"}' : null,
      setItem: () => { throw new Error("storage full") },
    })
    expect(readSavedStreamSettings()).toEqual({ streamKey: "old-key" })
  })
})

describe("destination credentials", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("updates readiness immediately on a platform or server change", () => {
    vi.stubGlobal("useTauri", () => ({ isTauri: false }))
    vi.stubGlobal("useState", (_name: string, create: () => unknown) => ref(create()))
    vi.stubGlobal("useNuxtApp", () => ({ runWithContext: (run: () => unknown) => run() }))
    vi.stubGlobal("usePosthogCapture", vi.fn())
    vi.stubGlobal("computed", computed)
    vi.stubGlobal("readonly", readonly)
    const output = useStreamOutput()
    output.streamKey.value = "yt"
    expect(output.hasStreamKey.value).toBe(true)
    output.setDestination("facebook")
    expect(output.hasStreamKey.value).toBe(false)
    output.streamKey.value = "fb"
    output.setDestination("custom")
    output.customServer.value = "rtmps://example.org/a"
    expect(output.hasStreamKey.value).toBe(false)
    output.streamKey.value = "custom"
    output.customServer.value = "rtmps://example.org/b"
    expect(output.hasStreamKey.value).toBe(false)
    output.customServer.value = "rtmps://example.org/a"
    expect(output.streamKey.value).toBe("custom")
    output.setDestination("facebook")
    expect(output.streamKey.value).toBe("fb")
    output.setDestination("youtube")
    expect(output.streamKey.value).toBe("yt")
  })

  it("isolates each platform and custom endpoint, including paths on the same host", async () => {
    const { streamKeyScope, savedStreamKeys } = await import("~/composables/useStreamOutput")
    const keys = savedStreamKeys({ streamKey: "legacy" })
    expect(keys[streamKeyScope("youtube", "")]).toBe("legacy")
    expect(keys[streamKeyScope("facebook", "")]).toBeUndefined()
    keys[streamKeyScope("custom", "rtmps://example.org/live/A")] = "first"
    expect(keys[streamKeyScope("custom", "rtmps://example.org/live/a")]).toBeUndefined()
    expect(keys[streamKeyScope("custom", "rtmps://other.org/live/A")]).toBeUndefined()
    expect(savedStreamKeys({ streamKeys: keys })).toEqual(keys)
    expect(savedStreamKeys({ destination: "custom", streamKey: "ambiguous" })).toEqual({})
  })
})
