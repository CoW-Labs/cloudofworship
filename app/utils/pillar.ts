// The Pillar panel's logic that doesn't need Vue or the app's stores, so it
// can be tested on its own: reading the reply stream, deciding when a paste
// becomes an attachment, pairing Apply's songs with their reserved slides,
// working out where each slide goes, and finishing Apply once the slides
// have reached the server.
import type { Slide, SlideStyle, Song, TextBox, TransitionType } from "~/types"
import { appFonts, backgroundTypes, slideLayoutTypes, slideTypes } from "~/utils/constants"
import { boxId, clampBox, roundBox, supportsTextBoxes, textBoxesOf, textToHtml } from "~/utils/textBoxes"
import { escapeHtml } from "~/utils/slideContentHtml"

export { escapeHtml } from "~/utils/slideContentHtml"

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

/** Whether any dictated words were changed before sending. Words added around them don't count. */
export function dictationCorrected(spoken: string[], sent: string): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()
  const message = plain(sent)
  return spoken.some((words) => !message.includes(plain(words)))
}

/** Pages of notes per message; the API refuses more. */
export const MAX_PHOTOS = 10

export type PillarPhoto = { mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string }
/** A PDF of notes, sent as it is: base64 without a data: prefix. */
export type PillarDocument = { mediaType: "application/pdf"; data: string }
export const MAX_DOCUMENTS = 3
/** Photos and PDFs together, as base64: the most one message can carry (the API takes 10 MB in all). */
export const MAX_FILE_CHARS = 9_800_000
/** Object URLs for showing a photo in this window: a small thumbnail and the full page. */
export type PillarPhotoPreview = { thumb: string; full: string }

/** Frees a preview's object URLs. The thumbnail can be the full image when no thumbnail was made. */
export function revokePhotoPreview({ thumb, full }: PillarPhotoPreview) {
  URL.revokeObjectURL(full)
  if (thumb !== full) URL.revokeObjectURL(thumb)
}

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
  | { kind: "countdown"; minutes: number; seconds?: number; label: string }
  | { kind: "interlude"; heading: string; subtitle?: string; variant?: string; theme?: string }

type PlacedLabel = PillarPosition & { label: string }

export type PillarPreviewItem =
  | { opId: string; kind: "newSong"; title: string; artist?: string | null; visibility: "global" | "private"; lyrics: string }
  | { opId: string; kind: "addSong"; song: PillarPreviewSong; position: PlacedLabel }
  | { opId: string; kind: "setlist"; songs: PillarPreviewSong[]; position: PlacedLabel }
  | { opId: string; kind: "slide"; slideId: string; slide: PillarSlideSpec; position: PlacedLabel }
  | { opId: string; kind: "replaceSong"; slideId: string; slideName: string; from: { id: string; title: string }; song: PillarPreviewSong }
  | { opId: string; kind: "showAlert"; text: string; position: "top" | "bottom"; color: string; live: boolean }
  | { opId: string; kind: "stageCountdown"; minutes?: number; seconds?: number; text?: string; clear?: true }
  | { opId: string; kind: "newSchedule"; name: string }
  | { opId: string; kind: "editSetlist"; slideId: string; slideName: string; songs: (PillarPreviewSong & { id?: string; kept?: boolean })[]; removed: { id: string; title: string }[] }
  | { opId: string; kind: "editSlide"; slideId: string; slideName: string; slide: PillarSlideEdit }
  | { opId: string; kind: "restyleSlide"; slideId: string; slideName: string; template: string; templateName: string }
  | { opId: string; kind: "moveSlide"; slideId: string; slideName: string; position: PlacedLabel }

/** New words or content for a slide already in the schedule, by its kind. What is left out stays. */
export type PillarContentEdit =
  | { kind: "text"; heading?: string; body?: string }
  | { kind: "interlude"; heading?: string; subtitle?: string; variant?: string; theme?: string }
  | { kind: "scripture"; ref?: string; label?: string; version?: string }
  | { kind: "countdown"; minutes?: number; seconds?: number; label?: string }
  | { kind: "time"; label: string }
  | { kind: "hymn"; number: string; title: string }

/** How a slide's text looks. Each is optional; what is left out stays. */
export type PillarStyleEdit = {
  alignment?: "left" | "center" | "right"
  font?: string
  sizePercent?: number
  textColor?: string
  bold?: boolean
  outlined?: boolean
  linesBackground?: boolean
  uppercase?: boolean
  lineSpacing?: "single" | "normal" | "double"
  brightness?: number
  blur?: number
  transition?: TransitionType
}

