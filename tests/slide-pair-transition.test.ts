import { describe, expect, it } from "vitest"
import type { Slide, SlidePair } from "~/types"
import {
  livePairChanged,
  pairCuts,
  pairTransitionOf,
  stampPairForLive,
} from "~/utils/slidePairs"

const slides = new Map(
  [
    { id: "cam", type: "camera" },
    { id: "words", type: "bible" },
  ].map((slide) => [slide.id, slide as unknown as Slide])
)
const pair = (transition?: SlidePair["transition"]): SlidePair => ({
  id: "pair",
  scheduleId: "schedule",
  slideIds: ["cam", "words"],
  activeSlideId: "words",
  layout: "side-by-side",
  audioSlideId: null,
  transition,
})

describe("slide pair transition", () => {
  it("is smooth for pairs saved without one, or with an unknown one", () => {
    expect(pairTransitionOf(pair())).toBe("smooth")
    expect(pairTransitionOf({ transition: "spin" as any })).toBe("smooth")
    expect(pairTransitionOf(undefined)).toBe("smooth")
  })

  it("travels with the pair to the live screen", () => {
    const live = stampPairForLive(pair("cut"), slides)
    expect(live?.map((slide) => slide.livePair?.transition)).toEqual(["cut", "cut"])
    expect(pairCuts(live)).toBe(true)
    expect(pairCuts(stampPairForLive(pair("fade"), slides))).toBe(false)
    expect(pairCuts(null)).toBe(false)
  })

  it("counts as a change to the live pair, but missing to smooth does not", () => {
    expect(livePairChanged(pair("smooth"), pair("cut"))).toBe(true)
    expect(livePairChanged(pair(), pair("smooth"))).toBe(false)
  })
})
