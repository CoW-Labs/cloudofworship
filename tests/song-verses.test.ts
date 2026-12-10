import { describe, expect, it } from "vitest"

import { splitSongIntoVerses } from "~/utils/songVerses"

const lines = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`)
const sizes = (verses: string[]) => verses.map((verse) => verse.trim().split("\n").length)

describe("splitSongIntoVerses", () => {
  it("keeps a section that fits on one slide as one slide, as before", () => {
    expect(splitSongIntoVerses(lines("a", 4).join("\n"), 4)).toEqual(["a1\na2\na3\na4\n"])
    expect(splitSongIntoVerses(lines("a", 3).join("\n"), 4)).toEqual(["a1\na2\na3\n"])
  })

  it("spreads a longer section evenly over as few slides as it needs, leaving no line on its own", () => {
    expect(sizes(splitSongIntoVerses(lines("a", 5).join("\n"), 4))).toEqual([3, 2])
    expect(sizes(splitSongIntoVerses(lines("a", 6).join("\n"), 4))).toEqual([3, 3])
    expect(sizes(splitSongIntoVerses(lines("a", 7).join("\n"), 4))).toEqual([4, 3])
    expect(sizes(splitSongIntoVerses(lines("a", 9).join("\n"), 4))).toEqual([3, 3, 3])
    expect(splitSongIntoVerses(lines("a", 5).join("\n"), 4)).toEqual(["a1\na2\na3\n", "a4\na5\n"])
  })

  it("uses the lines per slide it is given (a slide's own setting, not only the default)", () => {
    expect(sizes(splitSongIntoVerses(lines("a", 5).join("\n"), 2))).toEqual([2, 2, 1])
    expect(sizes(splitSongIntoVerses(lines("a", 5).join("\n"), 1))).toEqual([1, 1, 1, 1, 1])
  })

  it("still breaks at blank lines, drops empty sections, and keeps the old clean-ups", () => {
    const lyrics = ["", "a1", "a2", " ", "b1", "", "", "c1 [force-verse-break]", "[force-verse-break]", "solo: d1"].join("\n")

    expect(splitSongIntoVerses(lyrics, 4)).toEqual(["a1\na2\n", "b1\n", "c1 \n", "d1\n"])
  })

  it("splits each section on its own", () => {
    const lyrics = [...lines("a", 3), "", ...lines("b", 5)].join("\n")

    expect(sizes(splitSongIntoVerses(lyrics, 4))).toEqual([3, 3, 2])
  })
})