export type PillarBackgroundEdit = { kind: "solid"; color: string } | { kind: "gradient"; colors: string[]; angle?: number }

/** One free-layout box: an existing box by id, one of the slide's text slots, or its own words. */
export type PillarBoxEdit = {
  box?: string
  slot?: number
  text?: string
  x?: number
  y?: number
  w?: number
  h?: number
  sizePercent?: number
  alignment?: "left" | "center" | "right"
  color?: string
  bold?: boolean
  italic?: boolean
  uppercase?: boolean
  outlined?: boolean
  linesBackground?: boolean
  font?: string
}

/**
 * A change to a slide already in the schedule: its content, a template's look
 * (applied first), its style, background and free-layout boxes. `type` is the
 * slide's own type when Pillar drafted it.
 */
export type PillarSlideChange = {
  type: string
  content?: PillarContentEdit
  template?: string
  templateName?: string
  style?: PillarStyleEdit
  background?: PillarBackgroundEdit
  boxes?: PillarBoxEdit[]
  addBoxes?: PillarBoxEdit[]
  autoLayout?: true
}

/** Edits drafted before every kind of slide could be changed carried only new words. */
type LegacySlideEdit = { kind: "text"; heading?: string; body?: string } | { kind: "interlude"; heading?: string; subtitle?: string }

export type PillarSlideEdit = PillarSlideChange | LegacySlideEdit

/** Any edit, old or new, as a change. */
export function normalizePillarEdit(edit: PillarSlideEdit): PillarSlideChange {
  return "kind" in edit ? { type: edit.kind, content: edit } : edit
}

/** What an edit changes, in a few words, for its card. */
export function describeEditParts(edit: PillarSlideEdit): string {
  const change = normalizePillarEdit(edit)
  const parts: string[] = []
  if (change.content) parts.push(change.content.kind === "scripture" ? "passage" : change.content.kind === "hymn" ? "hymn" : "words")
  if (change.template) parts.push(`“${change.templateName ?? "template"}” look`)
  if (change.style) parts.push("text style")
  if (change.background) parts.push("background")
  if (change.boxes || change.addBoxes || change.autoLayout) parts.push("layout")
  const joined = parts.length < 2 ? (parts[0] ?? "slide") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
  return `Change the ${joined}`
}

const HEX = /^#[0-9a-fA-F]{6}$/

/** A style change as the slide's own style fields. */
export function pillarStylePatch(style: PillarStyleEdit): Partial<SlideStyle> {
  const patch: Partial<SlideStyle> = {}
  if (style.alignment) patch.alignment = style.alignment
  if (style.font && appFonts.includes(style.font)) patch.font = style.font
  if (style.sizePercent !== undefined) patch.fontSizePercent = Math.max(40, Math.min(250, Math.round(style.sizePercent)))
  if (style.textColor && HEX.test(style.textColor)) patch.textColor = style.textColor
  if (style.bold !== undefined) patch.textBold = style.bold
  if (style.outlined !== undefined) patch.textOutlined = style.outlined
  if (style.linesBackground !== undefined) patch.textLinesBackground = style.linesBackground
  if (style.uppercase !== undefined) patch.lettercase = style.uppercase ? "uppercase" : ""
  if (style.lineSpacing) patch.lineSpacing = style.lineSpacing
  if (style.brightness !== undefined) patch.brightness = Math.max(0, Math.min(100, style.brightness))
  if (style.blur !== undefined) patch.blur = Math.max(0, Math.min(20, style.blur))
  if (style.transition) patch.transition = style.transition
  return patch
}

/**
 * A background change as the slide's background fields. A template's own
 * background motion goes with the background it belonged to.
 */
export function pillarBackground(slide: Slide, background: PillarBackgroundEdit): Slide {
  const colors = background.kind === "solid" ? [background.color] : background.colors
  if (!colors.length || !colors.every((color) => HEX.test(color))) {
    throw new PillarApplyError("Pillar gave a background colour the app can't use.", "invalid_background")
  }
  const { backgroundMotion: _motion, backgroundMotionBase: _base, designedBackground: _designed, transparentBackground: _clear, ...style } = slide.slideStyle ?? {}
  return {
    ...slide,
    backgroundType: background.kind === "solid" ? backgroundTypes.solid : backgroundTypes.gradient,
    background: background.kind === "solid" ? background.color : `linear-gradient(${background.angle ?? 135}deg, ${colors.join(", ")})`,
    backgroundVideoKey: null,
    backgroundImageKey: null,
    slideStyle: style,
  }
}

