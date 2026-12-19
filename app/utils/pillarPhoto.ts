import { prepareImage, type PhotoStage, type PreparedImage } from "../workers/pillarImage"
import { photoFromDataUrl } from "./pillar"

type Stage = "started" | PhotoStage
type Outcome = "completed" | "failed" | "timeout" | "cancelled"

export async function preparePillarPhoto(
  file: File,
  signal: AbortSignal,
  report: (stage: Stage, outcome?: Outcome) => void,
) {
  let stage: Stage = "started"
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  let active = true
  const progress = (next: Stage) => {
    if (!active) return
    stage = next
    report(stage)
  }
  try {
    progress("started")
    const prepared = await new Promise<PreparedImage>((resolve, reject) => {
      cancel = () => reject(new DOMException("Cancelled", "AbortError"))
      if (signal.aborted) return cancel()
      signal.addEventListener("abort", cancel, { once: true })
      timer = setTimeout(() => reject(new DOMException("Photo timed out", "TimeoutError")), 20_000)
      if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
        void prepareImage(file, progress).then(resolve, reject)
        return
      }
      worker = new Worker(new URL("../workers/pillarPhoto.worker.ts", import.meta.url), { type: "module" })
      worker.onerror = worker.onmessageerror = () => reject(new Error("Photo worker failed"))
      worker.onmessage = ({ data }) => {
        if (data.stage) progress(data.stage)
        else if (data.prepared) resolve(data.prepared)
        else reject(new Error("Photo processing failed"))
      }
      worker.postMessage(file)
    })
    const photo = photoFromDataUrl(prepared.preview)
    if (!photo) throw new Error("Invalid preview")
    report(stage, "completed")
    // Object URLs keep megabyte-long data URLs out of the DOM. The caller revokes them.
    const full = URL.createObjectURL(prepared.full)
    const thumb = prepared.thumb ? URL.createObjectURL(prepared.thumb) : full
    return { ...photo, full, thumb }
  } catch (error) {
    report(stage, signal.aborted ? "cancelled" : error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "failed")
    throw error
  } finally {
    active = false
    clearTimeout(timer)
    if (cancel) signal.removeEventListener("abort", cancel)
    worker?.terminate()
  }
}
