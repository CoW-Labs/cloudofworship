import type { Slide, SlideStyle } from "~/types"
import { slideTypes } from "~/utils/constants"

/**
 * Where a slide is within its content: the verse, the song in a setlist, the
 * page. Moving through it is live state, not an edit. It is saved by its own
 * API route, never counts as a revision, and so can never conflict with an
 * edit or with another operator moving the same slide.
 *
 * Keep in step with POSITION_PLAIN_FIELDS in the API
 * (src/modules/slide/controller.js).
 */
const POSITION_FIELDS = [
  "title",
  "contents",
  "layout",
  "data",
  "songId",
  "hymnVerseIndex",
  "hymnSubVerseIndex",
  "hymnSubVerseTotal",
  "presentationPageIndex",
] as const

const POSITION_STYLE_FIELDS = ["fontSize", "bibleVersion"] as const

export type SlidePosition = Partial<Pick<Slide, (typeof POSITION_FIELDS)[number]>> & {
  name?: string
  background?: string
  slideStyle?: Pick<SlideStyle, "fontSize" | "bibleVersion">
  positionAt?: number
}

/**
 * The position part of a slide. `name` follows the content only while it is the
 * auto-name, and `background` only moves with a presentation page.
 */
export const pickSlidePosition = (slide: Slide): SlidePosition => {
  const position: Record<string, unknown> = {}
  for (const field of POSITION_FIELDS) {
    if (slide[field] !== undefined) position[field] = slide[field]
  }
  if (!slide.customName && slide.name !== undefined) position.name = slide.name
  if (slide.type === slideTypes.presentation && slide.background !== undefined) {
    position.background = slide.background
  }
  const style: Record<string, unknown> = {}
  for (const field of POSITION_STYLE_FIELDS) {
    const value = slide.slideStyle?.[field]
    if (value !== undefined) style[field] = value
  }
  if (Object.keys(style).length) position.slideStyle = style
  return position as SlidePosition
}

/** A slide with a position laid over it. Everything else on it is kept. */
export const applySlidePosition = (slide: Slide, position: SlidePosition): Slide => {
  const { slideStyle, ...rest } = position
  return {
    ...slide,
    ...rest,
    ...(slideStyle ? { slideStyle: { ...slide.slideStyle, ...slideStyle } } : {}),
  } as Slide
}
