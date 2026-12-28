import useSlideContent from "~/composables/useSlideContent"
import type { Hymn, Scripture, Slide, Song, TextBox } from "~/types"
import { slideLayoutTypes, slideTypes } from "~/utils/constants"
import { clampBox } from "~/utils/textBoxes"

// Room for the title under the lyrics when a free layout gains one.
const LABEL_BOX_HEIGHT = 0.12

/** Moves the lyrics' text box and highlights along with the lyrics' slot. */
const moveLyricsSlot = (slide: Slide, from: 0 | 1, to: 0 | 1) => {
  const style = slide.slideStyle
  if (!style) return style
  const next = { ...style }

  if (style.textBoxes?.length) {
    const boxes: TextBox[] = style.textBoxes
      .filter((box) => box.source !== to)
      .map((box) => (box.source === from ? { ...box, source: to } : box))
    const lyrics = boxes.find((box) => box.source === to)
    if (to === 0 && lyrics) {
      boxes.push(
        clampBox({
          id: "slot-1",
          source: 1,
          x: lyrics.x,
          y: lyrics.y + lyrics.h,
          w: lyrics.w,
          h: LABEL_BOX_HEIGHT,
          z: lyrics.z,
        })
      )
    }
    next.textBoxes = boxes
  }
  if (style.annotations?.length) {
    next.annotations = style.annotations
      .filter((mark) => mark.box !== String(to))
      .map((mark) =>
        mark.box === String(from) ? { ...mark, box: String(to) } : mark
      )
  }
  return next
}

/**
 * The slide with its bottom text (song or hymn title, Bible reference and
 * credits) matching the footnote settings. The lyrics or verse on it are kept
 * as they are, so the operator stays where they were. Returns the same slide
 * when there is nothing to change.
 */
export const withFootnoteSettings = (
  slide: Slide,
  source: Scripture | Hymn | Song | null | undefined,
  titleShown: boolean
): Slide => {
  const isBible = slide.type === slideTypes.bible
  const hasTitle = slide.layout === slideLayoutTypes.bible
  const contents = slide.contents ?? []

  if (!isBible && !titleShown) {
    if (!hasTitle) return slide
    return {
      ...slide,
      layout: slideLayoutTypes.full_text,
      contents: ["", contents[0] ?? ""],
      slideStyle: moveLyricsSlot(slide, 0, 1),
    }
  }

  if (!source) return slide
  const label = useSlideContent(slide, source)[1] ?? ""

  if (hasTitle) {
    if (contents[1] === label) return slide
    return { ...slide, contents: [contents[0] ?? "", label] }
  }
  if (isBible || slide.layout !== slideLayoutTypes.full_text) return slide
  return {
    ...slide,
    layout: slideLayoutTypes.bible,
    contents: [contents[1] ?? "", label],
    slideStyle: moveLyricsSlot(slide, 1, 0),
  }
}
