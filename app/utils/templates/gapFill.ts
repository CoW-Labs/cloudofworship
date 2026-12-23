import type { Slide } from "~/types"
import { hexContrast } from "~/utils/colorContrast"
import { painterFor } from "~/utils/templates/themes"

// Match the base colors of the artwork shipped in public/templates/bg.
// Use the saved artwork path so this also works for slides created earlier.
const NIGHT_ARTWORK_BASE = "#0c0f19"
const artworkBaseColors = new Map([
  ["announce", "#fdefd4"],
  ["celebrate", "#ffe9e8"],
  ["give", "#e3f5e9"],
  ["glowverse", "#0b0705"],
  ["lights", "#0b1a22"],
  ["lyric", "#000000"],
  ["paper", "#e6cfa6"],
  ["point", NIGHT_ARTWORK_BASE],
  ["posterverse", "#a855f7"],
  ["prayer", NIGHT_ARTWORK_BASE],
  ["risen", "#14091f"],
  ["series", "#a855f7"],
  ["sidepanel", NIGHT_ARTWORK_BASE],
  ["soon", "#a855f7"],
  ["verse", "#fbf7ff"],
  ["versions", "#101224"],
  ["welcome", "#0f0a1a"],
])

export const templateGapColor = (slide: Slide) => {
  const background = slide.background
  if (!background || slide.slideStyle?.transparentBackground) return

  switch (slide.backgroundType) {
    case "solid":
      return background
    case "gradient":
      return background.match(/#[\da-f]{3,8}\b/i)?.[0]
    case "image": {
      const artwork = background.match(/^\/templates\/bg\/([a-z]+)(?:-base)?(?:--[a-z-]+)?\.svg$/)?.[1]
      const base = artwork && artworkBaseColors.get(artwork)
      return base ? painterFor(background)(base) : undefined
    }
  }
}

export const templateLowerThirdPalette = (slide: Slide) => {
  if (slide.slideStyle?.transparentBackground) return

  const base = templateGapColor(slide)
  const hex = base?.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1]
  if (!hex) {
    return { backgroundColor: "var(--ds-night)", color: "var(--ds-white)" }
  }

  const backgroundColor =
    "#" + (hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex)
  const whiteHasBetterContrast =
    hexContrast("#ffffff", backgroundColor) >= hexContrast("#000000", backgroundColor)

  return {
    backgroundColor,
    color: whiteHasBetterContrast ? "var(--ds-white)" : "var(--ds-black)",
  }
}
