import { imageMeta } from "image-meta"

export type PhotoStage = "metadata" | "decode" | "encode" | "preview"
const maxBytes = 512 * 1024
// Chat and composer thumbnails are at most ~180px wide; 360px stays sharp on 2x screens
// while each one decodes to ~0.5 MB instead of ~7 MB for the full page.
const thumbSide = 360

export type PreparedImage = { preview: string; full: Blob; thumb: Blob | null }

async function encode(canvas: OffscreenCanvas | HTMLCanvasElement, quality: number) {
  return "convertToBlob" in canvas
    ? await canvas.convertToBlob({ type: "image/jpeg", quality })
    : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality))
}

/** A small copy for thumbnails. A failure here is not worth losing the photo over. */
async function thumbnail(source: OffscreenCanvas | HTMLCanvasElement) {
  const scale = Math.min(1, thumbSide / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  const canvas = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement("canvas"), { width, height })
  try {
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!ctx) return null
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(source, 0, 0, width, height)
    return await encode(canvas, 0.8)
  } catch {
    return null
  } finally {
    canvas.width = canvas.height = 0
  }
}

function fit(width: number, height: number) {
  const scale = Math.min(1, 1600 / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

async function decode(file: File, options: ImageBitmapOptions) {
  if (typeof createImageBitmap === "undefined") {
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return createImageBitmap(file, options)
}

async function resizeOptions(file: File): Promise<ImageBitmapOptions> {
  // Read only the header. Unknown formats can still use the browser's decoder.
  const header = await file.slice(0, 512 * 1024).arrayBuffer()
  try {
    const { width, height, orientation = 1 } = imageMeta(new Uint8Array(header))
    if (width && height && Math.max(width, height) > 1600) {
      const size = orientation >= 5 && orientation <= 8 ? fit(height, width) : fit(width, height)
      return { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" }
    }
  } catch {
    // A large EXIF block can put the dimensions beyond the header.
  }
  return {}
}

export async function prepareImage(file: File, progress: (stage: PhotoStage) => void): Promise<PreparedImage> {
  progress("metadata")
  const options = await resizeOptions(file)
  progress("decode")
  const image = await decode(file, options)
  const { width, height } = fit(image.width, image.height)
  const canvas = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement("canvas"), { width, height })
  try {
    try {
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
      if (!ctx) throw new Error("No canvas context")
      ctx.fillStyle = "white"
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0, width, height)
    } finally {
      if ("close" in image) image.close()
    }
    progress("encode")
    for (const quality of [0.9, 0.78, 0.62, 0.45, 0.3, 0.15]) {
      const blob = await encode(canvas, quality)
      if (!blob || blob.size > maxBytes) continue
      progress("preview")
      const [preview, thumb] = await Promise.all([
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = reader.onabort = () => reject(new Error("Preview failed"))
          reader.readAsDataURL(blob)
        }),
        thumbnail(canvas),
      ])
      return { preview, full: blob, thumb }
    }
    throw new Error("Photo too large")
  } finally {
    canvas.width = canvas.height = 0
  }
}
