// The Pillar panel's logic that doesn't need Vue or the app's stores, so it
// can be tested on its own: reading the reply stream, deciding when a paste
// becomes an attachment, pairing Apply's songs with their reserved slides,
// working out where each slide goes, and finishing Apply once the slides
// have reached the server.
import type { Slide, Song } from "~/types"
import { slideLayoutTypes } from "~/utils/constants"
import { textBoxesOf } from "~/utils/textBoxes"

/** A paste longer than this becomes an attachment chip instead of message text. */
export const PASTE_ATTACHMENT_THRESHOLD = 500

/**
 * A passage's verses ("book:chapter:verses", as Pillar gives it) from a Bible
 * the device has, through `lookup("book:chapter:verse")`. Null unless every
 * verse is there.
 */
export function versesForRef(ref: string, lookup: (key: string) => string | undefined): { verse: number; text: string }[] | null {
  const match = /^(\d+):(\d+):(\d+)(?:-(\d+))?$/.exec(ref)
  if (!match) return null
  const [, book, chapter, first, last = first] = match
  const verses: { verse: number; text: string }[] = []
  for (let verse = Number(first); verse <= Number(last); verse++) {
    const text = lookup(`${Number(book)}:${Number(chapter)}:${verse}`)
    if (!text) return null
    verses.push({ verse, text })
  }
  return verses
}

