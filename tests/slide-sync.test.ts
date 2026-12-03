import { describe, expect, it } from "vitest"
import type { Slide } from "~/types"
import {
  isMediaVideoSlide,
  slideUpdatePath,
  toSlideUpdatePayload,
} from "~/utils/slideSync"
import { adoptServerIdentity } from "~/utils/slideRev"
import { describeConflict } from "~/utils/slideConflict"

const slide = (overrides: Partial<Slide> = {}): Slide =>
  ({
    _id: "server-slide",
    id: "local-slide",
    scheduleId: "schedule-one",
    churchId: "church-one",
    userId: "user-one",
    index: 0,
    name: "Slide",
    type: "text",
    layout: "full_text",
    contents: ["Hello"],
    backgroundType: "color",
    backgroundVideoKey: "stale-video-key",
    ...overrides,
  }) as Slide

describe("slide sync helpers", () => {
  it("builds a schedule-scoped update path", () => {
    expect(slideUpdatePath("church-one", "schedule-one", "server-slide")).toBe(
      "/church/church-one/schedules/schedule-one/slides/server-slide"
    )
  })

  it("removes route-owned fields and clears stale video keys", async () => {
    const payload = await toSlideUpdatePayload(slide({ rev: 3, saved: true }))

    expect(payload).not.toHaveProperty("_id")
    expect(payload).not.toHaveProperty("id")
    expect(payload).not.toHaveProperty("churchId")
    expect(payload).not.toHaveProperty("type")
    expect(payload).not.toHaveProperty("scheduleId")
    expect(payload).not.toHaveProperty("index")
    expect(payload).not.toHaveProperty("saved")
    expect(payload).not.toHaveProperty("rev")
    expect(payload).toMatchObject({
      baseRev: 3,
      contents: ["Hello"],
      backgroundVideoKey: null,
    })
  })

  it("preserves video background keys on non-media slides", async () => {
    const motion = slide({
      backgroundType: "video",
      backgroundVideoKey: "video-key",
    })

    expect(isMediaVideoSlide(motion)).toBe(false)
    expect(await toSlideUpdatePayload(motion)).toMatchObject({
      backgroundVideoKey: "video-key",
    })
  })

  it("saves only the settings of a media video slide", async () => {
    const slideStyle = { repeatMedia: true, isMediaMuted: true }
    const video = slide({
      type: "media",
      backgroundType: "video",
      background: "https://cdn.example/clip.mp4",
      backgroundVideoKey: "video-key",
      slideStyle,
    })

    expect(isMediaVideoSlide(video)).toBe(true)
    // The upload flow owns the video's URL and key; a settings save must not
    // send them, or it could overwrite them mid-upload.
    expect(await toSlideUpdatePayload(video)).toEqual({
      name: "Slide",
      slideStyle,
      baseRev: null,
    })
  })
})

describe("a slide created on this device", () => {
  it("saves from the server's starting revision, not an unknown base", async () => {
    const local = slide({ _id: undefined, id: "fresh-upload" })
    // Copying only `_id` left baseRev null, which the API always refuses (409).
    adoptServerIdentity(local, { _id: "fresh-upload", id: "fresh-upload", rev: 0 } as Slide)
    expect(local._id).toBe("fresh-upload")
    expect((await toSlideUpdatePayload(local)).baseRev).toBe(0)
  })

  it("treats a create response without rev as version 0", () => {
    const local = slide({ _id: undefined, id: "old-api" })
    adoptServerIdentity(local, { _id: "old-api", id: "old-api" } as Slide)
    expect(local.rev).toBe(0)
  })

  it("leaves the slide alone when the server gave no id", () => {
    const local = slide({ _id: undefined, id: "not-saved" })
    adoptServerIdentity(local, {} as Slide)
    expect(local._id).toBeUndefined()
    expect(local.rev).toBeUndefined()
  })
})

describe("describeConflict", () => {
  const server = (overrides: Partial<Slide> = {}) =>
    slide({ rev: 5, contents: ["Hello"], ...overrides })

  it("flags a conflict whose two versions say the same thing", () => {
    const result = describeConflict(slide(), server(), 3, "edit")
    expect(result).toEqual({
      slideType: "text",
      identicalText: true,
      revisionGap: 2,
      source: "edit",
    })
  })

  it("ignores markup and spacing when comparing text", () => {
    const local = slide({ contents: ["<b>Hello</b>  there"] })
    const theirs = server({ contents: ["Hello there"] })
    expect(describeConflict(local, theirs, 4, "replay").identicalText).toBe(true)
  })

  it("reports different words as a real conflict", () => {
    const theirs = server({ contents: ["Goodbye"] })
    expect(describeConflict(slide(), theirs, 4, "edit").identicalText).toBe(false)
  })

  it("has no gap when the edit had no known base", () => {
    expect(describeConflict(slide(), server(), null, "edit").revisionGap).toBeNull()
  })

  it("never carries the slide's words", () => {
    const result = describeConflict(slide({ contents: ["secret lyric"] }), server(), 1, "resolve")
    expect(JSON.stringify(result)).not.toContain("secret")
  })
})
