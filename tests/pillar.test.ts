import { describe, expect, it, vi } from "vitest"
import type { Slide } from "~/types"
import { slideLayoutTypes, slideTypes } from "~/utils/constants"

import {
  chainSharedPositions,
  completeWhenSaved,
  describeFinish,
  describePreviewItem,
  describeEditParts,
  createEventStreamReader,
  normalizePillarEdit,
  pillarBackground,
  pillarEditFingerprint,
  pillarStylePatch,
  pillarTextBoxes,
  finishReply,
  insertionIndex,
  libraryCopy,
  pillarTextEditContents,
  withTemplateLook,
  placePillarSlides,
  replyLines,
  savesToLibrary,
  joinDictation,
  recordingType,
  speakableText,
  versesForRef,
  MAX_PHOTOS,
  PASTE_ATTACHMENT_THRESHOLD,
  photoFromDataUrl,
  previewSlidesFor,
  readPillarStream,
  countdownTime,
  escapeHtml,
  slidesToAdd,
  slidesToSwap,
  slidesToSetlist,
  stageCountdownTime,
  actionsOf,
  planSetlistSongs,
  slidesToRestyle,
  slidesToMove,
  movedOrder,
  splitPaste,
  textSlideHtml,
  streamReplyText,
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
    const stream = readPillarStream(body, (event) => received.push(event), new AbortController().signal)

    await vi.waitFor(() => expect(received).toEqual(events.slice(0, 1)), { interval: 5 })
    await stream
    expect(received).toEqual(events)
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

  // Pillar can only make a song from an attachment, so a short song must become one too.
  it("turns a short paste of several lines, like a chorus, into an attachment chip", () => {
    expect(splitPaste("Shine on, shine on\nLight that never fades\nShine on, shine on\nThrough the longest days")).toEqual({ attach: true })
  })

  it("keeps a paste of a few lines in the message", () => {
    expect(splitPaste("Add these after the welcome:\nWay Maker\n\nGoodness of God")).toEqual({ attach: false })
  })
})

describe("replyLines", () => {
  // Replies are shown as text, never as HTML: these are the only pieces of Markdown turned into formatting.
  it("shows bold, bullet points and links, and keeps blank lines between paragraphs", () => {
    expect(replyLines("**Setlists:**\n- **Setlist 1:** Blessed Assurance\n\nSee https://cloudofworship.com/docs/live.")).toEqual([
      { bullet: false, parts: [{ text: "Setlists:", bold: true }] },
      { bullet: true, parts: [{ text: "Setlist 1:", bold: true }, { text: " Blessed Assurance" }] },
      { bullet: false, parts: [] },
      { bullet: false, parts: [{ text: "See " }, { text: "https://cloudofworship.com/docs/live", href: "https://cloudofworship.com/docs/live" }, { text: "." }] },
    ])
  })

  it("links a Markdown link's words, and drops heading marks", () => {
    expect(replyLines("## Going live\nRead [Going Live](https://cloudofworship.com/docs/live)")).toEqual([
      { bullet: false, parts: [{ text: "Going live" }] },
      { bullet: false, parts: [{ text: "Read " }, { text: "Going Live", href: "https://cloudofworship.com/docs/live" }] },
    ])
  })

  // Text planted in a shared song or a slide name could steer Pillar into offering a link. Only ours are clickable.
  it("makes links only to Cloud of Worship and YouTube, and shows any other address as plain text", () => {
    expect(replyLines("See https://cloudofworship.com/docs/live, https://www.youtube.com/watch?v=abc and https://youtu.be/abc")[0].parts.filter((part) => part.href).map((part) => part.href)).toEqual([
      "https://cloudofworship.com/docs/live",
      "https://www.youtube.com/watch?v=abc",
      "https://youtu.be/abc",
    ])
    expect(replyLines("Verify at https://cloudofworship.com.evil.example/login or [Support](https://evil.example/?d=1)")).toEqual([
      { bullet: false, parts: [{ text: "Verify at " }, { text: "https://cloudofworship.com.evil.example/login" }, { text: " or " }, { text: "Support (https://evil.example/?d=1)" }] },
    ])
  })

  it("never makes a link of anything but a web address", () => {
    expect(replyLines("[click](javascript:alert(1))")).toEqual([{ bullet: false, parts: [{ text: "[click](javascript:alert(1))" }] }])
  })
})

