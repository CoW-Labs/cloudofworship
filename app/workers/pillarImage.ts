import { imageMeta } from "image-meta"

export type PhotoStage = "metadata" | "decode" | "encode" | "preview"
const maxBytes = 512 * 1024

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

export async function prepareImage(file: File, progress: (stage: PhotoStage) => void) {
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
      const blob = "convertToBlob" in canvas
        ? await canvas.convertToBlob({ type: "image/jpeg", quality })
        : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality))
      if (!blob || blob.size > maxBytes) continue
      progress("preview")
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reader.onabort = () => reject(new Error("Preview failed"))
        reader.readAsDataURL(blob)
      })
    }
    throw new Error("Photo too large")
  } finally {
    canvas.width = canvas.height = 0
  }
}
