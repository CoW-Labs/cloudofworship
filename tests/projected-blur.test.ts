import { describe, expect, it } from "vitest"
import { projectedBlur } from "~/utils/performanceSettings"

describe("projected background blur", () => {
  it("skips a blur nobody can see and keeps one they chose", () => {
    expect(projectedBlur(0.5, false)).toBe(0)
    expect(projectedBlur(undefined, false)).toBe(0)
    expect(projectedBlur(1, false)).toBe(1)
    expect(projectedBlur(10, false)).toBe(10)
    expect(projectedBlur(10, true)).toBe(0)
  })
})