/**
 * Where an automatic layout puts each text slot, for a slide that has no boxes
 * yet: only slots with words. Close to what the layout draws, so adding a box
 * to an automatic slide keeps its words roughly where they were.
 */
export function layoutBoxes(slide: Slide): TextBox[] {
  const has = (slot: number) => !!slide.contents?.[slot]?.replace(/<[^>]*>/g, "").trim()
  const frames: Record<string, [number, number, number, number, number][]> = {
    [slideLayoutTypes.full_text]: [[1, 0.08, 0.1, 0.84, 0.8]],
    [slideLayoutTypes.heading_sub]: [[0, 0.08, 0.12, 0.84, 0.24], [1, 0.08, 0.4, 0.84, 0.48]],
    [slideLayoutTypes.two_column]: [[0, 0.05, 0.1, 0.43, 0.8], [1, 0.52, 0.1, 0.43, 0.8]],
    [slideLayoutTypes.bible]: [[0, 0.08, 0.1, 0.84, 0.62], [1, 0.08, 0.76, 0.84, 0.12]],
    [slideLayoutTypes.countdown]: [[1, 0.1, 0.14, 0.8, 0.16], [2, 0.1, 0.34, 0.8, 0.4]],
    [slideLayoutTypes.time]: [[1, 0.1, 0.14, 0.8, 0.16], [2, 0.1, 0.34, 0.8, 0.4]],
  }
  return (frames[slide.layout] ?? [])
    .filter(([slot]) => has(slot) || slide.layout === slideLayoutTypes.countdown || slide.layout === slideLayoutTypes.time)
    .map(([slot, x, y, w, h], index) => ({ id: `slot-${slot}`, x, y, w, h, z: index + 1, source: slot }))
}

const MAX_PILLAR_BOXES = 12

const boxLook = (edit: PillarBoxEdit): Partial<TextBox> => {
  const look: Partial<TextBox> = {}
  if (edit.sizePercent !== undefined) look.fontSizePercent = Math.max(40, Math.min(250, Math.round(edit.sizePercent)))
  if (edit.alignment) look.alignment = edit.alignment
  if (edit.color && HEX.test(edit.color)) look.color = edit.color
  for (const key of ["bold", "italic", "uppercase", "outlined", "linesBackground"] as const) {
    if (edit[key] !== undefined) look[key] = edit[key]
  }
  if (edit.font && appFonts.includes(edit.font)) look.font = edit.font
  return look
}

const placeOf = (edit: PillarBoxEdit, from?: TextBox) => ({
  x: edit.x ?? from?.x ?? 0.1,
  y: edit.y ?? from?.y ?? 0.1,
  w: edit.w ?? from?.w ?? 0.8,
  h: edit.h ?? from?.h ?? 0.2,
})

/**
 * Builds the slide's free layout from Pillar's boxes. `replace` sets the whole
 * layout in the order given; `add` puts the new boxes on top of what is there
 * (the automatic layout's slots, if the slide has no boxes yet).
 */
export function pillarTextBoxes(slide: Slide, edits: PillarBoxEdit[], mode: "replace" | "add", newId: (index: number) => string = boxId): TextBox[] {
  if (!supportsTextBoxes(slide)) {
    throw new PillarApplyError(`“${slide.name}” has no free layout, so Pillar can't change its text boxes.`, "unsupported_text_layout")
  }
  const current = slide.slideStyle?.textBoxes?.length ? slide.slideStyle.textBoxes : layoutBoxes(slide)
  // A clock's live readout is generated on the display and has no stored HTML.
  const clockLayout = slide.layout === slideLayoutTypes.time || slide.layout === slideLayoutTypes.countdown
  const slots = Math.max(slide.contents?.length ?? 0, clockLayout ? 3 : 0)
  const build = (edit: PillarBoxEdit, index: number, z: number): TextBox => {
    let box: TextBox
    if (edit.box !== undefined) {
      const from = current.find((candidate) => candidate.id === edit.box)
      if (!from) throw new PillarApplyError(`“${slide.name}” has no text box ${edit.box}. Ask Pillar to read the slide again.`, "box_missing")
      box = { ...from, id: mode === "add" ? newId(index) : from.id, ...placeOf(edit, from) }
    } else if (edit.slot !== undefined) {
      if (!Number.isInteger(edit.slot) || edit.slot < 0 || edit.slot >= slots) {
        throw new PillarApplyError(`“${slide.name}” has no text slot ${edit.slot}.`, "box_missing")
      }
      box = { id: newId(index), source: edit.slot, ...placeOf(edit) }
    } else {
      box = { id: newId(index), source: "custom", html: textToHtml(edit.text ?? ""), ...placeOf(edit) }
    }
    return roundBox(clampBox({ ...box, ...boxLook(edit), z }))
  }
  const top = mode === "add" ? current.reduce((highest, box) => Math.max(highest, box.z ?? 0), 0) : 0
  const boxes =
    mode === "replace"
      ? edits.map((edit, index) => build(edit, index, index + 1))
      : [...current, ...edits.map((edit, index) => build(edit, index, top + index + 1))]
  if (boxes.length > MAX_PILLAR_BOXES) throw new PillarApplyError(`A slide can hold up to ${MAX_PILLAR_BOXES} text boxes.`, "too_many_boxes")
  return boxes
}