/** Pillar's reply as it should be read aloud: link text kept, addresses and formatting left out. */
export function speakableText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+?(?=[.,;:!?]?(\s|$))/g, "the link")
    .replace(/[*_`#>]/g, "")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•]|\d+\.)\s+/, "").trim())
    .filter(Boolean)
    // A line ending in its own punctuation ("…these songs:") needs no added full stop.
    .reduce((spoken, line) => (!spoken ? line : /[.,;:!?]$/.test(spoken) ? `${spoken} ${line}` : `${spoken}. ${line}`), "")
    .replace(/\.\s*\./g, ".")
    .replace(/\s+/g, " ")
    .trim()
}

export type ReplyPart = { text: string; bold?: true; href?: string }
export type ReplyLine = { bullet: boolean; parts: ReplyPart[] }

// A Markdown link to a web address, a bare web address (without the full stop
// or comma after it), or **bold** text.
const REPLY_TOKEN = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/\S+?)(?=[.,;:!?)]*(?:\s|$))|\*\*(.+?)\*\*/g

const TRUSTED_LINK_HOSTS = ["cloudofworship.com", "youtube.com", "youtu.be"]

/**
 * Whether a reply's link may be clickable: only our own site and YouTube (the
 * help's videos). Text planted in a shared song or a slide name could steer
 * the model into offering any other link, so those stay plain text, with the
 * full address shown.
 */
export function isTrustedLink(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === "https:" && TRUSTED_LINK_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

const replyParts = (line: string): ReplyPart[] => {
  const parts: ReplyPart[] = []
  let last = 0
  for (const match of line.matchAll(REPLY_TOKEN)) {
    if (match.index > last) parts.push({ text: line.slice(last, match.index) })
    const [, linkText, linkHref, bareUrl, bold] = match
    if (linkText) parts.push(isTrustedLink(linkHref!) ? { text: linkText, href: linkHref } : { text: `${linkText} (${linkHref})` })
    else if (bareUrl) parts.push(isTrustedLink(bareUrl) ? { text: bareUrl, href: bareUrl } : { text: bareUrl })
    else parts.push({ text: bold!, bold: true })
    last = match.index + match[0].length
  }
  if (last < line.length) parts.push({ text: line.slice(last) })
  return parts
}

/**
 * A reply as lines of text, bold and links, for the panel to show without
 * ever treating the reply as HTML. Bullet lines are marked; heading marks
 * are dropped. Only addresses on our own site and YouTube become links.
 */
export function replyLines(text: string): ReplyLine[] {
  return text.split("\n").map((raw) => {
    const line = raw.replace(/^#{1,6}\s+/, "")
    const bullet = /^\s*[-*•]\s+/.test(line)
    return { bullet, parts: replyParts(bullet ? line.replace(/^\s*[-*•]\s+/, "") : line) }
  })
}

/** The first recording type this browser can make that the server takes, or null. */
export function recordingType(isTypeSupported: (type: string) => boolean): string | null {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(isTypeSupported) ?? null
}

/** Spoken words added after what's already typed in the composer. */
export function joinDictation(typed: string, spoken: string): string {
  const words = spoken.trim()
  if (!words) return typed
  const before = typed.trimEnd()
  return before ? `${before} ${words}` : words
}

/** Pages of notes per message; the API refuses more. */
export const MAX_PHOTOS = 10

export type PillarPhoto = { mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string }

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"]

/** A photo's data URL as the type and bare base64 the API takes, or null if the model can't read it. */
export function photoFromDataUrl(dataUrl: string): PillarPhoto | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl)
  if (!match || !PHOTO_TYPES.includes(match[1]!)) return null
  return { mediaType: match[1] as PillarPhoto["mediaType"], data: match[2]! }
}

export type PillarPosition = { after: string } | { at: "start" | "end" }

/** A passage's opening verses, shown in the preview before the app fills in the church's own version. */
export type PillarPassage = { label: string; version: string; verses: { verse: number; text: string }[]; more: number }

/** What the app needs to build a slide that isn't a song. Scripture is a reference ("book:chapter:verses"), never verse text. */
export type PillarSlideSpec =
  | { kind: "text"; heading?: string; body?: string; template?: string; templateName?: string }
  | { kind: "scripture"; ref: string; label: string; version?: string; template?: string; templateName?: string; passage?: PillarPassage }
  | { kind: "hymn"; number: string; title: string }
  | { kind: "video"; provider: "youtube" | "vimeo"; url: string }
  | { kind: "time"; label?: string }
  | { kind: "library"; slideId: string; name: string; type: string }
  | { kind: "countdown"; minutes: number; label: string }
  | { kind: "interlude"; heading: string; subtitle?: string }

type PlacedLabel = PillarPosition & { label: string }

export type PillarPreviewItem =
  | { opId: string; kind: "newSong"; title: string; artist?: string | null; visibility: "global" | "private"; lyrics: string }
  | { opId: string; kind: "addSong"; song: PillarPreviewSong; position: PlacedLabel }
  | { opId: string; kind: "setlist"; songs: PillarPreviewSong[]; position: PlacedLabel }
  | { opId: string; kind: "slide"; slideId: string; slide: PillarSlideSpec; position: PlacedLabel }
  | { opId: string; kind: "replaceSong"; slideId: string; slideName: string; from: { id: string; title: string }; song: PillarPreviewSong }
  | { opId: string; kind: "editSlide"; slideId: string; slideName: string; slide: PillarSlideEdit }
  | { opId: string; kind: "restyleSlide"; slideId: string; slideName: string; template: string; templateName: string }
  | { opId: string; kind: "moveSlide"; slideId: string; slideName: string; position: PlacedLabel }

/** New words for a text slide (replacing all of them) or an interlude (what is left out stays). */
export type PillarSlideEdit =
  | { kind: "text"; heading?: string; body?: string }
  | { kind: "interlude"; heading?: string; subtitle?: string }

export type PillarPreviewSong = { title: string; artist?: string | null; lyrics?: string; partial?: boolean; isNew?: boolean }

/** The title and subtitle of a preview item's card. */
export function describePreviewItem(item: PillarPreviewItem): { name: string; desc: string } {
  if (item.kind === "newSong") return { name: item.title, desc: `Create song · ${item.artist || "Unknown artist"}` }
  if (item.kind === "replaceSong") return { name: `${item.from.title} → ${item.song.title}`, desc: `Swap song · on “${item.slideName}”` }
  if (item.kind === "editSlide") return { name: item.slideName, desc: "Change the words" }
  if (item.kind === "restyleSlide") return { name: item.slideName, desc: `New look · “${item.templateName}”` }
  if (item.kind === "moveSlide") return { name: item.slideName, desc: `Move · ${item.position.label}` }
  if (item.kind === "slide") {
    const base = item.slide.kind === "hymn" ? `Add hymn ${item.slide.number}` : SLIDE_ACTIONS[item.slide.kind]
    const templateName = "templateName" in item.slide ? item.slide.templateName : undefined
    const action = templateName ? `${base} in “${templateName}”` : base
    return { name: slideTitle(item.slide), desc: `${action} · ${item.position.label}` }
  }
  const name = item.kind === "setlist" ? `Setlist of ${item.songs.length} songs` : item.song.title
  return { name, desc: `Add to schedule · ${item.position.label}` }
}

const SLIDE_ACTIONS: Record<PillarSlideSpec["kind"], string> = {
  text: "Add text slide",
  scripture: "Add scripture",
  hymn: "Add hymn",
  video: "Add video",
  time: "Add live time",
  library: "Add from your library",
  countdown: "Add countdown",
  interlude: "Add interlude",
}

const firstWords = (text: string, count = 6) => {
  const words = text.trim().split(/\s+/)
  return words.length > count ? `${words.slice(0, count).join(" ")}…` : words.join(" ")
}

/**
 * Puts the slides Pillar added into the schedule. Every slide is built first,
 * so if one can't be (a Bible version that isn't downloaded) none goes in, and
 * Try again adds the whole change. Each goes in under the id Pillar reserved;
 * one already there (from an earlier try) is skipped.
 */
export async function placePillarSlides<T extends { slideId: string }, S extends { id: string }>(
  items: T[],
  { has, build, insert }: { has: (slideId: string) => boolean; build: (item: T) => Promise<S>; insert: (slide: S, item: T) => void }
): Promise<void> {
  const built: { slide: S; item: T }[] = []
  for (const item of items) {
    if (has(item.slideId)) continue
    const slide = await build(item)
    slide.id = item.slideId
    built.push({ slide, item })
  }
  for (const { slide, item } of built) insert(slide, item)
}

/** A slide's name in the preview: its heading, reference, or the start of its text. */
export function slideTitle(slide: PillarSlideSpec): string {
  if (slide.kind === "scripture") return slide.version ? `${slide.label} (${slide.version})` : slide.label
  if (slide.kind === "hymn") return slide.title
  if (slide.kind === "video") return slide.provider === "vimeo" ? "Vimeo video" : "YouTube video"
  if (slide.kind === "time") return slide.label || "Live time"
  if (slide.kind === "library") return slide.name
  if (slide.kind === "countdown") return `${slide.minutes}-minute countdown`
  if (slide.kind === "interlude") return slide.heading
  return slide.heading || firstWords(slide.body ?? "")
}

/** Text made safe to put inside a slide's HTML. */
/**
 * An Apply failure the person can act on, such as a passage that isn't in the
 * Bible version on this device. The panel shows its message instead of the
 * generic one, and `reason` goes to PILLAR_APPLY_FAILED.
 */
export class PillarApplyError extends Error {
  constructor(message: string, readonly reason: string) {
    super(message)
    this.name = "PillarApplyError"
  }
}

export const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

/** A text slide's heading and body as the slide editor's HTML, like a schedule template's text slide. */
export function textSlideHtml(slide: Extract<PillarSlideSpec, { kind: "text" }>): string {
  const heading = slide.heading ? `<h1>${escapeHtml(slide.heading)}</h1>` : ""
  const body = slide.body ? `<p>${escapeHtml(slide.body).replace(/\n/g, "<br>")}</p>` : ""
  return heading + body
}

/** Builds replacement text in the slots the existing layout actually draws. */
export function pillarTextEditContents(
  slide: Slide,
  edit: Extract<PillarSlideEdit, { kind: "text" }>
): string[] {
  const twoSlots =
    slide.layout === slideLayoutTypes.heading_sub ||
    slide.layout === slideLayoutTypes.two_column
  const contents = twoSlots
    ? [textSlideHtml({ ...edit, body: undefined }), textSlideHtml({ ...edit, heading: undefined })]
    : ["", textSlideHtml(edit)]
  const boxes = textBoxesOf(slide)
  if (
    (!twoSlots && slide.layout !== slideLayoutTypes.full_text) ||
    boxes?.some((box) => box.source === "custom") ||
    (boxes && contents.some((html, slot) => html && !boxes.some((box) => box.source === slot)))
  ) {
    throw new PillarApplyError(
      `Pillar can't safely replace the words on “${slide.name}” with its current layout. Edit this slide directly.`,
      "unsupported_text_layout"
    )
  }
  return contents
}