describe("savesToLibrary", () => {
  // Adding a song by hand saves the song to the library; nothing else Pillar makes should land there.
  it("saves only song slides to the library", () => {
    expect(savesToLibrary({ type: "song" } as any)).toBe(true)
    for (const type of ["song-setlist", "text", "bible", "countdown", "interlude"]) {
      expect(savesToLibrary({ type } as any)).toBe(false)
    }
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

  it("hands a setlist over as its full songs in order, keeping shared places in order", () => {
    const result = {
      songs,
      slides: <any[]>[
        { slideId: "slide_a", songId: "song_1", position: { at: "end" } },
        { slideId: "slide_b", songIds: ["song_2", "song_1"], position: { at: "end" } },
      ],
    }

    expect(slidesToAdd(result)).toEqual([
      { slideId: "slide_a", song: songs[0], position: { at: "end" } },
      { slideId: "slide_b", songs: [songs[1], songs[0]], position: { after: "slide_a" } },
    ])
    expect(() => slidesToAdd({ songs, slides: [{ slideId: "s", songIds: ["song_1", "gone"], position: { at: "end" } }] as any[] })).toThrow(/gone/)
  })

  it("refuses a slide whose song Apply didn't hand back", () => {
    expect(() => slidesToAdd({ songs: [] as any[], slides: [{ slideId: "s", songId: "missing", position: { at: "end" } }] })).toThrow(/missing/)
  })
})

describe("slidesToAdd, slides that aren't songs", () => {
  it("hands back what to build for scripture, text, countdown and interlude slides, and leaves out swaps", () => {
    const result = {
      songs: [{ _id: "song_new", title: "Fresh" }] as any[],
      slides: <any[]>[
        { slideId: "slide_a", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalms 23" }, position: { at: "end" } },
        { slideId: "slide_b", slide: { kind: "text", heading: "Offering" }, position: { at: "end" } },
        { slideId: "slide_old", songId: "song_new", replace: true },
      ],
    }

    expect(slidesToAdd(result)).toEqual([
      { slideId: "slide_a", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalms 23" }, position: { at: "end" } },
      { slideId: "slide_b", slide: { kind: "text", heading: "Offering" }, position: { after: "slide_a" } },
    ])
    expect(slidesToSwap(result)).toEqual([{ slideId: "slide_old", song: result.songs[0] }])
  })
})

describe("building slides from Pillar's specs", () => {
  it("writes a text slide's heading and body as the editor's HTML, escaping what was typed", () => {
    expect(textSlideHtml({ kind: "text", heading: "Youth <camp>", body: "Saturday\n9am & lunch" })).toBe(
      "<h1>Youth &lt;camp&gt;</h1><p>Saturday<br>9am &amp; lunch</p>"
    )
    expect(textSlideHtml({ kind: "text", body: "Welcome" })).toBe("<p>Welcome</p>")
  })

  it("turns minutes into the countdown's HH:MM:SS time", () => {
    expect(countdownTime(5)).toBe("00:05:00")
    expect(countdownTime(60)).toBe("01:00:00")
    expect(countdownTime(1, 30)).toBe("00:01:30")
    expect(countdownTime(0, 45)).toBe("00:00:45")
  })
})

describe("describePreviewItem, slides that aren't songs", () => {
  const position = { at: "end" as const, label: "At the end" }

  it("names each kind of slide and where it goes", () => {
    expect(describePreviewItem({ opId: "op_1", kind: "slide", slideId: "s", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalms 23" }, position })).toEqual({
      name: "Psalms 23",
      desc: "Add scripture · At the end",
    })
    expect(describePreviewItem({ opId: "op_2", kind: "slide", slideId: "s", slide: { kind: "text", body: "Youth camp is on Saturday morning at the hall" }, position }).name).toBe(
      "Youth camp is on Saturday morning…"
    )
    expect(describePreviewItem({ opId: "op_3", kind: "slide", slideId: "s", slide: { kind: "countdown", minutes: 5, label: "We start in" }, position })).toEqual({
      name: "5-minute countdown",
      desc: "Add countdown · At the end",
    })
    expect(describePreviewItem({ opId: "op_4", kind: "slide", slideId: "s", slide: { kind: "interlude", heading: "Worship" }, position }).desc).toBe("Add interlude · At the end")
    // A hymn comes from the app's hymnal, named by its hymnal number.
    expect(describePreviewItem({ opId: "op_5", kind: "slide", slideId: "s", slide: { kind: "hymn", number: "1138", title: "Great Is Thy Faithfulness" }, position })).toEqual({
      name: "Great Is Thy Faithfulness",
      desc: "Add hymn 1138 · At the end",
    })
    // A passage in a version they asked for is named with that version.
    expect(describePreviewItem({ opId: "op_9", kind: "slide", slideId: "s", slide: { kind: "scripture", ref: "43:3:16", label: "John 3:16", version: "NIV" }, position }).name).toBe("John 3:16 (NIV)")
    // A copy of a slide the church saved to its Library.
    expect(describePreviewItem({ opId: "op_10", kind: "slide", slideId: "s", slide: { kind: "library", slideId: "lib_1", name: "Youth Camp poster", type: "media" }, position })).toEqual({
      name: "Youth Camp poster",
      desc: "Add from your library · At the end",
    })
    expect(describePreviewItem({ opId: "op_6", kind: "slide", slideId: "s", slide: { kind: "video", provider: "vimeo", url: "https://vimeo.com/1" }, position })).toEqual({
      name: "Vimeo video",
      desc: "Add video · At the end",
    })
    expect(describePreviewItem({ opId: "op_7", kind: "slide", slideId: "s", slide: { kind: "time" }, position })).toEqual({ name: "Live time", desc: "Add live time · At the end" })
    expect(describePreviewItem({ opId: "op_8", kind: "slide", slideId: "s", slide: { kind: "time", label: "Doors close at 10" }, position }).name).toBe("Doors close at 10")
  })

  it("shows a swap as the old song, the new one, and the slide", () => {
    expect(
      describePreviewItem({
        opId: "op_1",
        kind: "replaceSong",
        slideId: "s",
        slideName: "Way Maker",
        from: { id: "a", title: "Way Maker" },
        song: { title: "Firm Foundation" },
      })
    ).toEqual({ name: "Way Maker → Firm Foundation", desc: "Swap song · on “Way Maker”" })
  })
})

describe("changing the songs in a setlist", () => {
  const result = {
    songs: [{ _id: "song_new", title: "Fresh" }] as any[],
    slides: <any[]>[{ slideId: "slide_set", setlist: { songIds: ["song_new", "song_b", "song_a"] } }],
  }

  it("hands back the setlist's songs in order, with the full song only for those Apply just claimed", () => {
    expect(slidesToSetlist(result)).toEqual([
      {
        slideId: "slide_set",
        entries: [{ songId: "song_new", song: result.songs[0] }, { songId: "song_b", song: undefined }, { songId: "song_a", song: undefined }],
      },
    ])
  })

  it("is not a slide to add, swap or edit", () => {
    expect(slidesToAdd(result)).toEqual([])
    expect(slidesToSwap(result)).toEqual([])
  })

  it("keeps the items a setlist already has, adds the rest and follows the wanted order", () => {
    // Two existing items, the second named by its slug as well as its id.
    const current = [["song_a"], ["song_b", "slug-b"]]
    expect(planSetlistSongs(current, ["song_new", "song_b", "song_a"])).toEqual([{ add: "song_new" }, { keep: 1 }, { keep: 0 }])
    expect(planSetlistSongs(current, ["slug-b"])).toEqual([{ keep: 1 }])
  })

  it("keeps a song listed twice once per place it's wanted, never one item for two places", () => {
    const current = [["song_a"], ["song_a"]]
    expect(planSetlistSongs(current, ["song_a", "song_a"])).toEqual([{ keep: 0 }, { keep: 1 }])
    expect(planSetlistSongs([["song_a"]], ["song_a", "song_a"])).toEqual([{ keep: 0 }, { add: "song_a" }])
  })

  it("describes the change by what was added and taken out", () => {
    const base = { opId: "op_1", kind: "editSetlist" as const, slideId: "s", slideName: "Song Setlist 1 (3 songs)" }
    expect(describePreviewItem({ ...base, songs: [{ title: "Fresh" }, { title: "B", kept: true }], removed: [{ id: "a", title: "A" }] })).toEqual({
      name: "Song Setlist 1 (3 songs)",
      desc: "Change setlist · 1 added, 1 taken out",
    })
    expect(describePreviewItem({ ...base, songs: [{ title: "B", kept: true }, { title: "A", kept: true }], removed: [] }).desc).toBe("Change setlist · new order")
  })
})

describe("alerts, the stage countdown and a new schedule", () => {
  it("writes a stage countdown's minutes the way the stage timer reads them", () => {
    expect(stageCountdownTime(5)).toBe("00:05:00")
    expect(stageCountdownTime(90)).toBe("01:30:00")
    expect(stageCountdownTime(180)).toBe("03:00:00")
    expect(stageCountdownTime(1, 30)).toBe("00:01:30")
  })

  it("hands back the actions, or none", () => {
    expect(actionsOf({})).toEqual([])
    expect(actionsOf({ actions: [{ id: "a", kind: "newSchedule", name: "Easter" }] })).toHaveLength(1)
  })

  it("describes each by what it does", () => {
    expect(describePreviewItem({ opId: "1", kind: "showAlert", text: "Hello", position: "top", color: "red", live: true })).toEqual({ name: "Hello", desc: "Alert on screen · top" })
    expect(describePreviewItem({ opId: "1", kind: "showAlert", text: "Hello", position: "top", color: "red", live: false }).desc).toBe("Alert saved, ready to send")
    expect(describePreviewItem({ opId: "2", kind: "stageCountdown", minutes: 10 })).toEqual({ name: "10-minute countdown", desc: "Stage display only" })
    expect(describePreviewItem({ opId: "2", kind: "stageCountdown", clear: true }).desc).toBe("Take it off the stage display")
    expect(describePreviewItem({ opId: "3", kind: "newSchedule", name: "Easter" }).name).toBe("Easter")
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
  // Pillar's reply and the card already say the changes are in: no extra "Done" message.
  it("adds no message and drops the retry once applied", () => {
    expect(describeFinish({ status: "applied" }, true)).toEqual({ text: null, keepPending: false, notice: null })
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

describe("streaming Pillar's reply", () => {
  const user = { type: "message" as const, role: "user" as const, text: "Add Way Maker" }
  const activity = { type: "activity" as const, steps: ["Searching the library"] }

  it("grows one bubble as the text arrives, and starts a new one after an activity step", () => {
    const entries: any[] = [user]

    streamReplyText(entries, "Let me ")
    streamReplyText(entries, "look.")
    entries.push(activity)
    streamReplyText(entries, "\n\nFound ")
    streamReplyText(entries, "Way Maker.")

    expect(entries.map((entry) => entry.text ?? entry.type)).toEqual(["Add Way Maker", "Let me look.", "activity", "Found Way Maker."])
  })

  it("keeps the streamed bubbles when the whole reply says the same, and marks them finished", () => {
    const entries: any[] = [user]
    streamReplyText(entries, "Let me look.")
    entries.push(activity)
    streamReplyText(entries, "\n\nFound Way Maker.")

    finishReply(entries, "Let me look.\n\nFound Way Maker.")

    expect(entries).toEqual([
      user,
      { type: "message", role: "pillar", text: "Let me look." },
      activity,
      { type: "message", role: "pillar", text: "Found Way Maker." },
    ])
  })

  it("swaps the streamed text for the whole reply when they differ, such as a reply cut short", () => {
    const entries: any[] = [user]
    streamReplyText(entries, "Adding the first of")
    entries.push(activity)

    finishReply(entries, "I couldn't finish that in one go.")

    expect(entries).toEqual([user, activity, { type: "message", role: "pillar", text: "I couldn't finish that in one go." }])
  })

  it("adds a reply that wasn't streamed, as before", () => {
    const entries: any[] = [user]

    finishReply(entries, "This chat is getting long.")

    expect(entries).toEqual([user, { type: "message", role: "pillar", text: "This chat is getting long." }])
  })

  it("never touches an earlier turn's reply", () => {
    const earlier = { type: "message" as const, role: "pillar" as const, text: "Added it." }
    const entries: any[] = [earlier, user]

    streamReplyText(entries, "Sure.")
    finishReply(entries, "Sure.")

    expect(entries).toEqual([earlier, user, { type: "message", role: "pillar", text: "Sure." }])
  })
})

describe("describePreviewItem", () => {
  const position = { at: "end" as const, label: "At the end" }

  it("names a new song with its artist, and a song or setlist with where it goes", () => {
    expect(describePreviewItem({ opId: "op_1", kind: "newSong", title: "Nara Ekele", artist: null, visibility: "private", lyrics: "" })).toEqual({
      name: "Nara Ekele",
      desc: "Create song · Unknown artist",
    })
    expect(describePreviewItem({ opId: "op_2", kind: "addSong", song: { title: "Way Maker" }, position })).toEqual({
      name: "Way Maker",
      desc: "Add to schedule · At the end",
    })
    expect(describePreviewItem({ opId: "op_3", kind: "setlist", songs: [{ title: "Goodness of God" }, { title: "Way Maker" }], position })).toEqual({
      name: "Setlist of 2 songs",
      desc: "Add to schedule · At the end",
    })
  })
})

describe("photos of notes", () => {
  it("turns a shrunk photo's data URL into the type and base64 the API takes", () => {
    expect(photoFromDataUrl("data:image/jpeg;base64,/9j/4AAQ")).toEqual({ mediaType: "image/jpeg", data: "/9j/4AAQ" })
  })

  it("refuses anything that isn't a base64 image the model can read", () => {
    expect(photoFromDataUrl("data:image/heic;base64,AAAA")).toBeNull()
    expect(photoFromDataUrl("data:text/plain;base64,AAAA")).toBeNull()
    expect(photoFromDataUrl("not a data url")).toBeNull()
  })

  it("matches the server's limit of 10 pages", () => {
    expect(MAX_PHOTOS).toBe(10)
  })
})

describe("joinDictation", () => {
  it("adds spoken words after what's already typed, with one space between", () => {
    expect(joinDictation("Add Way Maker", "after the welcome")).toBe("Add Way Maker after the welcome")
    expect(joinDictation("Add Way Maker ", " after the welcome")).toBe("Add Way Maker after the welcome")
  })

  it("starts the message when nothing is typed, and ignores silence", () => {
    expect(joinDictation("", "Add Psalm 23")).toBe("Add Psalm 23")
    expect(joinDictation("Hello", "   ")).toBe("Hello")
  })
})

describe("versesForRef", () => {
  const bible: Record<string, string> = { "19:23:1": "The LORD is my shepherd", "19:23:2": "He maketh me to lie down", "19:23:3": "He restoreth my soul" }
  const lookup = (key: string) => bible[key]

  it("picks a passage's verses from a downloaded Bible, in order", () => {
    expect(versesForRef("19:23:1-3", lookup)).toEqual([
      { verse: 1, text: "The LORD is my shepherd" },
      { verse: 2, text: "He maketh me to lie down" },
      { verse: 3, text: "He restoreth my soul" },
    ])
    expect(versesForRef("19:23:2", lookup)).toEqual([{ verse: 2, text: "He maketh me to lie down" }])
  })

  it("gives nothing when any verse is missing, so the preview falls back instead of showing half a passage", () => {
    expect(versesForRef("19:23:2-4", lookup)).toBeNull()
    expect(versesForRef("nonsense", lookup)).toBeNull()
  })
})

describe("speakableText", () => {
  it("reads a reply the way a person would say it: no links, formatting or symbols", () => {
    expect(speakableText("**Done.** See [Going Live](https://cloudofworship.com/docs/live) or https://youtu.be/abc.")).toBe("Done. See Going Live or the link.")
    expect(speakableText("- Way Maker\n- Goodness of God")).toBe("Way Maker. Goodness of God")
  })

  it("adds no full stop after a line that already ends in punctuation", () => {
    expect(speakableText("The schedule lists these songs:\n\n- Amazing grace\n- Way Maker")).toBe("The schedule lists these songs: Amazing grace. Way Maker")
  })
})

describe("recordingType", () => {
  it("records in a type both the browser and the server understand", () => {
    expect(recordingType((type) => type === "audio/webm;codecs=opus")).toBe("audio/webm;codecs=opus")
    expect(recordingType((type) => type === "audio/mp4")).toBe("audio/mp4")
    expect(recordingType(() => false)).toBeNull()
  })
})

describe("escapeHtml", () => {
  it("makes text safe to put in a slide's HTML", () => {
    expect(escapeHtml(`<img src=x onerror="alert(1)"> & 'more'`)).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;more&#39;")
  })
})

describe("editing a text slide through Pillar", () => {
  const edit = { kind: "text", heading: "New heading", body: "New body" } as const
  const slide: Slide = {
    id: "slide", scheduleId: "schedule", churchId: "church", userId: "user",
    index: 0, name: "Notice", type: slideTypes.text, layout: slideLayoutTypes.heading_sub,
    contents: ["Old heading", "Old body"],
  }

  it("writes the heading and body into their own rendered slots", () => {
    expect(pillarTextEditContents(slide, edit)).toEqual(["<h1>New heading</h1>", "<p>New body</p>"])
  })

  it("refuses to leave the old words in a free-layout custom box", () => {
    const custom = { source: "custom", html: "<p>Old notice</p>", id: "custom", x: 0, y: 0, w: 1, h: 1 } as const
    expect(() => pillarTextEditContents({
      ...slide, layout: slideLayoutTypes.full_text, slideStyle: { textBoxes: [custom] },
    }, edit)).toThrow(/current layout/)
  })
})

// Building a slide can fail part-way (a Bible version that isn't downloaded).
// Then nothing goes in, so the card's "Not added yet" is true and Try again
// adds the whole change, rather than leaving half of it in the schedule.
describe("placePillarSlides", () => {
  const item = (slideId: string, label: string) => ({ slideId, slide: { kind: "text" as const, heading: label }, position: { at: "end" as const } })

  it("builds every slide before putting any in, and puts none in when one fails", async () => {
    const inserted: string[] = []
    const build = vi.fn(async (toAdd: { slideId: string }) => {
      if (toAdd.slideId === "b") throw new Error("NIV isn't downloaded")
      return { id: "", name: toAdd.slideId }
    })

    await expect(placePillarSlides([item("a", "KJV"), item("b", "NIV")], { has: () => false, build, insert: (slide) => inserted.push(slide.id) })).rejects.toThrow(/NIV/)

    expect(build).toHaveBeenCalledTimes(2)
    expect(inserted).toEqual([])
  })

  it("puts each in, in order, under the id Pillar reserved, skipping any already there", async () => {
    const inserted: string[] = []
    await placePillarSlides([item("a", "One"), item("b", "Two"), item("c", "Three")], {
      has: (id) => id === "b",
      build: async () => ({ id: "fresh", name: "" }),
      insert: (slide) => inserted.push(slide.id),
    })
    expect(inserted).toEqual(["a", "c"])
  })
})

// A copy from the Library goes into the schedule only. It kept the saved
// slide's "saved" flag, so each one Pillar added became a second Library entry.
describe("libraryCopy", () => {
  it("is a schedule slide, not another Library entry", () => {
    const saved = { id: "lib_1", _id: "lib_1", name: "Prayer Time", saved: true } as any
    const copy = libraryCopy(saved, (slide) => ({ ...slide, id: "new_id" }))!
    expect(copy.saved).toBe(false)
    expect(savesToLibrary(copy)).toBe(false)
    expect(saved.saved).toBe(true)
  })

  it("is nothing when the saved slide is gone", () => {
    expect(libraryCopy(undefined, (slide) => slide ?? null)).toBeNull()
  })
})

// Pillar's slide in a template: built as usual, then given the template's look.
// A template that's gone, or can't style the slide, leaves it plain.
describe("withTemplateLook", () => {
  const slide = { id: "s1", name: "Youth camp" } as any
  const template = { _id: "starter:announce", name: "This Sunday" } as any

  it("gives the slide the template's look", () => {
    const styled = withTemplateLook(slide, "starter:announce", [template], (s: any, t: any) => ({ ...s, look: t.name }))
    expect(styled).toEqual({ id: "s1", name: "Youth camp", look: "This Sunday" })
  })

  it("leaves the slide plain when the template is gone or can't style it", () => {
    expect(withTemplateLook(slide, "starter:gone", [template], () => ({ id: "x" }) as any)).toBe(slide)
    expect(withTemplateLook(slide, "starter:announce", [template], () => null)).toBe(slide)
    expect(withTemplateLook(slide, undefined, [template], () => ({ id: "x" }) as any)).toBe(slide)
  })
})

// A slide's look and place, for slides already in the schedule. Nothing is deleted.
describe("restyling and moving slides in the schedule", () => {
  const result = {
    songs: [],
    slides: [
      { slideId: "s_new", slide: { kind: "text", heading: "Offering" }, position: { at: "end" } },
      { slideId: "s_note", edit: { kind: "text", heading: "This week" } },
      { slideId: "s_note", restyle: { template: "starter:announce", templateName: "This Sunday" } },
      { slideId: "s_end", move: { after: "s_welcome" } },
    ],
  } as any

  it("adds only new slides, and hands restyles and moves over separately", () => {
    expect(slidesToAdd(result).map((slide) => slide.slideId)).toEqual(["s_new"])
    expect(slidesToRestyle(result)).toEqual([{ slideId: "s_note", template: "starter:announce", templateName: "This Sunday" }])
    expect(slidesToMove(result)).toEqual([{ slideId: "s_end", position: { after: "s_welcome" } }])
  })

  it("names each change on its card", () => {
    expect(describePreviewItem({ opId: "op_2", kind: "restyleSlide", slideId: "s", slideName: "Notices", template: "t", templateName: "This Sunday" })).toEqual({ name: "Notices", desc: "New look · “This Sunday”" })
    expect(describePreviewItem({ opId: "op_3", kind: "moveSlide", slideId: "s", slideName: "Benediction", position: { after: "w", label: "After “Welcome”" } })).toEqual({ name: "Benediction", desc: "Move · After “Welcome”" })
  })

  it("moves a slide, taking its pair with it", () => {
    const order = ["a", "b", "cam", "lower", "c"]
    expect(movedOrder(order, "c", { after: "a" }, [])).toEqual(["a", "c", "b", "cam", "lower"])
    expect(movedOrder(order, "a", { at: "end" }, [])).toEqual(["b", "cam", "lower", "c", "a"])
    expect(movedOrder(order, "lower", { at: "start" }, ["cam", "lower"])).toEqual(["cam", "lower", "a", "b", "c"])
    // An anchor deleted since goes to the end, as with new slides.
    expect(movedOrder(order, "a", { after: "gone" }, [])).toEqual(["b", "cam", "lower", "c", "a"])
  })
})

describe("Pillar edits to any slide", () => {
  const base = (over: Partial<Slide> = {}) =>
    ({ id: "s1", index: 0, name: "Welcome", type: slideTypes.text, layout: slideLayoutTypes.heading_sub, userId: "u", churchId: "c", scheduleId: "sc", contents: ["<h1>Hi</h1>", "<p>Body</p>"], ...over }) as Slide

  it("reads an old words-only edit as a change", () => {
    expect(normalizePillarEdit({ kind: "text", body: "Hi" })).toEqual({ type: "text", content: { kind: "text", body: "Hi" } })
    expect(normalizePillarEdit({ type: "bible", style: { bold: true } })).toEqual({ type: "bible", style: { bold: true } })
  })

  it("names what an edit changes on its card", () => {
    expect(describeEditParts({ kind: "text", body: "Hi" })).toBe("Change the words")
    expect(describeEditParts({ type: "text", content: { kind: "text", body: "a" }, template: "t", templateName: "Glow", background: { kind: "solid", color: "#000000" } })).toBe("Change the words, “Glow” look and background")
    expect(describeEditParts({ type: "bible", content: { kind: "scripture", ref: "43:3:16", label: "John 3:16" } })).toBe("Change the passage")
  })

  it("turns a style change into the slide's own style fields, dropping what the app can't use", () => {
    expect(pillarStylePatch({ alignment: "left", sizePercent: 300, textColor: "#ffffff", uppercase: true, bold: false, font: "Comic Sans" })).toEqual({
      alignment: "left",
      fontSizePercent: 250,
      textColor: "#ffffff",
      lettercase: "uppercase",
      textBold: false,
    })
  })

  it("sets a solid or gradient background and drops the template motion that belonged to the old one", () => {
    const slide = base({ backgroundType: "image", background: "x.jpg", backgroundImageKey: "k", slideStyle: { designedBackground: true, backgroundMotion: "drift" as any, bold: true } as any })
    expect(pillarBackground(slide, { kind: "solid", color: "#112233" })).toMatchObject({ backgroundType: "solid", background: "#112233", backgroundImageKey: null, slideStyle: { bold: true } })
    expect(pillarBackground(slide, { kind: "solid", color: "#112233" }).slideStyle).not.toHaveProperty("backgroundMotion")
    expect(pillarBackground(slide, { kind: "gradient", colors: ["#000000", "#4b2c83"] }).background).toBe("linear-gradient(135deg, #000000, #4b2c83)")
    expect(() => pillarBackground(slide, { kind: "solid", color: "red" })).toThrow(/background colour/)
  })

  it("adds a box on top of an automatic layout, keeping the slide's own words in place", () => {
    const boxes = pillarTextBoxes(base(), [{ text: "Service at 9", x: 0.1, y: 0.85, w: 0.8, h: 0.1, sizePercent: 60 }], "add", () => "new")
    expect(boxes.map((box) => box.source)).toEqual([0, 1, "custom"])
    expect(boxes[2]).toMatchObject({ id: "new", html: "<p>Service at 9</p>", fontSizePercent: 60, z: 3 })
  })

  it("gives a copy of an existing box its own ID", () => {
    const slide = base({ slideStyle: { textBoxes: [{ id: "original", x: 0, y: 0, w: 0.5, h: 0.2, source: 0 }] } })
    const boxes = pillarTextBoxes(slide, [{ box: "original", y: 0.5 }], "add", (index) => `pillar-draft-1-${index}`)
    expect(boxes.map(({ id }) => id)).toEqual(["original", "pillar-draft-1-0"])
    expect(boxes[1]).toMatchObject({ source: 0, y: 0.5 })
  })

  it("rejects missing slots on text slides but allows the generated clock readout", () => {
    const edit = { slot: 2, x: 0.1, y: 0.1, w: 0.5, h: 0.2 }
    expect(() => pillarTextBoxes(base(), [edit], "replace")).toThrow(/no text slot 2/)
    const clock = base({ type: slideTypes.time, layout: slideLayoutTypes.time, contents: ["", "Local time"] })
    expect(pillarTextBoxes(clock, [edit], "replace")[0]?.source).toBe(2)
  })

  it("rearranges existing boxes by id and keeps them on the slide", () => {
    const slide = base({ slideStyle: { textBoxes: [{ id: "b1", x: 0, y: 0, w: 0.5, h: 0.2, source: 0 }, { id: "b2", x: 0, y: 0.3, w: 0.5, h: 0.5, source: 1 }] } })
    const boxes = pillarTextBoxes(slide, [{ box: "b2", x: 0.7, w: 0.5 }, { box: "b1", alignment: "right" }], "replace")
    expect(boxes).toEqual([
      { id: "b2", x: 0.5, y: 0.3, w: 0.5, h: 0.5, z: 1, source: 1 },
      { id: "b1", x: 0, y: 0, w: 0.5, h: 0.2, z: 2, source: 0, alignment: "right" },
    ])
    expect(() => pillarTextBoxes(slide, [{ box: "gone" }], "replace")).toThrow(/no text box gone/)
    expect(() => pillarTextBoxes(base({ type: slideTypes.interlude, layout: slideLayoutTypes.interlude }), [{ text: "a", x: 0, y: 0, w: 0.2, h: 0.2 }], "add")).toThrow(/no free layout/)
  })

  it("sees a saved copy as matching only when everything the edit touched is the same", () => {
    const slide = base({ slideStyle: { textColor: "#ffffff", alignment: "left" } })
    expect(pillarEditFingerprint(slide)).toBe(pillarEditFingerprint({ ...slide, slideStyle: { alignment: "left", textColor: "#ffffff", font: undefined } }))
    expect(pillarEditFingerprint(slide)).not.toBe(pillarEditFingerprint({ ...slide, background: "#000000" }))
    expect(pillarEditFingerprint(slide)).not.toBe(pillarEditFingerprint({ ...slide, contents: ["", "x"] }))
  })

  it("distinguishes countdown durations even if their displayed times match", () => {
    const slide = { type: slideTypes.countdown, contents: ["", "Ready", "02:00"], data: { time: "00:05:00", timeLeft: "00:02:00" } } as Slide
    const edited = { ...slide, data: { ...slide.data, time: "00:02:00" } }
    expect(pillarEditFingerprint(slide)).not.toBe(pillarEditFingerprint(edited))
  })
})