/**
 * The parts of a slide a Pillar edit can change, for checking the saved copy
 * shows the edit. Key order is fixed, so equal slides give equal strings.
 */
export function pillarEditFingerprint(slide?: Partial<Slide> | null): string {
  if (!slide) return ""
  const data = (slide.data ?? {}) as Record<string, unknown>
  return JSON.stringify([
    slide.type,
    slide.name,
    slide.title ?? null,
    slide.songId ?? null,
    slide.contents ?? [],
    slide.background ?? null,
    slide.backgroundType ?? null,
    slide.type === slideTypes.interlude ? [data.heading, data.subtitle, data.variant, data.themeId ?? null] : null,
    slide.type === slideTypes.countdown ? [data.time, data.content] : null,
    sortedJson(slide.slideStyle ?? {}),
  ])
}

const sortedJson = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sortedJson)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value as Record<string, unknown>)
            .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
            .sort()
            .map((key) => [key, sortedJson((value as Record<string, unknown>)[key])])
        )
      : value

export type PillarPreviewSong = { title: string; artist?: string | null; lyrics?: string; partial?: boolean; isNew?: boolean }

/** The title and subtitle of a preview item's card. */
export function describePreviewItem(item: PillarPreviewItem): { name: string; desc: string } {
  if (item.kind === "newSong") return { name: item.title, desc: `Create song · ${item.artist || "Unknown artist"}` }
  if (item.kind === "replaceSong") return { name: `${item.from.title} → ${item.song.title}`, desc: `Swap song · on “${item.slideName}”` }
  if (item.kind === "showAlert") return { name: item.text, desc: item.live ? `Alert on screen · ${item.position}` : "Alert saved, ready to send" }
  if (item.kind === "stageCountdown") return item.clear ? { name: "Stage countdown", desc: "Take it off the stage display" } : { name: `${lengthName(item)} countdown`, desc: "Stage display only" }
  if (item.kind === "newSchedule") return { name: item.name, desc: "New schedule · opens in place of this one" }
  if (item.kind === "editSetlist") {
    const added = item.songs.filter((song) => !song.kept).length
    const parts = [added && `${added} added`, item.removed.length && `${item.removed.length} taken out`].filter(Boolean)
    return { name: item.slideName, desc: `Change setlist · ${parts.length ? parts.join(", ") : "new order"}` }
  }
  if (item.kind === "editSlide") return { name: item.slideName, desc: describeEditParts(item.slide) }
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
  if (slide.kind === "countdown") return `${lengthName(slide)} countdown`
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
export function countdownTime(minutes: number, seconds = 0): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:${pad(seconds)}`
}

/** A countdown's length in words, to go before "countdown": "5-minute", "1 min 30 s", "45 s". */
export const lengthName = ({ minutes = 0, seconds = 0 }: { minutes?: number; seconds?: number }) =>
  seconds ? [minutes && `${minutes} min`, `${seconds} s`].filter(Boolean).join(" ") : `${minutes}-minute`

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

/** What the app does itself rather than saving as a slide. Each `id` was reserved when it was drafted. */
export type PillarAction =
  | { id: string; kind: "alert"; text: string; position: "top" | "bottom"; color: string; speed: number; live: boolean }
  | { id: string; kind: "stageCountdown"; minutes?: number; seconds?: number; text?: string; clear?: true }
  | { id: string; kind: "newSchedule"; name: string }

type ApplyResult = {
  actions?: PillarAction[]
  songs: Song[]
  slides: (
    | { slideId: string; songId: string; position: PillarPosition }
    | { slideId: string; songIds: string[]; position: PillarPosition }
    | { slideId: string; slide: PillarSlideSpec; position: PillarPosition }
    | { slideId: string; songId: string; replace: true }
    | { slideId: string; setlist: { songIds: string[] } }
    | { slideId: string; edit: PillarSlideEdit }
    | { slideId: string; restyle: { template: string; templateName: string } }
    | { slideId: string; move: PillarPosition }
  )[]
}

/** A reserved slide with what it shows: one song, a setlist's songs in order, or a slide that isn't a song. */
export type SlideToAdd = { slideId: string; position: PillarPosition } & ({ song: Song } | { songs: Song[] } | { slide: PillarSlideSpec })

/** A song slide already in the schedule, and the song it should show instead. */
export type SlideToSwap = { slideId: string; song: Song }

/**
 * A setlist already in the schedule, and the songs it should show, in order. A song Apply just claimed or created
 * comes with its full `song`; one the setlist already has comes as its id alone, and the setlist keeps its own copy.
 */
export type SlideToSetlist = { slideId: string; entries: { songId: string; song?: Song }[] }

const fullSongs = (result: ApplyResult) => {
  const songs = new Map(result.songs.map((song) => [String(song._id ?? song.id), song]))
  return (songId: string) => {
    const song = songs.get(songId)
    if (!song) throw new Error(`Apply didn't hand back song ${songId}.`)
    return song
  }
}

