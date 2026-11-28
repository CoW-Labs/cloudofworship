import { describe, expect, it, vi } from "vitest"

import {
  completeWhenSaved,
  createEventStreamReader,
  insertionIndex,
  PASTE_ATTACHMENT_THRESHOLD,
  slidesToAdd,
  splitPaste,
} from "~/utils/pillar"

describe("createEventStreamReader", () => {
  it("reads server-sent events, even when one is split across chunks", () => {
    const events: unknown[] = []
    const read = createEventStreamReader((event) => events.push(event))

    read('event: progress\ndata: {"type":"progress","text":"Reading your mes')
    read('sage"}\n\nevent: done\ndata: {"type":"done"}\n\n')

    expect(events).toEqual([
      { type: "progress", text: "Reading your message" },
      { type: "done" },
    ])
  })

  it("skips anything that isn't a complete event", () => {
    const events: unknown[] = []
    const read = createEventStreamReader((event) => events.push(event))

    read(": keep-alive\n\ndata: not json\n\n")

    expect(events).toEqual([])
  })
})

describe("splitPaste", () => {
  it("keeps short pastes in the message", () => {
    expect(splitPaste("Add Way Maker")).toEqual({ attach: false })
  })

  it("turns a long paste into an attachment chip", () => {
    const lyrics = "x".repeat(PASTE_ATTACHMENT_THRESHOLD + 1)

    expect(splitPaste(lyrics)).toEqual({ attach: true })
  })
})

describe("slidesToAdd", () => {
  const songs = [
    { _id: "song_1", title: "Nara Ekele", lyrics: "full" },
    { _id: "song_2", title: "Way Maker", lyrics: "full" },
  ] as any[]

  it("pairs each reserved slide with its full song, in the order Apply gave them", () => {
    const result = {
      songs,
      slides: <any[]>[
        { slideId: "slide_a", songId: "song_1", position: { after: "slide_welcome" } },
        { slideId: "slide_b", songId: "song_2", position: { after: "slide_a" } },
      ],
    }

    expect(slidesToAdd(result)).toEqual([
      { slideId: "slide_a", song: songs[0], position: { after: "slide_welcome" } },
      { slideId: "slide_b", song: songs[1], position: { after: "slide_a" } },
    ])
  })

  it("refuses a slide whose song Apply didn't hand back", () => {
    expect(() => slidesToAdd({ songs: [] as any[], slides: [{ slideId: "s", songId: "missing", position: { at: "end" } }] })).toThrow(/missing/)
  })
})

describe("insertionIndex", () => {
  const schedule = [{ id: "slide_welcome" }, { id: "slide_sermon" }]

  it("places a slide at the start, at the end, or right after its anchor", () => {
    expect(insertionIndex(schedule, { at: "start" })).toBe(0)
    expect(insertionIndex(schedule, { at: "end" })).toBe(2)
    expect(insertionIndex(schedule, { after: "slide_welcome" })).toBe(1)
  })

  it("puts a slide at the end when its anchor has gone since Apply", () => {
    expect(insertionIndex(schedule, { after: "slide_deleted" })).toBe(2)
  })
})

describe("completeWhenSaved", () => {
  it("marks the draft applied once the slides have reached the server", async () => {
    const complete = vi.fn(async () => ({ status: "applied" }))

    expect(await completeWhenSaved(complete, ["s1"], { wait: async () => {} })).toEqual({ status: "applied" })
    expect(complete).toHaveBeenCalledWith(["s1"])
  })

  it("waits and tries again while slides are still uploading", async () => {
    const complete = vi
      .fn()
      .mockResolvedValueOnce({ status: "slides_missing", missing: ["s1"] })
      .mockResolvedValueOnce({ status: "applied" })
    const wait = vi.fn(async () => {})

    expect(await completeWhenSaved(complete, ["s1"], { wait })).toEqual({ status: "applied" })
    expect(wait).toHaveBeenCalledTimes(1)
  })

  it("gives up after a few tries, leaving the draft to be finished next time", async () => {
    const complete = vi.fn(async () => ({ status: "slides_missing", missing: ["s1"] }))

    expect(await completeWhenSaved(complete, ["s1"], { wait: async () => {}, attempts: 3 })).toEqual({
      status: "slides_missing",
      missing: ["s1"],
    })
    expect(complete).toHaveBeenCalledTimes(3)
  })
})
