import { describe, expect, it } from "vitest"
import {
  isSdaHymnalNumber,
  isUmhHymnalNumber,
  parseHymnalNumberQuery,
} from "~/utils/quickSearch"

describe("parseHymnalNumberQuery", () => {
  it("reads the ways people type a Methodist hymn number", () => {
    for (const query of ["UMH 57", "umh57", "umh #57", "UMH no. 57", "umh hymn 57"]) {
      const parsed = parseHymnalNumberQuery(query)
      expect(parsed?.number, query).toBe("57")
      expect(parsed?.prefix.startsWith("umh"), query).toBe(true)
    }
  })

  it("still reads SDA, CCC and plain hymn numbers", () => {
    expect(parseHymnalNumberQuery("SDA 109")).toEqual({ prefix: "sda", number: "109" })
    expect(parseHymnalNumberQuery("CCC Hymn 238")).toEqual({ prefix: "ccc hymn", number: "238" })
    expect(parseHymnalNumberQuery("#45")).toEqual({ prefix: "", number: "45" })
    expect(parseHymnalNumberQuery("Psalm 57")).toBeNull()
  })
})

describe("isUmhHymnalNumber", () => {
  it("matches the whole number only", () => {
    expect(isUmhHymnalNumber("hymn SDAH1985/250 || UMH 57", "57")).toBe(true)
    expect(isUmhHymnalNumber("hymn UMH 57", "057")).toBe(true)
    expect(isUmhHymnalNumber("hymn CIS/18 || UMH 575", "57")).toBe(false)
    expect(isUmhHymnalNumber("hymn SDAH1985/57", "57")).toBe(false)
  })

  it("matches every number a hymn lists", () => {
    const meta = "hymn SDAH1985/65 || UMH 672, UMH 673"
    expect(isUmhHymnalNumber(meta, "672")).toBe(true)
    expect(isUmhHymnalNumber(meta, "673")).toBe(true)
  })

  it("keeps SDA numbers separate", () => {
    expect(isSdaHymnalNumber("SDAH109", "109")).toBe(true)
    expect(isSdaHymnalNumber("Charles Wesley", "109")).toBe(false)
  })
})