/** An edit to a slide already in the schedule. The draft version identifies boxes added by this edit. */
export type SlideToEdit = { slideId: string; edit: PillarSlideEdit; boxIdPrefix: string }

/** The edits Apply asks to make. */
export function slidesToEdit(result: ApplyResult, draftId: string, version: number): SlideToEdit[] {
  const boxIdPrefix = `pillar-${draftId}-${version}-`
  return result.slides.flatMap((slide) => ("edit" in slide ? [{ slideId: slide.slideId, edit: slide.edit, boxIdPrefix }] : []))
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

/** A countdown length as the stage timer reads it, "HH:MM:SS". */
export const stageCountdownTime = (minutes: number, seconds = 0) => countdownTime(minutes, seconds)

/** The alerts, stage countdowns and new schedule Apply asks for. */
export const actionsOf = (result: { actions?: PillarAction[] }): PillarAction[] => result.actions ?? []

/** The setlists Apply asks to change, each with the songs it should show in order. */
export function slidesToSetlist(result: ApplyResult): SlideToSetlist[] {
  const fresh = new Map(result.songs.map((song) => [String(song._id ?? song.id), song]))
  return result.slides.flatMap((slide) =>
    "setlist" in slide ? [{ slideId: slide.slideId, entries: slide.setlist.songIds.map((songId) => ({ songId, song: fresh.get(songId) })) }] : []
  )
}

/**
 * What to do for each song a setlist should show, in order: keep the item the setlist already has for it, or add
 * the song. `current` is each existing item's ids (a slide may name its song by its `_id` or its slug). A song
 * the setlist has twice is kept twice only if it's wanted twice; an item is never kept for two places.
 */
export function planSetlistSongs(current: string[][], wanted: string[]): ({ keep: number } | { add: string })[] {
  const used = new Set<number>()
  return wanted.map((songId) => {
    const at = current.findIndex((ids, index) => !used.has(index) && ids.includes(songId))
    if (at === -1) return { add: songId }
    used.add(at)
    return { keep: at }
  })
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
      if ("replace" in slide || "setlist" in slide || "edit" in slide || "restyle" in slide || "move" in slide) return []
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
/** A request to Pillar that got no answer, even after trying again. What it asked for may still have happened. */
export class PillarConnectionLost extends Error {}

/** Calls `back` whenever the device may have its connection again: back online, or the app back in front. Returns how to stop. */
export function onReconnect(back: () => void) {
  const page = globalThis.document
  const seen = () => { if (page?.visibilityState === "visible") back() }
  globalThis.addEventListener?.("online", back)
  page?.addEventListener("visibilitychange", seen)
  return () => {
    globalThis.removeEventListener?.("online", back)
    page?.removeEventListener("visibilitychange", seen)
  }
}

/** Waits `ms`, or less when the connection may be back or the wait is called off. */
export const waitToReconnect = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      stop()
      signal?.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    const stop = onReconnect(finish)
    if (signal?.aborted) finish()
    else signal?.addEventListener("abort", finish)
  })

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
