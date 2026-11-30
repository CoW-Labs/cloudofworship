import { describe, expect, it } from "vitest"
import type { Slide } from "~/types"
import { applySlidePosition, pickSlidePosition } from "~/utils/slidePosition"
import { slidePositionPath, toSlidePositionPayload } from "~/utils/slideSync"

const bible = (overrides: Partial<Slide> = {}): Slide =>
  ({
    _id: "server-slide",
    id: "local-slide",
    scheduleId: "schedule-one",
    churchId: "church-one",
    index: 2,
    rev: 7,
    name: "John 3:17",
    type: "bible",
    layout: "bible",
    title: "John 3:17",
    contents: ["For God sent not his Son"],
    background: "/bg.jpg",
    backgroundType: "image",
    slideStyle: { fontSize: 80, bibleVersion: "KJV", textAlign: "left" },
    ...overrides,
  }) as Slide

describe("slide position", () => {
  it("picks only where the slide is", () => {
    const position = pickSlidePosition(bible())
    expect(position).toEqual({
      title: "John 3:17",
      contents: ["For God sent not his Son"],
      layout: "bible",
      name: "John 3:17",
      slideStyle: { fontSize: 80, bibleVersion: "KJV" },
    })
  })

  it("leaves a custom name and a non-presentation background alone", () => {
    const position = pickSlidePosition(bible({ customName: true, name: "Mine" }))
    expect(position).not.toHaveProperty("name")
    expect(position).not.toHaveProperty("background")
  })

  it("moves the background with a presentation page", () => {
    const position = pickSlidePosition(
      bible({ type: "presentation", presentationPageIndex: 3, background: "/p4.png" })
    )
    expect(position).toMatchObject({ presentationPageIndex: 3, background: "/p4.png" })
  })

  it("applies a position without touching the rest of the slide", () => {
    const moved = applySlidePosition(bible(), {
      title: "John 3:18",
      contents: ["He that believeth"],
      slideStyle: { fontSize: 70 },
      positionAt: 9,
    })
    expect(moved).toMatchObject({
      title: "John 3:18",
      contents: ["He that believeth"],
      positionAt: 9,
      rev: 7,
      index: 2,
      background: "/bg.jpg",
      slideStyle: { fontSize: 70, bibleVersion: "KJV", textAlign: "left" },
    })
  })

  it("saves a move with no base, no revision and no style beyond its own", async () => {
    const payload = await toSlidePositionPayload(bible())
    expect(payload).not.toHaveProperty("baseRev")
    expect(payload).not.toHaveProperty("rev")
    expect(payload).not.toHaveProperty("backgroundType")
    expect(payload.slideStyle).toEqual({ fontSize: 80, bibleVersion: "KJV" })
    expect(slidePositionPath("church-one", "schedule-one", "server-slide")).toBe(
      "/church/church-one/schedules/schedule-one/slides/server-slide/position"
    )
  })
})
