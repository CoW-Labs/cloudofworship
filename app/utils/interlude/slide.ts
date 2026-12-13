import type { InterludeSlideData, Slide } from "~/types"
import useSlideContent from "~/composables/useSlideContent"
import { backgroundTypes } from "~/utils/constants"
import {
  DEFAULT_INTERLUDE_VARIANT,
  customizeInterludeVariant,
  getInterludeVariant,
  interludeVariants,
} from "./engine"
import { getInterludeTheme } from "./themes"

export const defaultInterludeData = (): Omit<InterludeSlideData, "id"> => ({
  variant: DEFAULT_INTERLUDE_VARIANT,
  heading: "Welcome Home",
  subtitle: "We'll begin shortly",
  textBackground: "auto",
  themeId: null,
  color: null,
  tone: "mix",
  size: 1,
  speed: 1,
})

/**
 * An interlude Pillar proposed: its words, and the look it picked to fit the
 * service. A look the app doesn't have falls back to CoW Original, so an old
 * or mistaken id never leaves a blank slide.
 */
export const pillarInterludeData = (spec: {
  heading: string
  subtitle?: string
  variant?: string
  theme?: string
}): Omit<InterludeSlideData, "id"> => ({
  ...defaultInterludeData(),
  heading: spec.heading,
  subtitle: spec.subtitle ?? "",
  variant: interludeVariants.some((variant) => variant.id === spec.variant)
    ? (spec.variant as string)
    : DEFAULT_INTERLUDE_VARIANT,
  themeId: getInterludeTheme(spec.theme) ? (spec.theme as string) : null,
})

/** The slide's variant with its colours and tone applied. */
export const interludeVariantFor = (data?: Partial<InterludeSlideData>) =>
  customizeInterludeVariant(getInterludeVariant(data?.variant), {
    tone: data?.tone,
    color: data?.color,
    themeId: data?.themeId,
  })

/**
 * Returns the slide with its interlude data applied, keeping the fields
 * derived from it (name, plain-text contents, background) in step. The canvas
 * paints the whole frame, so the background is only the variant's base colour:
 * it shows for the instant before the first frame and in anything that does
 * not render the canvas. A slide background video would play unseen, so it is
 * cleared.
 */
export const withInterludeData = (
  slide: Slide,
  data: InterludeSlideData
): Slide => {
  const variant = interludeVariantFor(data)
  const next: Slide = {
    ...slide,
    data,
    name: data.heading.trim() || "Interlude",
    backgroundType: backgroundTypes.solid,
    background: variant.palettes[0].bg,
    backgroundVideoKey: null,
    backgroundImageKey: null,
  }
  next.contents = useSlideContent(next, data)
  return next
}
