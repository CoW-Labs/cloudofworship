// The Pillar panel's logic that doesn't need Vue or the app's stores, so it
// can be tested on its own: reading the reply stream, deciding when a paste
// becomes an attachment, pairing Apply's songs with their reserved slides,
// working out where each slide goes, and finishing Apply once the slides
// have reached the server.
import type { Song } from "~/types"

/** A paste longer than this becomes an attachment chip instead of message text. */
export const PASTE_ATTACHMENT_THRESHOLD = 500

export type PillarPosition = { after: string } | { at: "start" | "end" }

export type PillarPreviewItem =
  | { opId: string; kind: "newSong"; title: string; artist?: string | null; visibility: "global" | "private"; lyrics: string }
  | { opId: string; kind: "addSong"; song: { title: string; artist?: string | null; lyrics?: string; partial?: boolean }; position: PillarPosition & { label: string } }
  | { opId: string; kind: "setlist"; slideId?: string; songs: { title: string; artist?: string | null; lyrics?: string; partial?: boolean }[]; position: PillarPosition & { label: string } }
  | PillarSlideItem

/**
 * A slide that isn't a song (a text slide so far). The server may add kinds the
 * panel doesn't know yet, so every reader must cope with an unknown `slide.kind`.
 */
export type PillarSlideItem = {
  opId: string
  kind: "slide"
  slideId?: string
  slide: { kind: string; heading?: string; [key: string]: unknown }
  position: PillarPosition & { label: string }
}

export type PillarPreview = { draftId: string; version: number; items: PillarPreviewItem[] }

export type PillarEvent =
  | { type: "progress"; text: string }
  | { type: "ask"; askId: string; questions: PillarQuestion[] }
  | ({ type: "preview" } & PillarPreview)
  | { type: "messageDelta"; text: string }
  | { type: "message"; text: string; code?: string }
  | { type: "error"; code: string; message: string }
  | { type: "done" }

export type PillarQuestion = {
  id: string
  kind: "duplicate" | "visibility" | "choice"
  question: string
  options: { id: string; label: string; default?: boolean }[]
}

/**
 * Reads a server-sent event stream fed in chunks, calling `onEvent` with each
 * complete event's JSON. Anything else (comments, broken JSON) is skipped.
 */
export function createEventStreamReader(onEvent: (event: PillarEvent) => void) {
  let buffer = ""
  return (chunk: string) => {
    buffer += chunk
    const parts = buffer.split(/\r?\n\r?\n/)
    buffer = parts.pop() ?? ""
    for (const part of parts) {
      const data = part
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n")
      if (!data) continue
      let event: PillarEvent
      try {
        event = JSON.parse(data)
      } catch {
        continue
      }
      if (typeof event?.type === "string") onEvent(event)
    }
  }
}

/** Delivers SSE events in wire order as soon as their bytes arrive. */
export async function readPillarStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: PillarEvent) => void,
  signal: AbortSignal
) {
  if (signal.aborted) return
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const feed = createEventStreamReader((event) => {
    if (!signal.aborted) onEvent(event)
  })
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (signal.aborted) return
      feed(decoder.decode(value, { stream: !done }))
      if (done) return
    }
  } finally {
    signal.removeEventListener("abort", cancel)
    reader.releaseLock()
  }
}

/** Whether pasted text should become an attachment chip. */
export const splitPaste = (pasted: string) => ({ attach: [...pasted].length > PASTE_ATTACHMENT_THRESHOLD })

type ApplyResult = {
  songs: Song[]
  slides: (
    | { slideId: string; songId: string; position: PillarPosition }
    | { slideId: string; songIds: string[]; position: PillarPosition }
    | { slideId: string; slide: PillarSlideItem["slide"]; position: PillarPosition }
  )[]
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * A text slide's contents: an empty first box and the text box, in the same
 * TipTap HTML the editor writes (a heading, then any body). The text came from
 * the model, so it is escaped rather than trusted as markup.
 */
export function textSlideContents(slide: { heading?: unknown; body?: unknown; subtitle?: unknown }) {
  const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "")
  const heading = clean(slide.heading)
  const body = clean(slide.body) || clean(slide.subtitle)
  return {
    name: heading || body.slice(0, 40) || "Text slide",
    contents: ["", [heading ? `<h1>${escapeHtml(heading)}</h1>` : "", body ? `<p>${escapeHtml(body).replace(/\n/g, "<br>")}</p>` : ""].join("")],
  }
}

