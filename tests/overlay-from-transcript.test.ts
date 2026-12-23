import { describe, expect, it } from "vitest"
import { OVERLAY_TEXT_MAX, overlayTextFromLine } from "../app/utils/overlays"

describe("overlayTextFromLine", () => {
  it("keeps a short line as one paragraph", () => {
    expect(overlayTextFromLine("  Grace is\n not  earned. ")).toBe("Grace is not earned.")
    expect(overlayTextFromLine()).toBe("")
  })

  it("cuts a long line at a word, within the limit", () => {
    const text = overlayTextFromLine("faith comes by hearing, ".repeat(30))
    expect(text.length).toBeLessThanOrEqual(OVERLAY_TEXT_MAX)
    expect(text).toMatch(/(faith|comes|by|hearing)…$/)
  })

  it("still fits when there is no space to cut at", () => {
    expect(overlayTextFromLine("a".repeat(500))).toHaveLength(OVERLAY_TEXT_MAX)
  })
})
