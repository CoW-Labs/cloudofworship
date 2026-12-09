import type { Slide } from "~/types"

const clean = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()

/**
 * The slide's words: its text lines, plus any free-layout box that holds its
 * own text instead of pointing at a line. Two versions with the same words are
 * not a conflict worth asking about.
 */
export const slideText = (
  slide?: {
    contents?: unknown
    slideStyle?: { textBoxes?: Array<{ html?: string }> }
  } | null
) => {
  const lines = (Array.isArray(slide?.contents) ? slide!.contents : []).filter(
    (line): line is string => typeof line === "string"
  )
  const custom = (slide?.slideStyle?.textBoxes || [])
    .map((box) => box.html)
    .filter((html): html is string => typeof html === "string")
  return clean([...lines, ...custom].join(" "))
}

/** Where a refused save came from: a live edit, a queued retry, or "keep mine". */
export type ConflictSource = "edit" | "replay" | "resolve"

/**
 * What the conflict event reports, without any slide text.
 *
 * `identicalText` separates a false conflict (both versions say the same
 * thing) from a real one. `revisionGap` is how many saves the server is ahead
 * of the version this edit started from; it is null when the edit had no known
 * base, which the API always refuses.
 */
export const describeConflict = (
  local: Slide,
  server: Slide,
  sentBase: unknown,
  source: ConflictSource
) => ({
  slideType: local.type,
  identicalText: slideText(local) === slideText(server),
  revisionGap:
    typeof sentBase === "number" && typeof server.rev === "number"
      ? server.rev - sentBase
      : null,
  source,
})