/**
 * A countdown slide's data, in the shape the countdown form makes. The label
 * is shown as HTML on the slide and came from the model, so it is escaped.
 */
export function countdownData(slide: { minutes?: unknown; label?: unknown }) {
  const minutes = Math.min(60, Math.max(1, Math.round(Number(slide.minutes)) || 5))
  const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`
  return { content: escapeHtml(typeof slide.label === "string" ? slide.label.trim() : ""), time, timeLeft: time }
}

/** The non-song slide kinds Apply can build. Any other kind fails Apply with a reason. */
export const ADDABLE_SLIDE_KINDS = new Set(["text", "interlude", "countdown"])

export type PillarSlideToAdd =
  | { slideId: string; song: Song; position: PillarPosition; text?: undefined; setlist?: undefined }
  | { slideId: string; text: PillarSlideItem["slide"]; position: PillarPosition; song?: undefined; setlist?: undefined }
  | { slideId: string; setlist: Song[]; position: PillarPosition; song?: undefined; text?: undefined }

/**
 * Slides are inserted one at a time, so two slides given the same place (both
 * "after Welcome", both "at the end") would end up in reverse. Each later one
 * is chained after the one before it instead, which keeps the order the
 * preview showed.
 *
 * "At the end" means after whatever is last once the earlier changes are in,
 * not after the last slide that was also given "at the end": in Welcome (end),
 * Prayer (after Welcome), Sermon (end), the sermon goes after Prayer. So the
 * run of slides at each end is tracked, and a slide placed right after the
 * last one in that run extends it. The start works the same way.
 */
export function chainSharedPositions<T extends { slideId: string; position: PillarPosition }>(slides: T[]): T[] {
  const lastAfter = new Map<string, string>()
  const lastIn: Record<"start" | "end", string | null> = { start: null, end: null }
  return slides.map((slide) => {
    let position: PillarPosition = slide.position
    if ("after" in position) {
      const previous = lastAfter.get(position.after)
      lastAfter.set(position.after, slide.slideId)
      if (previous) position = { after: previous }
    } else if (lastIn[position.at]) {
      position = { after: lastIn[position.at]! }
    }
    for (const end of ["start", "end"] as const) {
      const placedHere = "at" in slide.position && slide.position.at === end
      if (placedHere || ("after" in position && position.after === lastIn[end])) lastIn[end] = slide.slideId
    }
    return position === slide.position ? slide : { ...slide, position }
  })
}

/** Each reserved slide with the full song it shows, in the order Apply gave them. */
export function slidesToAdd(result: ApplyResult): PillarSlideToAdd[] {
  const songs = new Map((result.songs ?? []).map((song) => [String(song._id ?? song.id), song]))
  return chainSharedPositions(
    result.slides.map((entry): PillarSlideToAdd => {
      const { slideId, position } = entry
      if ("slide" in entry) {
        if (!ADDABLE_SLIDE_KINDS.has(entry.slide.kind)) {
          throw new Error(`Pillar made a ${entry.slide.kind} slide, which this version of the app can't add yet. Reload the page to update it, then apply again.`)
        }
        return { slideId, text: entry.slide, position }
      }
      if ("songIds" in entry) {
        const setlist = entry.songIds.map((id: string) => songs.get(String(id)))
        const missing = entry.songIds.find((_: string, index: number) => !setlist[index])
        if (missing !== undefined) throw new Error(`Apply didn't hand back song ${missing}.`)
        return { slideId, setlist: setlist as Song[], position }
      }
      const song = songs.get(entry.songId)
      if (!song) throw new Error(`Apply didn't hand back song ${entry.songId}.`)
      return { slideId, song, position }
    })
  )
}

/**
 * Where a slide goes in the schedule as it is now. A slide whose anchor was
 * deleted since Apply goes at the end, as Apply's own fresh preview would say.
 */
