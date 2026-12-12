import { reactive } from "vue"
import type { MediaCloudSyncReason, Slide } from "~/types"
import { backgroundTypes } from "~/utils/constants"

export type BackgroundFileKind = "image" | "video"

type BackgroundPreview = { url: string; previous: string }

type BackgroundUploadStatus = {
  state: "uploading" | "failed"
  key: string
  kind: BackgroundFileKind
  progress: number
  reason?: MediaCloudSyncReason
  preview?: BackgroundPreview
}

// Local to this device. Temporary URLs belong to the preview only, never to
// the slide that goes to the repository, undo history or live output.
const states = reactive(new Map<string, BackgroundUploadStatus>())

export const slideBackgroundKey = (slide: Slide) =>
  slide.backgroundType === backgroundTypes.video
    ? slide.backgroundVideoKey
    : slide.backgroundImageKey

const backgroundIdentity = (slide: Slide) =>
  JSON.stringify([
    slide.backgroundType,
    slideBackgroundKey(slide) || slide.background,
    !!slide.slideStyle?.transparentBackground,
  ])

const withFileBackground = (
  slide: Slide,
  kind: BackgroundFileKind,
  url: string,
  key: string
): Slide => ({
  ...slide,
  backgroundType: backgroundTypes[kind],
  background: url,
  backgroundImageKey: kind === "image" ? key : null,
  backgroundVideoKey: kind === "video" ? key : null,
  slideStyle: slide.slideStyle?.transparentBackground
    ? { ...slide.slideStyle, transparentBackground: false }
    : slide.slideStyle,
})

export default function useBackgroundUploadState() {
  const backgroundUploadFor = (slide?: Slide | null) => {
    if (!slide) return null
    const current = states.get(slide.id)
    if (!current) return null
    const applies = current.preview
      ? current.preview.previous === backgroundIdentity(slide)
      : current.key === slideBackgroundKey(slide)
    return applies ? current : null
  }

  const beginUpload = (slide: Slide, key: string, kind: BackgroundFileKind, url: string) => {
    states.set(slide.id, {
      state: "uploading",
      key,
      kind,
      progress: 0,
      preview: { url, previous: backgroundIdentity(slide) },
    })
  }

  const commitPreview = (slide: Slide, key: string, url: string) => {
    const current = backgroundUploadFor(slide)
    return current?.key === key && current.preview
      ? withFileBackground(slide, current.kind, url, key)
      : null
  }

  const clearPreview = (slideId: string, key: string) => {
    const current = states.get(slideId)
    if (current?.key === key) delete current.preview
  }

  const cancelPreview = (slideId: string) => {
    if (states.get(slideId)?.preview) states.delete(slideId)
  }

  const resumeUpload = (slide: Slide, key: string) => {
    const current = backgroundUploadFor(slide)
    if (current?.key !== key || current.state !== "failed") return false
    current.state = "uploading"
    current.progress = 0
    delete current.reason
    return true
  }

  const setProgress = (slideId: string, key: string, fraction: number) => {
    const current = states.get(slideId)
    if (current?.key !== key || current.state !== "uploading") return
    if (!Number.isFinite(fraction)) return
    const next = Math.min(1, Math.max(0, fraction))
    if (Math.round(next * 100) <= Math.round(current.progress * 100)) return
    current.progress = next
  }

  const failUpload = (slideId: string, key: string, reason: MediaCloudSyncReason) => {
    const current = states.get(slideId)
    if (current?.key !== key) return
    current.state = "failed"
    current.reason = reason
  }

  const finishUpload = (slideId: string, key: string) => {
    if (states.get(slideId)?.key === key) states.delete(slideId)
  }

  const withBackgroundPreview = (slide: Slide) => {
    const current = backgroundUploadFor(slide)
    return current?.preview
      ? withFileBackground(slide, current.kind, current.preview.url, current.key)
      : slide
  }

  return {
    beginUpload,
    commitPreview,
    clearPreview,
    cancelPreview,
    resumeUpload,
    setProgress,
    failUpload,
    finishUpload,
    backgroundUploadFor,
    withBackgroundPreview,
  }
}
