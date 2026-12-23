import type {
  Alert,
  LiveOverlay,
  Overlay,
  OverlayOutput,
  OverlayPosition,
  OverlayStyle,
  OverlayType,
  OverlayZone,
  Slide,
} from "~/types"

/** At most this many overlays are on screen at once. */
export const MAX_LIVE_OVERLAYS = 4

export const OVERLAY_TYPES: Array<{
  type: OverlayType
  label: string
  hint: string
  icon: string
}> = [
  { type: "text", label: "Text", hint: "A name and role, a welcome, a reminder", icon: "i-ph-text-aa" },
  { type: "clock", label: "Clock", hint: "The time, kept current", icon: "i-ph-clock" },
  { type: "countdown", label: "Timer", hint: "Counts down to zero", icon: "i-ph-timer" },
  { type: "logo", label: "Logo", hint: "Your church's logo in a corner", icon: "i-ph-image-square" },
  { type: "alert", label: "Alert", hint: "A scrolling banner", icon: "i-bx-bell" },
]

/** How long an overlay's enter and exit take, kept in step with the keyframes
 *  in OverlayItem.vue. The feature intro plays the same motion. */
export const OVERLAY_TRANSITION_MS = { enter: 950, leave: 620 }

export const OVERLAY_STYLES: Array<{ style: OverlayStyle; label: string }> = [
  { style: "card", label: "Card" },
  { style: "bar", label: "Bar" },
  { style: "plain", label: "Plain" },
]

/** Row by row, top left to bottom right: the order of the position grid. */
export const OVERLAY_ZONES: OverlayZone[] = [
  "top-left",
  "top-middle",
  "top-right",
  "middle-left",
  "middle",
  "middle-right",
  "bottom-left",
  "bottom-middle",
  "bottom-right",
]

export const OVERLAY_OUTPUTS: Array<{
  output: OverlayOutput
  label: string
  hint?: string
}> = [
  { output: "projector", label: "Projector", hint: "Also your live stream" },
  { output: "slides", label: "Slides-only display" },
  { output: "ndi", label: "NDI" },
]

const ALL_OUTPUTS: OverlayOutput[] = ["projector", "slides", "ndi"]

/** Every overlay starts on every output; the operator can turn any off. */
export const defaultOutputs = (_type: OverlayType): OverlayOutput[] => [...ALL_OUTPUTS]

/** Text is said and gone, so it takes itself down; the rest stays up. */
export const DEFAULT_AUTO_HIDE_SEC: Partial<Record<OverlayType, number>> = { text: 30 }

/**
 * A text overlay's lines: the first is the headline, the rest sit under it.
 * A long single line reads as a sentence, so it is drawn at body size.
 */
export const overlayTextLines = (text = "") => {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const [headline = "", ...rest] = lines
  return { headline, rest, sentence: rest.length === 0 && headline.length > 40 }
}

/** The most characters an overlay's text can hold. */
export const OVERLAY_TEXT_MAX = 280

/**
 * A spoken line as overlay text: one paragraph, so none of it is taken for a
 * headline, and cut at a word when it is longer than an overlay can hold.
 */
