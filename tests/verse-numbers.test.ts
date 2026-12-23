import { describe, expect, it, vi } from "vitest"
import useSlideContent from "~/composables/useSlideContent"
import type { Scripture, Slide } from "~/types"
import { slideTypes } from "~/utils/constants"
import { slideToPlainText } from "~/utils/slideText"
import { numberedScripture, withVerseNumbers } from "~/utils/verseNumbers"

vi.mock("~/store/app", () => ({ useAppStore: () => ({ currentState: { settings: {} } }) }))
vi.stubGlobal("slideTypes", slideTypes)

const sup = (n: number) => `<sup class="verse-number">${n}</sup>`
const range: Scripture = {
  label: "John 3:16-17",
  labelShortFormat: "43:3:16-17",
  version: "KJV",
  content: "For God so loved. For God sent not.",
  verseStarts: [{ verse: 16, at: 0 }, { verse: 17, at: 18 }],
}
const slide = (title: string, contents: string[] = []) =>
  ({ id: "s", type: slideTypes.bible, title, contents }) as unknown as Slide

describe("verse numbers", () => {
  it("numbers every verse of a range", () => {
    expect(numberedScripture(range)).toBe(`${sup(16)}For God so loved. ${sup(17)}For God sent not.`)
    const [html] = useSlideContent(slide(range.label), range) as string[]
    expect(html).toContain(sup(17))
  })

  it("hides them when off, leaving the words as they were", () => {
    const [html] = useSlideContent(slide(range.label), range) as string[]
    expect(withVerseNumbers(html!, slide(range.label), false)).toBe(`<p class="scripture-content">${range.content}</>`)
    expect(withVerseNumbers(html!, slide(range.label), true)).toBe(html)
  })

  it("numbers an older single-verse slide but not an older range", () => {
    const old = '<p class="scripture-content">Jesus wept.</>'
    expect(withVerseNumbers(old, slide("John 11:35"), true)).toBe(`<p class="scripture-content">${sup(35)}Jesus wept.</>`)
    expect(withVerseNumbers(old, slide("John 11:35-36"), true)).toBe(old)
  })

  it("leaves references and other slide types alone", () => {
    const label = '<p class="scripture-label"><b>John 11:35</b></p>'
    expect(withVerseNumbers(label, slide("John 11:35"), true)).toBe(label)
    const song = { ...slide("John 11:35"), type: slideTypes.song }
    expect(withVerseNumbers('<p class="scripture-content">x</>', song, true)).toBe('<p class="scripture-content">x</>')
  })

  it("keeps the numbers out of the stage display's words", () => {
    const contents = useSlideContent(slide(range.label), range) as string[]
    expect(slideToPlainText(slide(range.label, [contents[0]!]))).toBe(range.content)
  })
})