/** A countdown's length as the HH:MM:SS time countdown slides use. */
export function countdownTime(minutes: number): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`
}

export type PillarPreview = { draftId: string; version: number; items: PillarPreviewItem[] }

export type PillarEvent =
  | { type: "progress"; text: string }
  | { type: "ask"; askId: string; questions: PillarQuestion[] }
  | ({ type: "preview" } & PillarPreview)
  | { type: "messageDelta"; text: string }
  | { type: "message"; text: string; code?: string }
  | { type: "help"; answered: boolean }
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

/** A paste with this many lines or more looks like lyrics, however short. */
export const PASTE_ATTACHMENT_LINES = 4

/**
 * Whether pasted text should become an attachment chip. Pillar can only make
 * a new song from an attachment, so a short song (a chorus, a few lines) has
 * to become one as well as a long paste.
 */
export const splitPaste = (pasted: string) => ({
  attach:
    [...pasted].length > PASTE_ATTACHMENT_THRESHOLD ||
    pasted.split("\n").filter((line) => line.trim()).length >= PASTE_ATTACHMENT_LINES,
})

/**
 * Whether a slide Pillar applied should also be saved to the library. Only
 * songs, as when a song is added by hand (that saves the song). Setlists and
 * the other slides Pillar makes belong to the schedule alone.
 */
export const savesToLibrary = (slide: { type?: string }) => slide.type === "song"

/**
 * A slide Pillar added in one of the church's templates: built as usual, then
 * given the template's look. A template that's gone (renamed in the app since
 * Pillar offered it) or can't style the slide leaves it plain, so it still goes in.
 */
export function withTemplateLook<S, T extends { _id: string }>(slide: S, templateId: string | undefined, templates: T[], applyLook: (slide: S, template: T) => S | null): S {
  const template = templateId ? templates.find((candidate) => candidate._id === templateId) : undefined
  return (template && applyLook(slide, template)) || slide
}

/**
 * A copy of a Library slide for the schedule. It must not keep the saved
 * slide's `saved` flag: uploaded with it, the copy became a second Library entry.
 */
export function libraryCopy<S extends { saved?: boolean }>(saved: S | undefined, duplicate: (slide?: S) => S | null): S | null {
  const copy = duplicate(saved)
  return copy ? { ...copy, saved: false } : null
}

type ApplyResult = {
  songs: Song[]
  slides: (
    | { slideId: string; songId: string; position: PillarPosition }
    | { slideId: string; songIds: string[]; position: PillarPosition }
    | { slideId: string; slide: PillarSlideSpec; position: PillarPosition }
    | { slideId: string; songId: string; replace: true }
    | { slideId: string; edit: PillarSlideEdit }
    | { slideId: string; restyle: { template: string; templateName: string } }
    | { slideId: string; move: PillarPosition }
  )[]
}

/** A reserved slide with what it shows: one song, a setlist's songs in order, or a slide that isn't a song. */
export type SlideToAdd = { slideId: string; position: PillarPosition } & ({ song: Song } | { songs: Song[] } | { slide: PillarSlideSpec })

/** A song slide already in the schedule, and the song it should show instead. */
export type SlideToSwap = { slideId: string; song: Song }

const fullSongs = (result: ApplyResult) => {
  const songs = new Map(result.songs.map((song) => [String(song._id ?? song.id), song]))
  return (songId: string) => {
    const song = songs.get(songId)
    if (!song) throw new Error(`Apply didn't hand back song ${songId}.`)
    return song
  }
}