export const overlayTextFromLine = (line = "") => {
  const text = line.replace(/\s+/g, " ").trim()
  if (text.length <= OVERLAY_TEXT_MAX) return text
  const cut = text.slice(0, OVERLAY_TEXT_MAX - 1)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, "")}…`
}

const DEFAULT_ZONE: Record<OverlayType, OverlayZone> = {
  clock: "top-right",
  countdown: "top-right",
  logo: "top-left",
  text: "bottom-left",
  alert: "bottom-middle",
}

const DEFAULT_STYLE: Record<OverlayType, OverlayStyle> = {
  clock: "card",
  countdown: "card",
  logo: "plain",
  text: "card",
  alert: "bar",
}

export const overlayTypeLabel = (type: OverlayType) =>
  OVERLAY_TYPES.find((t) => t.type === type)?.label ?? "Overlay"

/** A new overlay of a type, with that type's defaults. */
export const newOverlay = (type: OverlayType, id: string): Overlay => ({
  id,
  type,
  name: "",
  content:
    type === "countdown"
      ? { label: "", durationSec: 300 }
      : type === "alert"
        ? { text: "", background: "#BD7AEA", speed: 1 }
        : {},
  style: DEFAULT_STYLE[type],
  zone: DEFAULT_ZONE[type],
  scale: 100,
  outputs: defaultOutputs(type),
  autoHideSec: DEFAULT_AUTO_HIDE_SEC[type] ?? 0,
})

/** Logo files a church can upload: a picture, a GIF, or a short video. */
export const OVERLAY_LOGO_ACCEPT =
  "image/png,image/jpeg,image/webp,image/svg+xml,image/gif,video/mp4,video/webm,video/quicktime"
/** A logo plays on every output, all service long, so it stays small. */
export const OVERLAY_LOGO_MAX_MB = { image: 10, video: 25 }

/** Whether a logo overlay is a video (it loops, muted). */
export const overlayLogoIsVideo = (content: Overlay["content"]) =>
  content.mediaType === "video" || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(content.imageUrl ?? "")

/** Whether an overlay has anything to show yet. */
export const overlayHasContent = (overlay: Overlay) => {
  const c = overlay.content
  switch (overlay.type) {
    case "logo":
      return !!c.imageUrl
    case "text":
    case "alert":
      return !!c.text?.trim()
    default:
      return true
  }
}

/** The words to call an overlay by in lists: its name, else what it says. */
export const overlayTitle = (overlay: Overlay) => {
  if (overlay.name?.trim()) return overlay.name.trim()
  const c = overlay.content
  switch (overlay.type) {
    case "text":
      return overlayTextLines(c.text).headline || "Text"
    case "clock":
      return c.label?.trim() || "Clock"
    case "countdown":
      return c.label?.trim() || "Countdown"
    case "logo":
      return "Logo"
    default:
      return c.text?.trim() || overlayTypeLabel(overlay.type)
  }
}

/** The overlays a given output shows. The operator's preview shows them all. */
export const overlaysForOutput = (
  overlays: LiveOverlay[] | undefined,
  output: OverlayOutput | "preview"
) => {
  if (!overlays?.length) return []
  if (output === "preview") return overlays
  return overlays.filter((overlay) => overlay.outputs?.includes(output))
}

/** When an auto-hiding overlay comes down, in ms since the epoch, or null. */
export const overlayHidesAt = (overlay: LiveOverlay) =>
  overlay.autoHideSec > 0 ? overlay.shownAt + overlay.autoHideSec * 1000 : null

/** One wake-up per distinct deadline, even if the operator goes offline. */
export const trackOverlayExpiry = (overlays: LiveOverlay[], update: (time: number) => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const advance = () => {
    const time = Date.now()
    update(time)
    let next = Infinity
    for (const overlay of overlays) {
      const deadline = overlayHidesAt(overlay)
      if (deadline !== null && deadline > time) next = Math.min(next, deadline)
    }
    if (Number.isFinite(next)) timer = setTimeout(advance, next - time + 20)
  }
  advance()
  return () => clearTimeout(timer)
}

/** The overlays still due on screen at `now`. */
export const unexpiredOverlays = (overlays: LiveOverlay[], now = Date.now()) =>
  overlays.filter((overlay) => {
    const hidesAt = overlayHidesAt(overlay)
    return hidesAt === null || hidesAt > now
  })

/** A countdown's time left at `now`, in ms. */
export const countdownRemainingMs = (overlay: LiveOverlay, now = Date.now()) =>
  Math.max(0, (overlay.content.durationSec ?? 0) * 1000 - (now - overlay.shownAt))

// ── Moving the old overlays and alerts over ─────────────────────────────────

const zoneFromPosition = (position?: OverlayPosition): OverlayZone =>
  position === "middle" ? "middle" : ((position as OverlayZone) ?? "bottom-left")

/** An old overlay slide (text or time slide shown as an overlay) as an overlay. */
export const overlayFromLegacySlide = (
  slide: Slide,
  settings?: { position?: OverlayPosition; scale?: number }
): Overlay | null => {
  const id = `slide-${slide.id}`
  const zone = zoneFromPosition(settings?.position ?? slide.slideStyle?.overlayPlacement)
  const scale = settings?.scale ?? slide.slideStyle?.overlayScale ?? 100
  const base = { name: slide.name || "", zone, scale, style: "card" as const, outputs: [...ALL_OUTPUTS], autoHideSec: 0 }
  if (slide.type === "time") {
    return { ...base, id, type: "clock", content: { label: (slide.data as any)?.label || "" } }
  }
  if (slide.type === "countdown") {
    const [h = 0, m = 0, s = 0] = String((slide.data as any)?.time || "00:05:00")
      .split(":")
      .map((n) => Number(n) || 0)
    return {
      ...base,
      id,
      type: "countdown",
      content: { label: (slide.data as any)?.content || "", durationSec: Math.max(1, h * 3600 + m * 60 + s) },
    }
  }
  const text = (slide.contents || [])
    .map((html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " "))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280)
  if (!text) return null
  return { ...base, id, type: "text", content: { text } }
}

/** A saved alert from the old alert panel as an alert overlay. */
export const overlayFromLegacyAlert = (alert: Alert): Overlay | null => {
  const text = alert.title?.trim()
  if (!text) return null
  return {
    id: `alert-${alert.id}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64),
    type: "alert",
    name: "",
    content: { text: text.slice(0, 280), background: alert.background || "#a855f7", speed: alert.speed || 1 },
    style: "bar",
    zone: alert.style?.startsWith("top") ? "top-middle" : "bottom-middle",
    scale: 100,
    outputs: [...ALL_OUTPUTS],
    autoHideSec: 0,
  }
}
