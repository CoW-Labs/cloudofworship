import { useOnline } from "@vueuse/core"
import useLocalMediaStorage from "~/composables/useLocalMediaStorage"
import useUploadImage from "~/composables/useUploadImage"
import useUploadFile from "~/composables/useUploadFile"
import useBackgroundUploadState, {
  type BackgroundFileKind,
} from "~/composables/useBackgroundUploadState"
import { useAppStore } from "~/store/app"
import type { Slide } from "~/types"
import { mediaCloudFailureReason } from "~/utils/mediaCloudSync"

export type BackgroundUploadEvent = {
  slideId: string
  key: string
  localUrl?: string
}

export default function useBackgroundUpload() {
  const localMedia = useLocalMediaStorage()
  const online = useApiSync()
  const { isGuest } = useGuestMode()
  const toast = useToast()
  const uploadState = useBackgroundUploadState()
  const appStore = useAppStore()

  const notifyCloudFailure = (
    reason: ReturnType<typeof mediaCloudFailureReason>,
    kind: BackgroundFileKind
  ) => {
    if (reason === "quota") {
      const { isTeamsPlan } = useSubscription()
      toast.add({
        title: isTeamsPlan.value
          ? "Cloud storage full"
          : "Free cloud storage full",
        description: isTeamsPlan.value
          ? `This ${kind} will only be available on this device until you free up cloud storage.`
          : `This ${kind} will only be available on this device. ${STORAGE_UPSELL}`,
        icon: "i-bx-cloud",
        color: "amber",
      })
      return
    }
    if (reason === "unsupported") {
      toast.add({
        title: "The cloud can't take this file type",
        description: `This ${kind} works here, but other devices won't see it. Try a ${kind === "video" ? "MP4" : "JPG or PNG"} instead.`,
        icon: "i-bx-cloud",
        color: "amber",
      })
      return
    }
    toast.add({
      title: reason === "offline" ? "You're offline" : "Saved on this device only",
      description:
        reason === "offline"
          ? `This ${kind} is safe here. Retry from the slide once you're back online.`
          : `We couldn't upload this ${kind}, so other devices won't see it yet.`,
      icon: reason === "offline" ? "i-bx-wifi-off" : "i-bx-cloud",
      color: "amber",
    })
  }

  const updateSlideBackground = (event: BackgroundUploadEvent) =>
    useGlobalEmit(appWideActions.backgroundUploadUpdated, event)

  const reportCloudFailure = (
    slideId: string,
    key: string,
    kind: BackgroundFileKind,
    reason: ReturnType<typeof mediaCloudFailureReason>
  ) => {
    uploadState.failUpload(slideId, key, reason)
    const current = uploadState.backgroundUploadFor(appStore.activeSlidesById.get(slideId))
    if (current?.key === key) notifyCloudFailure(reason, kind)
  }

  /**
   * Sends one stored background to the cloud and records how it went, here and
   * in the slide's status. Used for the first upload and for Retry.
   */
  const uploadToCloud = async (args: {
    slideId: string
    key: string
    kind: BackgroundFileKind
    blob: Blob
    name?: string
    source: string
    startedAt: number
  }): Promise<"uploaded" | "failed"> => {
    const { slideId, key, kind, blob, name, source, startedAt } = args

    if (!online.value) {
      await localMedia.setCloudSyncState(key, {
        groupId: key,
        status: "local-only",
        reason: "offline",
      })
      // A guest's media is meant to stay on the device until they sign up:
      // not a failure, and nothing to warn about.
      if (isGuest.value) return "failed"
      reportCloudFailure(slideId, key, kind, "offline")
      usePosthogCapture("BACKGROUND_UPLOAD_FAILED", {
        kind,
        source,
        reason: "offline",
      })
      return "failed"
    }

    try {
      const options = {
        name,
        onProgress: (fraction: number) =>
          uploadState.setProgress(slideId, key, fraction),
      }
      const uploaded =
        kind === "image"
          ? await useUploadImage(blob, options)
          : await useUploadFile(blob, options)
      await localMedia.setCloudSyncState(key, {
        groupId: key,
        status: "uploaded",
        remoteUrl: uploaded.file.url,
      })
      updateSlideBackground({ slideId, key })
      uploadState.finishUpload(slideId, key)
      noteCloudUpload()
      usePosthogCapture("BACKGROUND_UPLOAD_COMPLETED", {
        kind,
        source,
        durationMs: Date.now() - startedAt,
      })
      return "uploaded"
    } catch (error) {
      const reason = mediaCloudFailureReason(error)
      await localMedia.setCloudSyncState(key, {
        groupId: key,
        status: "failed",
        reason,
        error,
      })
      console.warn(`Background ${kind} cloud upload failed:`, error)
      reportCloudFailure(slideId, key, kind, reason)
      usePosthogCapture("BACKGROUND_UPLOAD_FAILED", { kind, source, reason })
      return "failed"
    }
  }

  const addBackgroundFile = async (
    file: File,
    slide: Slide,
    kind: BackgroundFileKind,
    source: "panel" | "preview-drop" = "panel"
  ) => {
    const slideId = slide.id
    const key = `/custom-${kind}-bg-${useID(6)}.${file.type?.split("/")?.[1]}`
    const startedAt = Date.now()

    const previewUrl = URL.createObjectURL(file)
    uploadState.beginUpload(slide, key, kind, previewUrl)
    usePosthogCapture("BACKGROUND_UPLOAD_STARTED", { kind, source })

    // What goes to the cloud: the compressed copy for an image.
    let blob: Blob = file
    try {
      if (kind === "image") {
        try {
          const compressed = await useCompressedImage(file)
          blob =
            compressed instanceof File
              ? compressed
              : new File([compressed], file.name, {
                  type: compressed.type || file.type,
                  lastModified: file.lastModified,
                })
        } catch (error) {
          // The original is still a fine background.
          console.warn("Background image compression failed:", error)
        }
      }

      await localMedia.saveBlob({
        key,
        groupId: key,
        category: "background",
        kind,
        blob,
        mimeType: blob.type || file.type,
        originalName: file.name,
        recoverable: false,
        userInitiated: true,
      })
      // Commit the stored copy even if the operator is editing another slide.
      // The schedule checks that this file is still the latest choice.
      const durableUrl = await localMedia.getPlaybackUrl(key)
      if (!durableUrl) throw new Error(`The saved ${kind} could not be opened.`)
      updateSlideBackground({ slideId, key, localUrl: durableUrl })
    } catch (error) {
      console.error(`Failed to add background ${kind}:`, error)
      uploadState.finishUpload(slideId, key)
      usePosthogCapture("BACKGROUND_UPLOAD_FAILED", {
        kind,
        source,
        reason: "save-failed",
      })
      toast.add({
        title: `Failed to add background ${kind}`,
        icon: "i-bx-error",
        color: "red",
      })
      return
    } finally {
      uploadState.clearPreview(slideId, key)
      URL.revokeObjectURL(previewUrl)
    }

    await uploadToCloud({
      slideId,
      key,
      kind,
      blob: kind === "image" ? blob : file,
      name: file.name,
      source,
      startedAt,
    })
  }

  /**
   * Sends a background that stayed behind to the cloud again, from the copy
   * saved on this device. Only the device that added the file has it.
   */
  const retryBackgroundUpload = async (
    slideId: string
  ): Promise<"uploaded" | "failed" | "no-file"> => {
    const status = uploadState.backgroundUploadFor(appStore.activeSlidesById.get(slideId))
    if (!status || status.state !== "failed") return "no-file"
    const { key, kind } = status

    const url = await localMedia.getPlaybackUrl(key)
    if (!url) return "no-file"
    let blob: Blob
    const row = await useIndexedDB().localMediaFiles.get(key)
    try {
      const response = await fetch(url)
      if (!response.ok) return "no-file"
      const bytes = await response.blob()
      // A Tauri asset:// read can come back untyped, which would push a PNG off
      // the direct upload path.
      blob =
        bytes.type || !row?.mimeType
          ? bytes
          : new Blob([bytes], { type: row.mimeType })
    } catch {
      return "no-file"
    }

    const latest = appStore.activeSlidesById.get(slideId)
    if (!latest || !uploadState.resumeUpload(latest, key)) return "no-file"
    return uploadToCloud({
      slideId,
      key,
      kind,
      blob,
      name: row?.originalName,
      source: "retry",
      startedAt: Date.now(),
    })
  }

  return { addBackgroundFile, retryBackgroundUpload, notifyCloudFailure }
}
