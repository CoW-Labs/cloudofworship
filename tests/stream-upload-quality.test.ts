import { afterEach, describe, expect, it, vi } from "vitest"
import { computed, readonly, ref } from "vue"
import { tierForUpload, useStreamOutput, type StreamPlan, type StreamTier } from "~/composables/useStreamOutput"

const tier = (id: string, height: number, fps: number, videoKbps: number): StreamTier => ({
  id, codec: height > 1080 ? "hevc" : "h264", height, fps, videoKbps, available: true, reason: null,
})
const tiers = [
  tier("720p30", 720, 30, 2500),
  tier("1080p30", 1080, 30, 5000),
  tier("1080p60", 1080, 60, 9000),
  tier("2160p60", 2160, 60, 35000),
]
const planFor = (id: string) => ({ videoKbps: tiers.find((t) => t.id === id)!.videoKbps, audioKbps: 128 })
const pick = (id: string, mbps: number) => tierForUpload(tiers, planFor(id), mbps)?.id ?? null

describe("quality for an upload speed", () => {
  it("keeps a quality the upload can carry", () => {
    expect(pick("1080p60", 20)).toBeNull()
    expect(pick("720p30", 4)).toBeNull()
  })
  it("steps 1080p60 down on a 4 Mbps upload", () => {
    expect(pick("1080p60", 4)).toBe("720p30")
    expect(pick("1080p60", 4.3)).toBe("720p30")
  })
  it("steps down no further than it has to", () => {
    expect(pick("1080p60", 8)).toBe("1080p30")
    expect(pick("2160p60", 15)).toBe("1080p60")
  })
  it("offers the lowest when nothing fits, and nothing below the lowest", () => {
    expect(pick("1080p60", 1)).toBe("720p30")
    expect(pick("720p30", 1)).toBeNull()
  })
})

describe("stepping the next stream down", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("leaves the saved quality alone and gives way to the operator", () => {
    const states = new Map<string, unknown>([["stream-tiers", tiers], ["stream-quality", "1080p60"]])
    const capture = vi.fn()
    vi.stubGlobal("useTauri", () => ({ isTauri: false }))
    vi.stubGlobal("useState", (name: string, create: () => unknown) => ref(states.get(name) ?? create()))
    vi.stubGlobal("useNuxtApp", () => ({ runWithContext: (run: () => unknown) => run() }))
    vi.stubGlobal("usePosthogCapture", capture)
    vi.stubGlobal("computed", computed)
    vi.stubGlobal("readonly", readonly)
    vi.stubGlobal("useAudioMixer", () => ({}))
    const output = useStreamOutput()

    expect(output.fitQualityToUpload(planFor("1080p60") as StreamPlan, 4)).toMatch(/1080p/)
    expect(output.streamQuality.value).toBe("720p30")
    expect(output.quality.value).toBe("1080p60")
    expect(output.qualityChoice.value).toMatch(/720p/)
    expect(capture).toHaveBeenCalledWith("STREAM_QUALITY_LOWERED", {
      reason: "slow-upload", stage: "preflight", quality: "1080p60", fromKbps: 9128, toKbps: 2628, uploadMbps: 4,
    })

    // Picking the original again overrides the step down.
    output.setQualityChoice(output.qualityChoices.value[2]!)
    expect(output.streamQuality.value).toBe("1080p60")

    output.fitQualityToUpload(planFor("1080p60") as StreamPlan, 4)
    output.answerPreflight("cancel")
    expect(output.streamQuality.value).toBe("1080p60")
  })
})
