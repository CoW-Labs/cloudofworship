import { describe, expect, it, vi } from "vitest"

import {
  chainSharedPositions,
  completeWhenSaved,
  countdownData,
  describeFinish,
  createEventStreamReader,
  insertionIndex,
  PASTE_ATTACHMENT_THRESHOLD,
  planPillarOrder,
  previewSlidesFor,
  readPillarStream,
  slidesToAdd,
  splitPaste,
  withTimeout,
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

  it("accepts CRLF frames with multiline data across chunk boundaries", () => {
    const onEvent = vi.fn()
    const read = createEventStreamReader(onEvent)
    read('event: message\r\ndata: {"type":"message",\r\ndata: "text":"Ready"}\r\n\r')
    expect(onEvent).not.toHaveBeenCalled()
    read("\n")
    expect(onEvent).toHaveBeenCalledWith({ type: "message", text: "Ready" })
  })
})

describe("readPillarStream", () => {
  it("delivers each event in wire order even when a single network chunk contains several events", async () => {
    const events = [
      { type: "progress", text: "Searching songs" },
      { type: "preview", draftId: "draft", version: 1, items: [] },
      { type: "message", text: "Here's a draft." },
      { type: "message", text: "Review it when you're ready." },
      { type: "done" },
    ]
    const body = new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")).body!
    const received: unknown[] = []
    await readPillarStream(body, (event) => received.push(event), new AbortController().signal)
    expect(received).toEqual(events)
  })

  it("delivers a burst of streamed text without waiting for a timer per fragment", async () => {
    vi.useFakeTimers()
    try {
      const fragments = Array.from({ length: 240 }, (_, index) => ` word${index}`)
      const wire = fragments.map((text) => `data: ${JSON.stringify({ type: "messageDelta", text })}\n\n`).join("")
      const bytes = new TextEncoder().encode(wire)
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      })
      const received: string[] = []
      await readPillarStream(body, (event) => {
        if (event.type === "messageDelta") received.push(event.text)
      }, new AbortController().signal)
      expect(received).toEqual(fragments)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it("cancels a read waiting for more bytes when the chat is reset", async () => {
    const request = new AbortController()
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    const onEvent = vi.fn()
    const stream = readPillarStream(body, onEvent, request.signal)
    request.abort()
    await stream
    expect(cancel).toHaveBeenCalledOnce()
    expect(onEvent).not.toHaveBeenCalled()
    expect(body.locked).toBe(false)
  })

  it("drops buffered events when the active chat is reset", async () => {
    const request = new AbortController()
    const body = new Response('data: {"type":"progress","text":"Searching songs"}\n\ndata: {"type":"message","text":"Ready"}\n\n').body!
    const onEvent = vi.fn(() => request.abort())
    await readPillarStream(body, onEvent, request.signal)
    expect(onEvent).toHaveBeenCalledTimes(1)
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
    expect(slidesToAdd({ songs: songs as any[], slides: [{ slideId: "sl", songIds: ["song_2", "song_1"], position: { at: "end" } }] } as any)).toEqual([
      { slideId: "sl", setlist: [songs[1], songs[0]], position: { at: "end" } },
    ])
    expect(() => slidesToAdd({ songs: [] as any[], slides: [{ slideId: "s", songId: "missing", position: { at: "end" } }] })).toThrow(/missing/)
  })
})

describe("chainSharedPositions", () => {
  const slide = (slideId: string, position: any) => ({ slideId, position })

  it("chains songs given the same anchor so they keep the previewed order", () => {
    const out = chainSharedPositions([slide("a", { after: "w" }), slide("b", { after: "w" }), slide("c", { after: "w" })])
    expect(out.map((s) => s.position)).toEqual([{ after: "w" }, { after: "a" }, { after: "b" }])
  })

  it("chains songs at the start or the end, and leaves different places alone", () => {
    const out = chainSharedPositions([slide("a", { at: "start" }), slide("b", { at: "start" }), slide("c", { at: "end" }), slide("d", { at: "end" }), slide("e", { after: "x" })])
    expect(out.map((s) => s.position)).toEqual([{ at: "start" }, { after: "a" }, { at: "end" }, { after: "c" }, { after: "x" }])
  })

  it("inserts in the previewed order when applied one at a time", () => {
    let schedule = [{ id: "w" }, { id: "s" }]
    for (const { slideId, position } of chainSharedPositions([slide("a", { after: "w" }), slide("b", { after: "w" })])) {
      schedule.splice(insertionIndex(schedule, position), 0, { id: slideId })
    }
    expect(schedule.map((s) => s.id)).toEqual(["w", "a", "b", "s"])
  })

  it("puts an 'at the end' slide after the slides chained onto the last end slide", () => {
    // The pastor's order of service: two slides at the end, with others chained between them.
    const draft = [
      slide("welcome", { at: "end" }),
      slide("prayer", { after: "welcome" }),
      slide("praise", { after: "prayer" }),
      slide("sermon", { at: "end" }),
      slide("offering", { after: "sermon" }),
      slide("benediction", { after: "offering" }),
    ]
    let schedule = [{ id: "existing" }]
    for (const { slideId, position } of chainSharedPositions(draft)) {
      schedule.splice(insertionIndex(schedule, position), 0, { id: slideId })
    }
    expect(schedule.map((s) => s.id)).toEqual(["existing", "welcome", "prayer", "praise", "sermon", "offering", "benediction"])
  })

  it("does the same at the start", () => {
    const draft = [slide("countdown", { at: "start" }), slide("welcome", { after: "countdown" }), slide("notice", { at: "start" })]
    let schedule = [{ id: "existing" }]
    for (const { slideId, position } of chainSharedPositions(draft)) {
      schedule.splice(insertionIndex(schedule, position), 0, { id: slideId })
    }
    expect(schedule.map((s) => s.id)).toEqual(["countdown", "welcome", "notice", "existing"])
  })

  it("doesn't extend the end run with a slide placed after an earlier slide", () => {
    const draft = [slide("a", { at: "end" }), slide("b", { at: "end" }), slide("x", { after: "a" }), slide("c", { at: "end" })]
    expect(chainSharedPositions(draft).map((s) => s.position)).toEqual([{ at: "end" }, { after: "a" }, { after: "a" }, { after: "b" }])
  })
})

describe("countdown slides", () => {
  it("lets Apply add a countdown, and refuses a kind it can't build with a reason", () => {
    const countdown = { kind: "countdown", minutes: 5, label: "Service starts in" }
    expect(slidesToAdd({ songs: [], slides: [{ slideId: "c", slide: countdown, position: { at: "start" } }] })).toEqual([
      { slideId: "c", text: countdown, position: { at: "start" } },
    ])
    expect(() => slidesToAdd({ songs: [], slides: [{ slideId: "q", slide: { kind: "quiz" }, position: { at: "end" } }] })).toThrow(/quiz slide.*Reload/)
  })

  it("builds the countdown form's data, with the label escaped", () => {
    expect(countdownData({ minutes: 5, label: " <b>Service</b> starts in " })).toEqual({
      content: "&lt;b&gt;Service&lt;/b&gt; starts in",
      time: "00:05:00",
      timeLeft: "00:05:00",
    })
    expect(countdownData({ minutes: 60, label: "" }).time).toBe("01:00:00")
  })
})

describe("planPillarOrder", () => {
  const placements = [{ slideId: "countdown", position: { after: "welcome" } }]

  it("puts a slide back in its requested position after loading a failed reorder", () => {
    const { ordered, firstAffected } = planPillarOrder([
      { id: "welcome", index: 0 },
      { id: "sermon", index: 1 },
      { id: "countdown", index: 1 },
    ], placements)
    expect(ordered.map(({ id }) => id)).toEqual(["welcome", "countdown", "sermon"])
    expect(firstAffected).toBe(1)
  })

  it("retries the whole affected suffix when the local schedule is already in order", () => {
    const schedule = [
      { id: "welcome", index: 0 },
      { id: "countdown", index: 1 },
      { id: "sermon", index: 2 },
    ]
    const { ordered, firstAffected } = planPillarOrder(schedule, placements)
    expect(ordered).toEqual(schedule)
    expect(ordered.slice(firstAffected).map(({ id }) => id)).toEqual(["countdown", "sermon"])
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

describe("previewSlidesFor", () => {
  // Stands in for the app's slide builder: one slide per page of lyrics.
  const pages = vi.fn((song: { lyrics: string }) => song.lyrics.split("\n\n").map((page, i) => ({ id: `page_${i}`, contents: [page] }) as any))

  it("shows every slide a new song will make, built from the lyrics Apply will save", async () => {
    const item = { kind: "newSong", title: "Lantern on the Hill", artist: "Our Choir", lyrics: "page one\n\npage two\n\npage three" }

    const result = await previewSlidesFor(item, pages)

    expect(pages).toHaveBeenCalledWith({ title: "Lantern on the Hill", artist: "Our Choir", lyrics: item.lyrics })
    expect(result).toEqual({ slides: [expect.objectContaining({ contents: ["page one"] }), expect.anything(), expect.anything()], firstOnly: false })
  })

  it("shows only the first slide of a library song, since only its opening lines arrive before Apply", async () => {
    const item = { kind: "addSong", song: { title: "Way Maker", artist: "Sinach", lyrics: "opening lines\n\nmore", partial: true } }

    expect(await previewSlidesFor(item, pages)).toEqual({ slides: [expect.objectContaining({ contents: ["opening lines"] })], firstOnly: true })
  })

  it("shows every slide of the church's own song, whose full lyrics are in the preview", async () => {
    const item = { kind: "addSong", song: { title: "Our Anthem", artist: "Choir", lyrics: "one\n\ntwo", isOwn: true } }

    expect((await previewSlidesFor(item, pages))?.slides).toHaveLength(2)
  })

  it("draws nothing for the placement of a new song, whose slides are on its own card", async () => {
    const item = { kind: "addSong", song: { ref: "new-1", title: "Lantern on the Hill", isNew: true } }

    expect(await previewSlidesFor(item, pages)).toBeNull()
  })

  it("falls back to the text when the slides can't be built", async () => {
    const item = { kind: "newSong", title: "Broken", artist: null, lyrics: "x" }

    expect(await previewSlidesFor(item, () => { throw new Error("no settings yet") })).toBeNull()
    expect(await previewSlidesFor(item, () => [])).toBeNull()
  })
})

describe("describeFinish", () => {
  it("says done and drops the retry once applied", () => {
    expect(describeFinish({ status: "applied" }, true)).toEqual({ text: "Done. It's in the schedule.", keepPending: false, notice: null })
  })

  it("keeps the retry while slides are still saving, and only blames the connection when offline", () => {
    const online = describeFinish({ status: "slides_missing" }, true)
    const offline = describeFinish({ status: "slides_missing" }, false)
    expect(online.keepPending).toBe(true)
    expect(online.text).not.toMatch(/online/i)
    expect(offline.keepPending).toBe(true)
    expect(offline.text).toMatch(/back online/)
  })

  it("drops the retry and shows the reason when the server refuses or has lost the draft", () => {
    expect(describeFinish({ status: "refused", message: "These slides aren't part of this draft." }, true)).toEqual({
      text: null,
      keepPending: false,
      notice: "These slides aren't part of this draft.",
    })
    const lost = describeFinish({}, true)
    expect(lost.keepPending).toBe(false)
    expect(lost.notice).toBeTruthy()
  })
})

describe("withTimeout", () => {
  it("passes the result through when the work finishes in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50, "late")).resolves.toBe("ok")
  })

  it("rejects when nothing answers in time", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "The schedule didn't answer.")).rejects.toThrow("The schedule didn't answer.")
  })
})
