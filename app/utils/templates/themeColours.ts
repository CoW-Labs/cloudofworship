/**
 * The colour maths behind template themes. No imports, because the build script
 * that draws the themed pictures (`npm run templates:bg`) loads this file too,
 * so a picture and the text over it are always coloured by the same rules.
 */

/**
 * The job each colour of a starter picture does, and of the text and motion
 * drawn over it. 0 is the ground, 1 the accent, 2 the glow: the same three
 * roles an interlude theme lists its colours in. A colour that is not listed
 * (white, night ink, the sun) stays as it is in every theme.
 */
// These have see-through circles, which turn muddy in a colour far from the
// ground (gold over purple goes brown), so they stay in shades of one colour.
const oneColour = { "#a855f7": 0, "#c084fc": 0, "#8a41c9": 0 }

export const artRoles: Record<string, Record<string, number>> = {
  welcome: { "#0f0a1a": 0, "#a855f7": 0, "#6b21a8": 0, "#ff8980": 2, "#d8b4fe": 1, "#e9d5ff": 0 },
  // The big circle is solid, so it can take the accent.
  series: { ...oneColour, "#c084fc": 1 },
  soon: oneColour,
  posterverse: oneColour,
  sidepanel: oneColour,
  verse: { "#fbf7ff": 0, "#ede0fb": 0, "#f3e8ff": 1, "#e1cdf7": 1, "#e9d5ff": 2, "#8a41c9": 1 },
  point: { "#f5a524": 0, "#ffd27a": 1, "#fbbf24": 0 },
  announce: { "#fdefd4": 0, "#fbe2b3": 0, "#f3c47e": 1, "#ffd9a0": 1, "#9a3f06": 1, "#fffaf0": 0 },
  prayer: { "#1b2447": 0, "#c084fc": 1, "#c9b8f5": 1 },
  // The hill stays with the ground: its straight edge shows in another colour.
  give: { "#e3f5e9": 0, "#bfe6cb": 0, "#a9dcb9": 0, "#cdeed8": 1, "#2f6b45": 1 },
  lyric: { "#6b2fa8": 0, "#a855f7": 1, "#60a5fa": 2, "#c9b8f5": 1, "#d8c2ff": 1 },
  versions: { "#101224": 0, "#3b0764": 2, "#c084fc": 1, "#d8b4fe": 1 },
  glowverse: { "#0b0705": 0, "#ff943a": 0, "#963e18": 0, "#f5e9d8": 0, "#e8b067": 1, "#ffb066": 1 },
  paper: { "#e6cfa6": 0, "#fff7e4": 0, "#ecd7aa": 0, "#f6e6c0": 0, "#d9bd86": 0, "#9a3f06": 1 },
  celebrate: { "#ffe9e8": 0, "#ff8980": 0, "#a855f7": 1, "#ffc94d": 2, "#60a5fa": 0, "#8a41c9": 1, "#34d399": 2, "#b4233a": 1 },
  // Drawn with a gradient, so these have no picture of their own.
  "name-bar": { "#1d2a44": 0, "#33224f": 0, "#5a3a6e": 1, "#d8b4fe": 1 },
  "scripture-caption": { "#0c0f19": 0, "#140c22": 0, "#ffb38a": 1 },
  risen: { "#14091f": 0, "#4b1f7a": 0, "#c27cf4": 1, "#2a1143": 0 },
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

const linearOf = (hex: string) =>
  [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number]

/** How bright a colour looks, the measure text contrast is worked out from. */
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Strength (chroma) and hue in OKLCH. */
const strengthAndHue = (hex: string): [number, number] => {
  const [r, g, b] = linearOf(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [Math.hypot(x, y), Math.atan2(y, x)]
}

const fromOklch = (lightness: number, chroma: number, hue: number): [number, number, number] => {
  const x = chroma * Math.cos(hue)
  const y = chroma * Math.sin(hue)
  const l = (lightness + 0.3963377774 * x + 0.2158037573 * y) ** 3
  const m = (lightness - 0.1055613458 * x - 0.0638541728 * y) ** 3
  const s = (lightness - 0.0894841775 * x - 1.291485548 * y) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const fits = (rgb: number[]) => rgb.every((v) => v >= -0.0005 && v <= 1.0005)

/** The strongest colour of this hue a screen can show at this lightness. */
const inGamut = (lightness: number, chroma: number, hue: number) => {
  const wanted = fromOklch(lightness, chroma, hue)
  if (fits(wanted)) return wanted
  let low = 0
  let high = chroma
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2
    if (fits(fromOklch(lightness, mid, hue))) low = mid
    else high = mid
  }
  return fromOklch(lightness, low, hue)
}

/**
 * `hex` in the hue of `towards`, exactly as bright as it was. Brightness is
 * what decides whether text can be read, so words keep the contrast the
 * template was designed with whatever the theme.
 */
export const tint = (hex: string, towards: string) => {
  const [chroma] = strengthAndHue(hex)
  if (chroma < 0.004) return hex
  const [, hue] = strengthAndHue(towards)
  const target = luminance(linearOf(hex))
  let low = 0
  let high = 1
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2
    if (luminance(inGamut(mid, chroma, hue)) < target) low = mid
    else high = mid
  }
  return `#${inGamut((low + high) / 2, chroma, hue)
    .map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0"))
    .join("")}`
}

export const HEX = /#[0-9a-f]{6}\b/gi

/** Original colour to themed colour, for one picture in one theme. */
export const paletteFor = (art: string, colors: readonly string[]) =>
  new Map(
    Object.entries(artRoles[art] ?? {}).map(([hex, role]) => [
      hex,
      tint(hex, colors[role % colors.length]!),
    ])
  )

/** Swaps every colour of `text` (a picture, a gradient, one hex) it finds. */
export const repaint = (text: string, palette: Map<string, string>) =>
  text.replace(HEX, (hex) => palette.get(hex.toLowerCase()) ?? hex)
