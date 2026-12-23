import { describe, expect, it } from "vitest"
import type { TextAnnotation } from "~/types"
import { addAnnotation, nearestWord, withAnnotations, wordRanges } from "~/utils/annotations"
import { stripVerseNumbers } from "~/utils/verseNumbers"

const text = "Go therefore. Teach them & go"
const mark = (start: number, end: number, over: Partial<TextAnnotation> = {}): TextAnnotation => ({
  box: "0", start, end, quote: text.slice(start, end), length: text.length, color: "#fde047", ...over,
})
const html =
  '<p class="scripture-content"><sup class="verse-number">19</sup>Go therefore. <sup class="verse-number">20</sup>Teach them &amp; go</>'
const M = '<mark class="slide-annotation" style="--annotation:#fde047">'

describe("text annotations", () => {
  it("wraps the words, not the verse number in front of them", () => {
    expect(withAnnotations(html, [mark(0, 2)], "0")).toContain(`19</sup>${M}Go</mark> therefore.`)
  })
  it("covers a verse number inside the highlight and counts entities as one letter", () => {
    const out = withAnnotations(html, [mark(3, 26)], "0")
    expect(out).toContain(`${M}therefore. <sup class="verse-number">20</sup>`)
    expect(out).toContain("them &amp;</mark> go")
  })
  it("stays put when verse numbers are off", () => {
    expect(withAnnotations(stripVerseNumbers(html), [mark(14, 19)], "0")).toContain(`${M}Teach</mark> them`)
  })
  it("does not show on another verse or another box", () => {
    expect(withAnnotations("<p>Jesus wept.</p>", [mark(0, 2)], "0")).toBe("<p>Jesus wept.</p>")
    expect(withAnnotations(html, [mark(0, 2)], "1")).toBe(html)
  })
  it("closes a highlight around other tags", () => {
    expect(withAnnotations("<p>Go <b>there</b> now</p>", [{ ...mark(0, 12), quote: "Go there now", length: 12 }], "0"))
      .toBe(`<p>${M}Go </mark><b>${M}there</mark></b>${M} now</mark></p>`)
  })
  it("replaces the part of an older highlight it crosses", () => {
    const next = addAnnotation([mark(0, 19)], mark(3, 12, { color: "#86efac" }))
    expect(next.map((m) => [m.start, m.end, m.quote])).toEqual([[0, 3, "Go "], [12, 19, ". Teach"], [3, 12, "therefore"]])
  })
  it("finds words and the one nearest a point", () => {
    expect(wordRanges("don't stop, now").map(([a, b]) => "don't stop, now".slice(a, b))).toEqual(["don't", "stop", "now"])
    const r = (left: number, top: number) => ({ start: 0, end: 1, rects: [{ left, top, width: 10, height: 10 }] })
    expect(nearestWord([r(0, 0), r(20, 0), r(0, 20)], 17, 5)).toBe(1)
  })
})
