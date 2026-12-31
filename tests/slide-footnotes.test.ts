import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest"
import type { Slide } from "~/types"
import { slideLayoutTypes, slideTypes } from "~/utils/constants"
import { withFootnoteSettings } from "~/utils/slideFootnotes"

const settings = vi.hoisted(() => ({
  footnotes: false,
  songAndHymnLabelsVisibility: true,
  bibleVersions: [{ id: "KJV", copyrightContent: "Public domain" }],
}))
vi.mock("~/store/app", () => ({
  useAppStore: () => ({ currentState: { settings } }),
}))

beforeAll(() => {
  vi.stubGlobal("slideTypes", slideTypes)
  vi.stubGlobal("useAppStore", () => ({ currentState: { settings } }))
})
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => {
  settings.footnotes = false
  settings.songAndHymnLabelsVisibility = true
})

const lyrics = '<p class="song-content">Verse three</>'
const song = { title: "Grace", artist: "Choir" } as any
const songSlide = (extra = {}) =>
  ({
    id: "s",
    type: slideTypes.song,
    title: "Verse 3",
    layout: slideLayoutTypes.bible,
    contents: [lyrics, '<p class="song-label"><b>Grace</b> • Choir</p>'],
    slideStyle: {},
    ...extra,
  }) as unknown as Slide

const update = (slide: Slide, source: any) =>
  withFootnoteSettings(slide, source, settings.songAndHymnLabelsVisibility)

it("drops the title and keeps the verse on screen", () => {
  settings.songAndHymnLabelsVisibility = false
  const next = update(songSlide(), song)
  expect(next.layout).toBe(slideLayoutTypes.full_text)
  expect(next.contents).toEqual(["", lyrics])
  expect(next.title).toBe("Verse 3")
})

it("brings the title back exactly as it was", () => {
  settings.songAndHymnLabelsVisibility = false
  const off = update(songSlide(), song)
  settings.songAndHymnLabelsVisibility = true
  const on = update(off, song)
  expect(on.layout).toBe(slideLayoutTypes.bible)
  expect(on.contents).toEqual(songSlide().contents)
})

it("keeps the lyrics in their own free layout box, highlights included", () => {
  const box = { id: "slot-0", source: 0, x: 0.1, y: 0.2, w: 0.8, h: 0.5 }
  const slide = songSlide({
    slideStyle: {
      textBoxes: [
        box,
        { id: "slot-1", source: 1, x: 0.1, y: 0.8, w: 0.8, h: 0.1 },
        { id: "mine", source: "custom", x: 0, y: 0, w: 0.2, h: 0.1 },
      ],
      annotations: [{ box: "0", start: 0, end: 5 }, { box: "1", start: 0, end: 2 }],
    },
  })
  settings.songAndHymnLabelsVisibility = false
  const off = update(slide, song)
  expect(off.slideStyle?.textBoxes?.map((b) => b.source)).toEqual([1, "custom"])
  expect(off.slideStyle?.textBoxes?.[0]).toMatchObject({ x: 0.1, y: 0.2, w: 0.8, h: 0.5 })
  expect(off.slideStyle?.annotations).toEqual([{ box: "1", start: 0, end: 5 }])

  settings.songAndHymnLabelsVisibility = true
  const on = update(off, song)
  expect(on.slideStyle?.textBoxes?.map((b) => b.source)).toEqual([0, "custom", 1])
  expect(on.slideStyle?.annotations).toEqual([{ box: "0", start: 0, end: 5 }])
  // The slide it came from is left alone.
  expect(slide.slideStyle?.textBoxes?.[0]).toEqual(box)
})

it("adds and removes only the credits on a Bible slide", () => {
  const data = { label: "John 3:16", version: "KJV", content: "For God" } as any
  const slide = songSlide({
    type: slideTypes.bible,
    contents: ["verse", '<p class="scripture-label"><b>John 3:16</b> • KJV</p>'],
  })
  expect(update(slide, data)).toBe(slide)
  settings.footnotes = true
  const on = update(slide, data)
  expect(on.contents?.[0]).toBe("verse")
  expect(on.contents?.[1]).toContain("Public domain")
  settings.footnotes = false
  expect(update(on, data).contents).toEqual(slide.contents)
})

it("adds the hymnal credit under a hymn's title", () => {
  settings.footnotes = true
  const next = update(songSlide({ type: slideTypes.hymn }), {
    title: "Grace",
    source: "Hymnal",
  })
  expect(next.contents?.[0]).toBe(lyrics)
  expect(next.contents?.[1]).toContain("Hymnal")
})

it("leaves the slide alone when the title cannot be looked up", () => {
  const slide = songSlide({
    layout: slideLayoutTypes.full_text,
    contents: ["", lyrics],
  })
  expect(update(slide, null)).toBe(slide)
})
