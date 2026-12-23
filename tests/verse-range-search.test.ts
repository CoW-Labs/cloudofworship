import { describe, expect, it } from "vitest"
import { tidyReference } from "~/utils/quickSearch"

describe("tidyReference", () => {
  it("reads the ways people type Matthew 28:19", () => {
    for (const query of [
      "matt 28 : 19",
      "matt  28  19",
      "matt 28.19",
      "matt 28,19",
      "matt28:19",
      "matt28 19",
      "matt 28v19",
      "matt 28 v 19",
      "matt 28 vs 19",
      "matt chapter 28 verse 19",
    ]) {
      expect(tidyReference(query), query).toBe("matt 28:19")
    }
  })

  it("reads ranges", () => {
    for (const query of [
      "matt 28 19 - 20",
      "matt 28:19 – 20",
      "matt 28 19—20",
      "matt 28 19 to 20",
    ]) {
      expect(tidyReference(query), query).toBe("matt 28:19-20")
    }
    expect(tidyReference("matt 28:20-19")).toBe("matt 28:20")
  })

  it("reads books ending in ch or c", () => {
    expect(tidyReference("zech 13.9")).toBe("zech 13:9")
    expect(tidyReference("1 ch 5.3")).toBe("1 ch 5:3")
  })

  it("reads one number as a verse in a one-chapter book", () => {
    expect(tidyReference("jude 4")).toBe("jude 1:4")
    expect(tidyReference("jude 4-6")).toBe("jude 1:4-6")
    expect(tidyReference("jude 1 4")).toBe("jude 1:4")
    expect(tidyReference("1 john 4")).toBe("1 john 4")
  })

  it("leaves everything else as typed", () => {
    for (const query of [
      "john 3 - 16",
      "john 3-16",
      "matt 28 19 - ",
      "matt 28:19,20",
      "matt 28:19 niv",
      "10,000 reasons",
      "10,000 reasons - 2",
      "goodness of god 2",
    ]) {
      expect(tidyReference(query), query).toBe(query)
    }
  })
})
