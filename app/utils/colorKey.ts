import type { OverlayKeyColor } from "~/types"

/** The "Remove background" choices on a logo overlay, in panel order. */
export const OVERLAY_KEY_OPTIONS: Array<{ value: OverlayKeyColor | "off"; label: string; swatch?: string }> = [
  { value: "off", label: "Off" },
  { value: "auto", label: "Auto" },
  { value: "black", label: "Black", swatch: "#000000" },
  { value: "white", label: "White", swatch: "#ffffff" },
  { value: "green", label: "Green", swatch: "#00b140" },
]

/** A named key colour as 0..1 RGB. */
export const keyColorFor = (mode: Exclude<OverlayKeyColor, "auto">): [number, number, number] =>
  mode === "black" ? [0, 0, 0] : mode === "white" ? [1, 1, 1] : [0, 0.69, 0.25]

/**
 * The colour around a picture's edges, for "Auto": the background of a logo
 * is almost always what touches its border. Reads a 48px copy, so it is
 * quick; returns null when the pixels can't be read (no CORS headers).
 */
export const sampleEdgeColor = (
  el: HTMLImageElement | HTMLVideoElement
): [number, number, number] | null => {
  const size = 48
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  try {
    ctx.drawImage(el, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    // Bucket the border pixels and take the commonest bucket's average, so a
    // logo that touches one edge doesn't pull the colour towards itself.
    const buckets = new Map<string, { n: number; r: number; g: number; b: number }>()
    for (let i = 0; i < size; i++) {
      for (const [x, y] of [[i, 0], [i, size - 1], [0, i], [size - 1, i]]) {
        const at = (y! * size + x!) * 4
        if (data[at + 3]! < 128) continue
        const r = data[at]!, g = data[at + 1]!, b = data[at + 2]!
        const id = `${r >> 5}${g >> 5}${b >> 5}`
        const bucket = buckets.get(id) ?? { n: 0, r: 0, g: 0, b: 0 }
        bucket.n++
        bucket.r += r
        bucket.g += g
        bucket.b += b
        buckets.set(id, bucket)
      }
    }
    let best: { n: number; r: number; g: number; b: number } | undefined
    for (const bucket of buckets.values()) if (!best || bucket.n > best.n) best = bucket
    if (!best) return null
    return [best.r / best.n / 255, best.g / best.n / 255, best.b / best.n / 255]
  } catch {
    return null
  }
}

/** Reuse one scaling surface per logo. Small sources go straight to WebGL. */
export function createLogoTextureSource(maxSide = 1280) {
  let context: CanvasRenderingContext2D | null = null
  return (source: HTMLImageElement | HTMLVideoElement, width: number, height: number) => {
    const scale = Math.min(1, maxSide / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    if (scale === 1) return { source, w, h }
    context ??= document.createElement("canvas").getContext("2d")
    if (!context) throw new Error("Cannot resize overlay media")
    const canvas = context.canvas
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      context.globalCompositeOperation = "copy"
    }
    context.drawImage(source, 0, 0, w, h)
    return { source: canvas, w, h }
  }
}