export function insertionIndex(schedule: ReadonlyArray<{ id: string }>, position: PillarPosition) {
  if ("at" in position) return position.at === "start" ? 0 : schedule.length
  const anchor = schedule.findIndex((slide) => slide.id === position.after)
  return anchor === -1 ? schedule.length : anchor + 1
}

/** Rebuilds the intended order from the current schedule, including on an Apply retry. */
export function planPillarOrder<T extends { id: string; index?: number }>(
  schedule: readonly T[],
  placements: readonly { slideId: string; position: PillarPosition }[],
) {
  const placedIds = new Set(placements.map(({ slideId }) => slideId))
  const byId = new Map(schedule.map((slide) => [slide.id, slide]))
  const ordered = schedule.filter((slide) => !placedIds.has(slide.id))
  for (const { slideId, position } of placements) {
    const slide = byId.get(slideId)
    if (!slide) throw new Error("A Pillar slide is missing from the schedule.")
    ordered.splice(insertionIndex(ordered, position), 0, slide)
  }

  // A retry may already show the intended order locally. Send the affected
  // suffix again so slides shifted by the insertion also get their server index.
  const firstAffected = ordered.findIndex((slide, index) =>
    placedIds.has(slide.id) || slide.id !== schedule[index]?.id || slide.index !== index,
  )
  return { ordered, firstAffected }
}

/**
 * Calls `complete` until the server has the new slides. They upload in the
 * background, so the first try can land before they do. If they still haven't
 * arrived after a few tries, the draft stays "songs ready" and the panel
 * finishes it the next time the chat opens.
 */
export async function completeWhenSaved(
  complete: (slideIds: string[]) => Promise<{ status: string; [key: string]: any }>,
  slideIds: string[],
  { attempts = 5, wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) }: { attempts?: number; wait?: (ms: number) => Promise<unknown> } = {}
) {
  let result = await complete(slideIds)
  for (let attempt = 1; attempt < attempts && result.status === "slides_missing"; attempt++) {
    await wait(1000 * attempt)
    result = await complete(slideIds)
  }
  return result
}

/**
 * What to tell the user, and whether to keep the saved retry, once the finish
 * step has run. Only "slides_missing" is worth retrying later: the slides are
 * in the schedule and still uploading. A refusal or a missing draft will never
 * succeed on its own, so the retry is dropped and the reason shown instead.
 */
export function describeFinish(result: { status?: string; message?: string }, online: boolean) {
  if (result.status === "applied") return { text: "Done. It's in the schedule.", keepPending: false, notice: null }
  if (result.status === "slides_missing") {
    return {
      text: online
        ? "The slides are in the schedule and still saving. Open Pillar again in a moment to finish."
        : "The slides are in the schedule. They'll finish saving when you're back online.",
      keepPending: true,
      notice: null,
    }
  }
  return {
    text: null,
    keepPending: false,
    notice: result.message ?? "Pillar couldn't confirm the changes. The slides are in your schedule, so check it before trying again.",
  }
}

/** Rejects if `work` hasn't finished in `ms`, so a missing listener can't leave Apply spinning. */
export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

export type PreviewSong = { title: string; artist?: string | null; lyrics: string }

/**
 * The slides a preview card shows, built by `pages` (the app's own song slide
 * builder, one slide per page). A new song shows every slide it will make; a
 * library song only its first, because only its opening lines arrive before
 * Apply claims it. The placement of a new song draws nothing, since that
 * song's slides are on its own card. `null` means show the text instead.
 */
export async function previewSlidesFor<S>(
  item: any,
  pages: (song: PreviewSong) => S[] | Promise<S[]>
): Promise<{ slides: S[]; firstOnly: boolean } | null> {
  let song: PreviewSong | null = null
  let firstOnly = false
  if (item?.kind === "newSong") {
    song = { title: item.title, artist: item.artist, lyrics: item.lyrics }
  } else if (item?.kind === "addSong" && item.song?.lyrics && !item.song.ref) {
    song = { title: item.song.title, artist: item.song.artist, lyrics: item.song.lyrics }
    firstOnly = !!item.song.partial
  }
  if (!song?.lyrics) return null

  try {
    const built = await pages(song)
    if (!built?.length) return null
    return { slides: firstOnly ? built.slice(0, 1) : built, firstOnly }
  } catch {
    return null
  }
}
