import { describe, expect, it } from "vitest"
import { liveWindowMode, opensFullscreen } from "~/utils/liveWindowMode"

const laptop = { position: { x: 0, y: 0 } }
const projector = { position: { x: 1920, y: 0 } }

describe("live window mode", () => {
  it("treats a saved false as no choice unless windowed was picked here", () => {
    expect(liveWindowMode({})).toBe("auto")
    expect(liveWindowMode({ liveWindowFullscreen: false })).toBe("auto")
    expect(liveWindowMode({ liveWindowFullscreen: false, liveWindowMode: "windowed" })).toBe("windowed")
    expect(liveWindowMode({ liveWindowFullscreen: true })).toBe("fullscreen")
  })

  it("fills a second screen on auto, never the operator's own", () => {
    expect(opensFullscreen("auto", projector, laptop)).toBe(true)
    expect(opensFullscreen("auto", laptop, laptop)).toBe(false)
    expect(opensFullscreen("auto", laptop, null)).toBe(false)
  })

  it("respects an explicit choice on any screen", () => {
    expect(opensFullscreen("windowed", projector, laptop)).toBe(false)
    expect(opensFullscreen("fullscreen", laptop, laptop)).toBe(true)
  })
})