/** A text or interlude slide already in the schedule, and the words it should show. */
export type SlideToEdit = { slideId: string; edit: PillarSlideEdit }

/** The slides Apply asks to change the words on. */
export function slidesToEdit(result: ApplyResult): SlideToEdit[] {
  return result.slides.flatMap((slide) => ("edit" in slide ? [{ slideId: slide.slideId, edit: slide.edit }] : []))
}

/** A slide already in the schedule, and the template whose look it should take. Its words stay. */
export type SlideToRestyle = { slideId: string; template: string; templateName: string }

/** The slides Apply asks to give a template's look. */
export function slidesToRestyle(result: ApplyResult): SlideToRestyle[] {
  return result.slides.flatMap((slide) => ("restyle" in slide ? [{ slideId: slide.slideId, ...slide.restyle }] : []))
}

/** A slide already in the schedule, and where it should go. */
export type SlideToMove = { slideId: string; position: PillarPosition }

/** The slides Apply asks to move, in the order Pillar moved them. */
export function slidesToMove(result: ApplyResult): SlideToMove[] {
  return result.slides.flatMap((slide) => ("move" in slide ? [{ slideId: slide.slideId, position: slide.move }] : []))
}

/**
 * The schedule's order with one slide moved, and the rest of its pair with it,
 * members kept in their order. An anchor that's gone sends it to the end, as
 * with new slides.
 */
export function movedOrder(order: string[], slideId: string, position: PillarPosition, pairMembers: string[]): string[] {
  const moving = pairMembers.length ? order.filter((id) => pairMembers.includes(id)) : [slideId]
  const rest = order.filter((id) => !moving.includes(id))
  if ("at" in position) return position.at === "start" ? [...moving, ...rest] : [...rest, ...moving]
  const at = rest.indexOf(position.after)
  return at === -1 ? [...rest, ...moving] : [...rest.slice(0, at + 1), ...moving, ...rest.slice(at + 1)]
}

/** The song slides Apply asks to swap, each with its full new song. */
export function slidesToSwap(result: ApplyResult): SlideToSwap[] {
  const full = fullSongs(result)
  return result.slides.flatMap((slide) => ("replace" in slide ? [{ slideId: slide.slideId, song: full(slide.songId) }] : []))
}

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
  const full = fullSongs(result)
  return chainSharedPositions(
    result.slides.flatMap((slide): SlideToAdd[] => {
      if ("replace" in slide || "edit" in slide || "restyle" in slide || "move" in slide) return []
      if ("slide" in slide) return [{ slideId: slide.slideId, slide: slide.slide, position: slide.position }]
      if ("songIds" in slide) return [{ slideId: slide.slideId, songs: slide.songIds.map(full), position: slide.position }]
      return [{ slideId: slide.slideId, song: full(slide.songId), position: slide.position }]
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
  if (result.status === "applied") return { text: null, keepPending: false, notice: null }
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

/** Rejects if `work` hasn't finished in `ms`, so a missing listener can't leave adding the slides spinning. */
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
