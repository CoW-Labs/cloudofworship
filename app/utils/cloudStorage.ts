export type CloudKind = "video" | "image" | "other"
export type CloudSection = "storage" | "uploads" | "sermons" | "team"

export interface CloudSummary {
  usedBytes: number
  limitBytes: number
  byType: Record<CloudKind, number>
  fileCount: number
}

export type CloudUploadKind = CloudKind | "presentation"

export interface CloudUpload {
  id: string
  /** Every file behind it: a presentation is one item with many pages. */
  ids: string[]
  name: string
  kind: CloudUploadKind
  size: number
  pages: number | null
  previewUrl: string | null
  /** Full size, in page order. An older API doesn't send it. */
  urls?: string[]
  createdAt: string
  inUse: boolean
  slideCount: number
}

export interface CloudSermon {
  id: string
  startedAt: string
  durationSeconds: number
  title: string
  preacher: string
  verses: string[]
}

export interface CloudSermonDetail extends CloudSermon {
  segments: { text: string; offsetSeconds: number; verses: string[] }[]
}

/** The three layers of the cloud, from the bottom up. */
export const CLOUD_KINDS: { id: CloudKind; label: string; color: string }[] = [
  { id: "video", label: "Videos", color: "var(--ds-purple-700)" },
  { id: "image", label: "Images", color: "var(--ds-purple-500)" },
  { id: "other", label: "Other files", color: "var(--ds-purple-300)" },
]

export const CLOUD_UPLOAD_FILTERS: { id: CloudUploadKind; label: string }[] = [
  { id: "image", label: "Images" },
  { id: "video", label: "Videos" },
  { id: "presentation", label: "Presentations" },
  { id: "other", label: "Other files" },
]

export const CLOUD_SECTION_TITLES: Record<CloudSection, string> = {
  storage: "Storage",
  uploads: "Uploads",
  sermons: "Sermons",
  team: "Team",
}

/**
 * The cloud illustration, in a 404 x 230 box. It is its own drawing, not our
 * logo, which must never be redrawn, filled or animated.
 */
export const CLOUD_PATH =
  "M92 222C44 222 10 190 10 149c0-40 30-70 69-74C90 35 126 8 169 8c37 0 69 20 86 50 9-4 20-6 31-6 60 0 106 38 106 88 0 46-28 82-64 82Z"

const MB = 1024 * 1024

/** Sizes the way the plans are sold: 10,000 MB reads as 10 GB. */
export const formatCloudSize = (bytes: number): string => {
  const mb = Math.max(0, bytes) / MB
  if (mb >= 999.5) {
    const gb = mb / 1000
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`
  }
  if (mb >= 1 || mb === 0) return `${Math.round(mb)} MB`
  return `${Math.max(1, Math.round(mb * 1024))} KB`
}

/** "Today", "Yesterday", "20 Dec", or "20 Dec 2025" for another year. */
export const formatCloudDay = (value: string, now = new Date()): string => {
  const date = new Date(value)
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

const formatGalleryDay = (value: string, now: Date): string => {
  const near = formatCloudDay(value, now)
  if (near === "Today" || near === "Yesterday") return near
  const date = new Date(value)
  return date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

/** Uploads (newest first) under the day they were added. */
export const uploadsByDay = (uploads: CloudUpload[], now = new Date()) => {
  const days: { day: string; items: CloudUpload[] }[] = []
  for (const item of uploads) {
    const day = formatGalleryDay(item.createdAt, now)
    const last = days.at(-1)
    if (last?.day === day) last.items.push(item)
    else days.push({ day, items: [item] })
  }
  return days
}

export const formatSermonDay = (value: string): string =>
  new Date(value).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })

export const formatSermonLength = (seconds: number): string =>
  `${Math.max(1, Math.round(seconds / 60))} min`

export const formatOffset = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

export interface SermonParagraph {
  text: string
  offsetSeconds: number
}

const PARAGRAPH_CHARS = 380
const PARAGRAPH_MAX_CHARS = 800
const PARAGRAPH_PAUSE_SECONDS = 20

/**
 * Speech arrives a few words at a time. This joins it into paragraphs worth
 * reading, ending each at a full stop where there is one, or at a long pause.
 * `at` gives the paragraph each segment landed in.
 */
export const sermonParagraphs = (segments: CloudSermonDetail["segments"]) => {
  const paragraphs: SermonParagraph[] = []
  const at: number[] = []
  let lastOffset = 0
  for (const { text, offsetSeconds } of segments) {
    const current = paragraphs.at(-1)
    const full =
      !current ||
      offsetSeconds - lastOffset > PARAGRAPH_PAUSE_SECONDS ||
      current.text.length > PARAGRAPH_MAX_CHARS ||
      (current.text.length > PARAGRAPH_CHARS && /[.?!]["'”’]?$/.test(current.text))
    if (full) paragraphs.push({ text: text.trim(), offsetSeconds })
    else current.text += ` ${text.trim()}`
    at.push(paragraphs.length - 1)
    lastOffset = offsetSeconds
  }
  return { paragraphs, at }
}

/** "2 Kings 8:4-6" as the "12:8:4-6" the Bible lookup reads. */
export const verseLookupKey = (label: string): string | null => {
  const [, name, place] = /^(.+?)\s+(\d+:\d+(?:-\d+)?)$/.exec(label) ?? []
  const book = bibleBooks.findIndex((entry) => entry.toLowerCase() === name?.toLowerCase())
  return place && book >= 0 ? `${book + 1}:${place}` : null
}
