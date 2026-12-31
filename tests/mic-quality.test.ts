import { expect, it } from "vitest"
import { assessMic } from "../app/utils/micQuality"

it.each([
  [-55, -20, 0, "Average"],
  [-45, -33, 0, "Average"],
  [-55, -9, 0, "Average"],
  [-31, -18, 0, "Average"],
  [-35, -31, 0, "Poor"],
  [-100, -100, 0, "Poor"],
  [-60, -46, 0, "Poor"],
  [-55, -20, 3, "Poor"],
] as const)("rates room %i, speech %i, clipped frames %i as %s", (room, speech, clipped, grade) => {
  expect(assessMic(Array(20).fill(room), Array(30).fill(speech), clipped).grade).toBe(grade)
})

it("does not grade a single sound or an incomplete baseline", () => {
  expect(assessMic([], [-10], 0).grade).toBe("Checking")
  expect(assessMic(Array(20).fill(-60), [...Array(30).fill(-90), -20], 0).grade).toBe("Poor")
})

it("distinguishes a varying signal from a steady loud tone at the same level", () => {
  const room = Array(20).fill(-62)
  const varying = Array.from({ length: 40 }, (_, i) => i % 3 ? -24 : -45)
  expect(assessMic(room, varying, 0).grade).toBe("Good")
  expect(assessMic(room, Array(40).fill(-24), 0).grade).toBe("Average")
})
