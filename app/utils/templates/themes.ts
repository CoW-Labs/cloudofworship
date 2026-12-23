import type { Slide, Template, TemplateDesign } from "~/types"
import { interludeThemes } from "~/utils/interlude/themes"
import { artRoles, paletteFor, repaint } from "~/utils/templates/themeColours"

/**
 * Colour themes for the starter templates: the same seven an interlude has.
 *
 * Nothing extra is stored. A themed picture is its own file, named
 * `<art>--<theme>.svg` (drawn by `npm run templates:bg`), so a slide's
 * background says which theme it wears, and a copied, synced, undone or saved
 * slide carries it along. A gradient is recognised by its colours.
 */

// The two starters drawn with a gradient rather than a picture.
const gradientArt: Record<string, string> = {
  "name-bar": "linear-gradient(135deg,#1d2a44 0%,#33224f 55%,#5a3a6e 100%)",
  "scripture-caption": "linear-gradient(180deg,#0c0f19 0%,#140c22 100%)",
}

const noPalette = new Map<string, string>()
const palettes = new Map<string, Map<string, string>>()
const paletteOf = (art: string, themeId: string | null) => {
  const theme = themeId && interludeThemes.find((t) => t.id === themeId)
  if (!theme) return noPalette
  const key = `${art}--${themeId}`
  let palette = palettes.get(key)
  if (!palette) palettes.set(key, (palette = paletteFor(art, theme.colors)))
  return palette
}

export interface ThemedArt {
  art: string
  /** The copy of the picture without the shapes its motion draws. */
  base: boolean
  themeId: string | null
}

let gradients: Map<string, ThemedArt> | null = null
const gradientKey = (css: string) => css.toLowerCase().replace(/\s+/g, "")
const themedGradients = () => {
  if (gradients) return gradients
  gradients = new Map()
  for (const [art, css] of Object.entries(gradientArt))
    for (const themeId of [null, ...interludeThemes.map((t) => t.id)])
      gradients.set(gradientKey(repaint(css, paletteOf(art, themeId))), { art, base: false, themeId })
  return gradients
}

/** Which starter picture a background is and the theme it wears, or null. */
export const themedArtOf = (background?: string | null): ThemedArt | null => {
  if (!background) return null
  const file = /^\/templates\/bg\/([a-z]+)(-base)?(?:--([a-z-]+))?\.svg$/.exec(background)
  if (!file)
    return background.includes("gradient(")
      ? themedGradients().get(gradientKey(background)) ?? null
      : null
  const [, art, base, themeId = null] = file
  if (!artRoles[art!]) return null
  return { art: art!, base: !!base, themeId }
}

const themedBackground = (background: string, themeId: string | null) => {
  const found = themedArtOf(background)
  if (!found) return background
  if (gradientArt[found.art])
    return repaint(gradientArt[found.art]!, paletteOf(found.art, themeId))
  return `/templates/bg/${found.art}${found.base ? "-base" : ""}${themeId ? `--${themeId}` : ""}.svg`
}

/**
 * A colour drawn over a template, moved from the theme it wears to another. A
 * colour the church picked by hand is in neither theme, so it stays.
 */
const colourMover = ({ art, themeId }: ThemedArt, next: string | null) => {
  const from = new Map([...paletteOf(art, themeId)].map(([original, themed]) => [themed, original]))
  const to = paletteOf(art, next)
  return <T extends string | undefined>(hex: T): T => {
    if (!hex) return hex
    const key = hex.toLowerCase()
    const original = themeId ? from.get(key) : key
    if (!original || !(original in artRoles[art]!)) return hex
    return (to.get(original) ?? original) as T
  }
}

/** Whether a starter can wear themes. Christmas lights keep their colours. */
export const canTheme = (background?: string | null) => !!themedArtOf(background)

/** A template in a theme, or in its own colours for null. */
export const withTemplateTheme = (template: Template, themeId: string | null): Template => {
  const design = template.design
  const art = themedArtOf(design.background)
  if (!art || art.themeId === themeId) return template
  const move = colourMover(art, themeId)
  const themed: TemplateDesign = {
    ...design,
    background: themedBackground(design.background, themeId),
    ...(design.motionBackground
      ? { motionBackground: themedBackground(design.motionBackground, themeId) }
      : {}),
    ...(design.textColor ? { textColor: move(design.textColor) } : {}),
    boxes: design.boxes.map((box) => (box.color ? { ...box, color: move(box.color) } : box)),
  }
  return { ...template, design: themed }
}

/** The art of a slide that still wears its template's own background. */
export const slideArt = (slide?: Slide | null) =>
  slide?.slideStyle?.designedBackground ? themedArtOf(slide.background) : null

/**
 * The same slide in another theme, or null when there is nothing to change.
 * Only colours move: its words, boxes and size stay as the church left them.
 */
export const withSlideTheme = (slide: Slide, themeId: string | null): Slide | null => {
  const art = slideArt(slide)
  if (!art || art.themeId === themeId) return null
  const move = colourMover(art, themeId)
  const style = slide.slideStyle!
  return {
    ...slide,
    background: themedBackground(slide.background!, themeId),
    slideStyle: {
      ...style,
      ...(style.backgroundMotionBase
        ? { backgroundMotionBase: themedBackground(style.backgroundMotionBase, themeId) }
        : {}),
      ...(style.textColor ? { textColor: move(style.textColor) } : {}),
      ...(style.textBoxes
        ? {
            textBoxes: style.textBoxes.map((box) =>
              box.color ? { ...box, color: move(box.color) } : box
            ),
          }
        : {}),
    },
  }
}

/** Paints one of a template's own colours in the theme its background wears. */
export const painterFor = (background?: string | null) => {
  const art = themedArtOf(background)
  const palette = art ? paletteOf(art.art, art.themeId) : noPalette
  return (hex: string) => palette.get(hex) ?? hex
}

/**
 * Fetches a theme's pictures before a slide takes it, so the slide never goes
 * blank on a bad connection. False when one could not be loaded.
 */
export const loadThemeArt = async (slide: Slide) => {
  const files = [slide.background, slide.slideStyle?.backgroundMotionBase].filter(
    (src): src is string => !!src?.startsWith("/templates/")
  )
  try {
    await Promise.all(
      files.map(
        (src) =>
          new Promise<void>((resolve, reject) => {
            const img = new Image()
            img.onload = () => resolve()
            img.onerror = () => reject(new Error(src))
            img.src = src
          })
      )
    )
    return true
  } catch {
    return false
  }
}
