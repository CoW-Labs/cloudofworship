import { fetchHostedMediaCors } from "~/utils/fetchHostedMedia"

/**
 * Small previews of full-size uploads.
 *
 * An upload can be a 1920 x 1080 picture, about 8 MB once decoded, so a page of
 * 40 in plain <img> tags could hold over 300 MB on a laptop that is also
 * running the service. This shrinks each one while decoding and keeps only the
 * small copy. Two at a time, at low priority, so a slide going live is never
 * queued behind a thumbnail.
 */
export const THUMB_WIDTH = 320
const MAX_AT_ONCE = 2

let running = 0
const waiting: (() => void)[] = []

const takeTurn = () =>
  new Promise<void>((resolve) => {
    if (running < MAX_AT_ONCE) {
      running++
      resolve()
    } else waiting.push(resolve)
  })

const endTurn = () => {
  const next = waiting.shift()
  if (next) next()
  else running--
}

/** Draws a small copy of `url` on the canvas. False when it can't be read. */
export const drawThumb = async (
  canvas: HTMLCanvasElement,
  url: string,
  signal: AbortSignal
): Promise<boolean> => {
  await takeTurn()
  try {
    if (signal.aborted) return false
    const response = await fetchHostedMediaCors(url, { signal, priority: "low" } as RequestInit)
    if (!response.ok) return false
    const bitmap = await createImageBitmap(await response.blob(), {
      resizeWidth: THUMB_WIDTH,
      resizeQuality: "medium",
    })
    if (signal.aborted) {
      bitmap.close()
      return false
    }
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0)
    bitmap.close()
    return true
  } catch {
    return false
  } finally {
    endTurn()
  }
}

const VIDEO_WAIT_MS = 10_000

const once = (video: HTMLVideoElement, name: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const options = { once: true, signal }
    video.addEventListener(name, () => resolve(), options)
    video.addEventListener("error", () => reject(new Error("Video failed")), options)
    signal.addEventListener("abort", () => reject(new Error("Stopped")), { once: true })
  })

/**
 * Draws one early frame of a video. Only the start of the file is fetched, and
 * the player is let go straight after. Skipped in Lite mode, where decoding
 * even one frame is work the laptop can do without.
 */
export const drawVideoThumb = async (
  canvas: HTMLCanvasElement,
  url: string,
  signal: AbortSignal
): Promise<boolean> => {
  if (document.documentElement.classList.contains("cow-reduce-effects")) return false
  await takeTurn()
  const giveUp = new AbortController()
  const stop = () => giveUp.abort()
  const timer = setTimeout(stop, VIDEO_WAIT_MS)
  signal.addEventListener("abort", stop, { once: true })
  const video = document.createElement("video")
  try {
    if (signal.aborted) return false
    video.muted = true
    video.playsInline = true
    video.preload = "metadata"
    const ready = once(video, "loadedmetadata", giveUp.signal)
    video.src = url
    await ready
    const sought = once(video, "seeked", giveUp.signal)
    // Past the black frame many videos open on.
    video.currentTime = Math.min(1, (video.duration || 0) / 2)
    await sought
    if (!video.videoWidth) return false
    canvas.width = THUMB_WIDTH
    canvas.height = Math.round((THUMB_WIDTH * video.videoHeight) / video.videoWidth)
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height)
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    signal.removeEventListener("abort", stop)
    // Without this the browser keeps downloading and holds a decoder.
    video.removeAttribute("src")
    video.load()
    endTurn()
  }
}
