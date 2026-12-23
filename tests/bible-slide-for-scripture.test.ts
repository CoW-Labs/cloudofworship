import { describe, expect, it } from "vitest"
import type { Slide, SlidePair } from "~/types"
import { bibleSlideForScripture } from "~/utils/slidePairs"

const slide = (id: string, type: string, deviceId?: string) =>
  ({ id, type, data: deviceId ? { deviceId } : undefined }) as unknown as Slide
const pair = (id: string, slideIds: string[], hiddenSlideId: string | null = null) =>
  ({ id, slideIds, hiddenSlideId }) as unknown as SlidePair

const slides = [
  slide("solo-bible", "bible"),
  slide("cam", "camera", "front"),
  slide("paired-bible", "bible"),
  slide("song-cam", "camera", "front"),
  slide("song", "song"),
  slide("other-cam", "camera", "back"),
]
const biblePair = pair("p1", ["cam", "paired-bible"])

const pick = (live: string[], pairs = [biblePair], from = slides) =>
  bibleSlideForScripture(from, {
    isLive: (id) => live.includes(id),
    pairFor: (id) => pairs.find((p) => p.slideIds.includes(id)),
  })?.id

describe("bibleSlideForScripture", () => {
  it("prefers the live Bible slide", () => {
    expect(pick(["solo-bible"])).toBe("solo-bible")
    expect(pick(["cam", "paired-bible"])).toBe("paired-bible")
  })

  it("prefers the pair whose camera is on screen", () => {
    expect(pick(["cam"])).toBe("paired-bible")
  })

  it("matches the same camera on another slide", () => {
    const songPair = pair("p2", ["song-cam", "song"])
    expect(pick(["song-cam", "song"], [biblePair, songPair])).toBe("paired-bible")
  })

  it("ignores a camera hidden in its live pair", () => {
    const songPair = pair("p2", ["song-cam", "song"], "song-cam")
    expect(pick(["song-cam", "song"], [biblePair, songPair])).toBe("solo-bible")
  })

  it("falls back to the first Bible slide", () => {
    expect(pick(["other-cam"])).toBe("solo-bible")
    expect(pick([])).toBe("solo-bible")
    expect(pick([], [], [slide("song", "song")])).toBeUndefined()
  })
})
