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
  | { opId: string; kind: "addSong"; song: PillarPreviewSong; position: PillarPosition & { label: string } }
  | { opId: string; kind: "setlist"; songs: PillarPreviewSong[]; position: PillarPosition & { label: string } }

export type PillarPreviewSong = { title: string; artist?: string | null; lyrics?: string; partial?: boolean; isNew?: boolean }

/** The title and subtitle of a preview item's card. */
export function describePreviewItem(item: PillarPreviewItem): { name: string; desc: string } {
  if (item.kind === "newSong") return { name: item.title, desc: `Create song · ${item.artist || "Unknown artist"}` }
  const name = item.kind === "setlist" ? `Setlist of ${item.songs.length} songs` : item.song.title
  return { name, desc: `Add to schedule · ${item.position.label}` }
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

type ChatEntry = { type: string; role?: string; text?: string; streaming?: boolean }

const isStreamed = (entry: ChatEntry) => entry.type === "message" && entry.role === "pillar" && entry.streaming === true

/**
 * Adds a piece of Pillar's reply as it's written: onto the bubble being
 * written, or as a new bubble when something else (an activity step) came in
 * between. A piece from a later model call starts with a blank line, which a
 * new bubble doesn't need.
 */
export function streamReplyText(entries: ChatEntry[], text: string) {
  const latest = entries.at(-1)
  if (latest && isStreamed(latest)) latest.text += text
  else entries.push({ type: "message", role: "pillar", text: text.replace(/^\n+/, ""), streaming: true })
}

/**
 * The whole reply has arrived. If this turn's streamed bubbles already say it,
 * they stay where they are; otherwise (a refusal, or a reply cut short) they
 * give way to the whole reply. Only bubbles after the user's last message are
 * this turn's.
 */
export function finishReply(entries: ChatEntry[], text: string) {
  const turnStart = entries.findLastIndex((entry) => entry.type === "message" && entry.role === "user") + 1
  const streamed = entries.slice(turnStart).filter(isStreamed)
  if (streamed.length && streamed.map((entry) => entry.text!.trim()).join("\n\n") === text.trim()) {
    for (const entry of streamed) delete entry.streaming
    return
  }
  for (const entry of streamed) entries.splice(entries.indexOf(entry), 1)
  entries.push({ type: "message", role: "pillar", text })
}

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

/** Gives coalesced SSE events a chance to render individually in the transcript. */
export async function readPillarStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: PillarEvent) => void,
  signal: AbortSignal
) {
  const pending: PillarEvent[] = []
  const feed = createEventStreamReader((event) => pending.push(event))
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let lastEventAt = -Infinity
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      feed(decoder.decode(value, { stream: !done }))
      for (const event of pending) {
        if (signal.aborted) return
        const wait = 45 - (performance.now() - lastEventAt)
        if (wait > 0 && event.type !== "done") {
          await new Promise((resolve) => setTimeout(resolve, wait))
        }
        if (signal.aborted) return
        onEvent(event)
        lastEventAt = performance.now()
      }
      pending.length = 0
      if (done) break
    }
  } finally {
    if (signal.aborted) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** Whether pasted text should become an attachment chip. */
export const splitPaste = (pasted: string) => ({ attach: [...pasted].length > PASTE_ATTACHMENT_THRESHOLD })

type ApplyResult = {
  songs: Song[]
  slides: ({ slideId: string; songId: string; position: PillarPosition } | { slideId: string; songIds: string[]; position: PillarPosition })[]
}

/** A reserved slide with what it shows: one song, or a setlist's songs in order. */
export type SlideToAdd = { slideId: string; position: PillarPosition } & ({ song: Song } | { songs: Song[] })

/**
 * Slides are inserted one at a time, so two slides given the same place (both
 * "after Welcome", both "at the start") would end up in reverse. Each later one
 * is chained after the one before it instead, which keeps the order the
 * preview showed.
 */
export function chainSharedPositions<T extends { slideId: string; position: PillarPosition }>(slides: T[]): T[] {
  const lastAt = new Map<string, string>()
  return slides.map((slide) => {
    const key = "after" in slide.position ? `after:${slide.position.after}` : slide.position.at
    const previous = lastAt.get(key)
    lastAt.set(key, slide.slideId)
    return previous ? { ...slide, position: { after: previous } } : slide
  })
}

/** Each reserved slide with the full songs it shows, in the order Apply gave them. */
export function slidesToAdd(result: ApplyResult): SlideToAdd[] {
  const songs = new Map(result.songs.map((song) => [String(song._id ?? song.id), song]))
  const full = (songId: string) => {
    const song = songs.get(songId)
    if (!song) throw new Error(`Apply didn't hand back song ${songId}.`)
    return song
  }
  return chainSharedPositions(
    result.slides.map((slide): SlideToAdd =>
      "songIds" in slide
        ? { slideId: slide.slideId, songs: slide.songIds.map(full), position: slide.position }
        : { slideId: slide.slideId, song: full(slide.songId), position: slide.position }
    )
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
