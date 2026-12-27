import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { splitVerseByLines } from "~/composables/useHymn"
import { safeDBOperation } from "~/composables/useIndexedDB"
import type {
  Slide,
  Scripture,
  Hymn,
  Song,
  Countdown,
  ExtendedFileT,
  PresentationObject,
  TimeSlideData,
  InterludeSlideData,
} from "~/types"
import { withInterludeData } from "~/utils/interlude/slide"
import { withCameraData, type CameraSettings } from "~/utils/camera"
import { tabSessionId } from "./useRealtimeSlides"
import { mediaCloudFailureReason } from "~/utils/mediaCloudSync"
import { adoptServerIdentity } from "~/utils/slideRev"
import {
  isSessionMediaUrl,
  toTransportSafeSlide,
  withCloudSyncRecords,
} from "~/utils/mediaTransport"
import {
  broadcastPendingSlides,
  markUploading,
  reportUploadProgress,
  settlePendingSlides,
} from "~/composables/usePendingSlideUpload"

/**
 * Composable for creating different types of slides
 * Handles Bible, Hymn, Song, Media, Countdown, and Text slides
 */
/**
 * Slides whose own background flow (media upload or presentation pages, then
 * the server create) is still running. The generic offline-slide upload skips
 * them: sent early, a slide reaches the server without its media URLs and the
 * flow's own create then lands as a duplicate.
 */
export const slidesCreatingInBackground = new Set<string>()

/**
 * Slides the operator deleted while their background flow was still running.
 * Such a slide has no server `_id` yet, so the delete has nothing to send, and
 * the flow's create used to land afterwards and bring the slide back. The flow
 * skips these, or deletes its server copy if the create was already in flight.
 * Undo takes a slide back out of here (see PreviewContent.putBackSlides).
 */
export const slidesDeletedWhileCreating = new Set<string>()

/**
 * One AbortController per slide whose files are uploading, so deleting the
 * slide stops the upload instead of letting it finish into storage nobody uses.
 */
const uploadAborters = new Map<string, AbortController>()

/** Stops the cloud upload of a slide that is being deleted. No-op otherwise. */
export const abortSlideUpload = (slideId: string) => {
  uploadAborters.get(slideId)?.abort()
  uploadAborters.delete(slideId)
}

/** Deletes the server copy of a slide the operator removed mid-create. */
const discardCreatedSlide = async (created: Slide) => {
  if (!created._id) return
  const appStore = useAppStore()
  if (created.scheduleId !== appStore.currentState.activeSchedule?._id) return
  await useSlides().deleteSlide(created)
}

export default function useSlideCreation() {
  const appStore = useAppStore()
  // A guest's media stays on the device until they sign up (useGuestMigration).
  const { isGuest } = useGuestMode()
  const authStore = useAuthStore()
  const toast = useToast()
  const { overlaySettings } = useOverlaySettings()
  const { saveSlideOnline, republishLiveSlide } = useSlides()
  const { saveSong, saveSlide: saveSlideToLibrary, getLibraryItem } = useLibrary()
  const localMedia = useLocalMediaStorage()
  const {
    beginLocalSave,
    setLocalSaveProgress,
    completeLocalSave,
    failLocalSave,
  } = useMediaDownloadProgress()

  // ─────────────────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Pre-populate a slide with default settings from the store.
   */
  const preSlideCreation = (): Slide => {
    const tempSlide: Slide = {
      id: useObjectID(),
      index: appStore.activeSlides.length,
      name: "Untitled",
      type: slideTypes.text,
      layout: slideLayoutTypes.full_text,
      contents: [],
      userId: authStore.user?._id as string,
      churchId: authStore?.user?.churchId as string,
      ...(appStore.currentState.settings.defaultBackground?.default && {
        backgroundType:
          appStore.currentState.settings.defaultBackground.default?.backgroundType,
        background:
          appStore.currentState.settings.defaultBackground.default?.background,
        backgroundVideoKey:
          appStore.currentState.settings.defaultBackground.default?.backgroundVideoKey,
        backgroundImageKey:
          appStore.currentState.settings.defaultBackground.default?.backgroundImageKey,
      }),
      scheduleId: appStore.currentState.activeSchedule?._id as string,
      slideStyle: {
        alignment: appStore.currentState.settings.slideStyles.alignment,
        fontSizePercent: appStore.currentState.settings.slideStyles.fontSizePercent,
        font: appStore.currentState.settings.defaultFont,
        isMediaMuted: true,
        isMediaPlaying: false,
        lettercase: appStore.currentState.settings.slideStyles.lettercase,
        // Never leave this unset — with no lineSpacing the rendered slide gets
        // no line-spacing class and long content (scripture especially) draws
        // with overlapping lines.
        lineSpacing:
          appStore.currentState.settings.slideStyles.lineSpacing ||
          lineSpacingTypes.normal,
        textOutlined: appStore.currentState.settings.slideStyles.textOutlined,
        textBold: appStore.currentState.settings.slideStyles.textBold,
        textLinesBackground:
          appStore.currentState.settings.slideStyles.textLinesBackground,
        backgroundFillType: appStore.currentState.settings.slideStyles.backgroundFillType,
        // Only song, setlist and hymn slides read this (SlideContentByLayout).
        autoFitLines: appStore.currentState.settings.slideStyles.autoFitLines,
      },
    }
    return tempSlide
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Slide creators
  // ─────────────────────────────────────────────────────────────────────────

  const createTextSlide = (opts?: { silent?: boolean }): Slide => {
    const tempSlide = { ...preSlideCreation() }
    // Text-slide typography is stored in its TipTap HTML. Do not seed it with
    // global typography, otherwise global alignment/case/font/weight settings
    // override the formatting chosen in the text toolbar.
    tempSlide.slideStyle = {
      isMediaMuted: tempSlide.slideStyle?.isMediaMuted,
      isMediaPlaying: tempSlide.slideStyle?.isMediaPlaying,
      backgroundFillType: tempSlide.slideStyle?.backgroundFillType,
    }
    const textBackground = useResolvedDefaultBackground("text")
    tempSlide.background = textBackground.background
    tempSlide.backgroundVideoKey = textBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = textBackground.backgroundImageKey
    tempSlide.backgroundType = textBackground.backgroundType
    tempSlide.id = useObjectID()
    if (!opts?.silent) usePosthogCapture("NEW_TEXT_SLIDE_CREATED")
    return tempSlide
  }

  const duplicateSlide = (slideToDuplicate?: Slide): Slide | null => {
    if (!slideToDuplicate) return null
    const tempSlide = { ...slideToDuplicate }
    delete tempSlide._id
    // The copy has no upload of its own running, whatever the original is doing.
    delete tempSlide.pendingUpload
    tempSlide.id = useObjectID()
    // An interlude's data carries its own id, so the copy gets a fresh one.
    if (tempSlide.type === slideTypes.interlude && tempSlide.data) {
      tempSlide.data = { ...(tempSlide.data as InterludeSlideData), id: useID() }
    }
    usePosthogCapture("SLIDE_DUPLICATED")
    return tempSlide
  }

  const duplicateSlideAsOverlay = (slideToDuplicate?: Slide): Slide | null => {
    const isCompatibleTextSlide =
      slideToDuplicate?.type === slideTypes.text &&
      [slideLayoutTypes.full_text, slideLayoutTypes.heading_sub].includes(
        slideToDuplicate.layout
      )
    const isTimeSlide = slideToDuplicate?.type === slideTypes.time

    if (!slideToDuplicate || (!isCompatibleTextSlide && !isTimeSlide)) {
      return null
    }

    const duplicatedData = isTimeSlide
      ? { ...(slideToDuplicate.data as TimeSlideData), id: useID() }
      : slideToDuplicate.data

    const tempSlide: Slide = {
      ...slideToDuplicate,
      id: useObjectID(),
      index: appStore.activeSlides.length,
      name: `${slideToDuplicate.name || (isTimeSlide ? "Live Time" : "Text")}`,
      slideMode: "overlay",
      contents: [...slideToDuplicate.contents],
      data: duplicatedData,
      slideStyle: {
        ...slideToDuplicate.slideStyle,
        overlayPlacement: overlaySettings.value.position,
        overlayScale: overlaySettings.value.scale,
      },
    }

    if (isTimeSlide) {
      tempSlide.contents = useSlideContent(
        tempSlide,
        duplicatedData as TimeSlideData
      )
    }

    delete tempSlide._id
    usePosthogCapture("SLIDE_DUPLICATED_AS_OVERLAY", {
      sourceType: slideToDuplicate.type,
    })
    return tempSlide
  }

  const createBibleSlide = (
    scripture: Scripture,
    options?: { fromWholeBibleSearch?: boolean; source?: "pillar" }
  ): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.bible
    tempSlide.type = slideTypes.bible
    const bibleBackground = useResolvedDefaultBackground("bible")
    tempSlide.background = bibleBackground.background
    tempSlide.backgroundVideoKey = bibleBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = bibleBackground.backgroundImageKey
    tempSlide.backgroundType = bibleBackground.backgroundType
    tempSlide.title = scripture?.label
    tempSlide.name = useSlideName(tempSlide)
    const fontSize = useScreenFontSize(scripture?.content as string)
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: Number(fontSize),
      font: appStore.currentState.settings.defaultFont,
      // Bible-only default, set in Bible Slide Settings. Seeded per slide so an
      // existing slide keeps its theme when the default later changes.
      theme: appStore.currentState.settings.slideStyles.theme || "default",
    }
    tempSlide.contents = useSlideContent(tempSlide, scripture)
    usePosthogCapture("NEW_BIBLE_SLIDE_CREATED", options?.source ? { source: options.source } : undefined)
    return tempSlide
  }

  const createHymnSlide = (hymn: Hymn, opts?: { silent?: boolean }): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.bible
    tempSlide.type = slideTypes.hymn
    const hymnBackground = useResolvedDefaultBackground("hymn")
    tempSlide.background = hymnBackground.background
    tempSlide.backgroundVideoKey = hymnBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = hymnBackground.backgroundImageKey
    tempSlide.backgroundType = hymnBackground.backgroundType
    tempSlide.songId = hymn.number
    tempSlide.hasChorus = hymn.chorus === "false" ? false : !!hymn.chorus
    tempSlide.title = "Verse 1"
    tempSlide.hymnVerseIndex = 0
    tempSlide.name = useSlideName(tempSlide)
    const rawHymnVerse = hymn.verses?.[0]?.trim() ?? ""
    const linesPerSlide = appStore.currentState.settings.slideStyles.linesPerSlide
    const hymnChunks = splitVerseByLines(rawHymnVerse, linesPerSlide)
    const currentHymnVerse = hymnChunks[0] ?? ""
    tempSlide.hymnSubVerseIndex = 0
    tempSlide.hymnSubVerseTotal = hymnChunks.length
    const fontSize = useScreenFontSize(currentHymnVerse)
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: Number(fontSize),
      font: appStore.currentState.settings.defaultFont,
      ...(linesPerSlide !== undefined && { linesPerSlide }),
    }
    tempSlide.contents = useSlideContent(tempSlide, hymn, currentHymnVerse)
    tempSlide.layout = appStore.currentState.settings.songAndHymnLabelsVisibility
      ? slideLayoutTypes.bible
      : slideLayoutTypes.full_text
    tempSlide.name = useSlideName(tempSlide)
    if (!opts?.silent) usePosthogCapture("NEW_HYMN_SLIDE_CREATED")
    return tempSlide
  }

  const createSongSlide = (song: Song, source?: "pillar"): Slide => {
    const slide = buildSongSlide(song)
    usePosthogCapture("NEW_SONG_SLIDE_CREATED", source ? { source } : undefined)
    return slide
  }

  /**
   * One slide per page of a song, as createSongSlide would show them, for
   * previews (Pillar). Builds only: nothing is saved, added to the schedule or
   * counted as a created slide. `song` must already be split into verses
   * (useSong).
   */
  const buildSongSlidePages = (song: Song): Slide[] => {
    const base = buildSongSlide(song)
    return (song.verses ?? []).map((verse, i) => ({
      ...base,
      id: `${base.id}-page-${i}`,
      contents: useSlideContent(base, song, verse?.trim() ?? ""),
    }))
  }

  /** Builds a song slide without recording it as created. */
  function buildSongSlide(song: Song): Slide {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.bible
    tempSlide.type = slideTypes.song
    const songBackground = useResolvedDefaultBackground("hymn")
    tempSlide.background = songBackground.background
    tempSlide.backgroundVideoKey = songBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = songBackground.backgroundImageKey
    tempSlide.backgroundType = songBackground.backgroundType
    tempSlide.songId = song._id || song.id
    tempSlide.title = "Verse 1"
    const currentSongVerse = song.verses?.[0]?.trim() ?? ""
    const fontSize = useScreenFontSize(currentSongVerse as string)
    // Stamped at creation like hymns and setlists, so this slide keeps its
    // own chunking when the app-wide default changes later.
    const linesPerSlide = appStore.currentState.settings.slideStyles.linesPerSlide
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: Number(fontSize),
      font: appStore.currentState.settings.defaultFont,
      ...(linesPerSlide !== undefined && { linesPerSlide }),
    }
    tempSlide.data = song
    tempSlide.contents = useSlideContent(tempSlide, song, currentSongVerse)
    tempSlide.layout = appStore.currentState.settings.songAndHymnLabelsVisibility
      ? slideLayoutTypes.bible
      : slideLayoutTypes.full_text
    tempSlide.name = useSlideName(tempSlide)
    return tempSlide
  }

  const createSongSetlistSlide = async (song?: Song): Promise<Slide> => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = appStore.currentState.settings.songAndHymnLabelsVisibility
      ? slideLayoutTypes.bible
      : slideLayoutTypes.full_text
    tempSlide.type = slideTypes.songSetlist
    const setlistBackground = useResolvedDefaultBackground("hymn")
    tempSlide.background = setlistBackground.background
    tempSlide.backgroundVideoKey = setlistBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = setlistBackground.backgroundImageKey
    tempSlide.backgroundType = setlistBackground.backgroundType
    tempSlide.title = "Song Setlist"
    // Stamped at creation, the way createHymnSlide does it: without it the
    // setlist rides whatever the app-wide default happens to be at the moment
    // a song is added, so a default changed elsewhere re-chunks the setlist.
    const linesPerSlide = appStore.currentState.settings.slideStyles.linesPerSlide
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      ...(linesPerSlide !== undefined && { linesPerSlide }),
    }
    tempSlide.data = {
      songs: [],
      activeSongIndex: 0,
    }
    tempSlide.contents = ["", "<p class=\"song-content\">Add songs to this setlist</p>"]
    tempSlide.name = useSlideName(tempSlide)

    if (song) {
      const { appendSongToSetlist } = useSongSetlist()
      const slideWithSong = await appendSongToSetlist(tempSlide, song)
      if (slideWithSong) {
        usePosthogCapture("NEW_SONG_SETLIST_SLIDE_CREATED")
        return slideWithSong
      }
    }

    usePosthogCapture("NEW_SONG_SETLIST_SLIDE_CREATED")
    return tempSlide
  }

  /**
   * Build a single media slide object from a file.
   * Returns immediately with a local Blob URL — no uploads happen here.
   * Side-effect: streams the raw Blob to the platform media store so the slide
   * can be rendered after a page reload (temporary blob: URLs are session-scoped).
   */
  const createMediaSlide = (
    file: ExtendedFileT & { isExternal?: boolean },
    options?: { oneOfManySlides: boolean }
  ): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.empty
    tempSlide.type = slideTypes.media

    const randomImage =
      "https://images.unsplash.com/photo-1515162305285-0293e4767cc2?q=80&w=1740"

    if (file.isExternal) {
      // ── External video (YouTube / Vimeo) ──────────────────────────────────
      const externalVideo: any = {
        url: file.url,
        type: file.type,
        thumbnail: (file as any).thumbnail,
        name: file.name,
      }
      tempSlide.backgroundType = "video"
      tempSlide.background = randomImage
      tempSlide.backgroundVideoKey = null
      tempSlide.backgroundImageKey = null
      tempSlide.data = externalVideo
      tempSlide.name = file.name || `${file.type} Video`

      safeDBOperation((db) => db.media.put({
        id: tempSlide.id,
        content: { type: file.type },
        data: externalVideo,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }))
    } else {
      // ── Regular file (image / video / audio) ─────────────────────────────
      tempSlide.backgroundType = file.type === "audio" ? "image" : file.type
      tempSlide.background = file.type === "audio" ? randomImage : file.url
      // Uploaded media has no preset background video. Its own bytes are
      // rehydrated by slide.id (not backgroundVideoKey), so
      // inheriting the church default preset key here only mis-tags the slide
      // and lets retrieveSlidesOnline overwrite it with an unrelated preset.
      tempSlide.backgroundVideoKey = null
      tempSlide.backgroundImageKey = null
      tempSlide.data = file
      tempSlide.name = useSlideName(tempSlide)

      // Multi-file creation compresses images first and persists the final
      // bytes as one coordinated background step below.
      if (file.blob && !options?.oneOfManySlides) {
        const sourceBlob = file.blob
        beginLocalSave(tempSlide.id)
        void (async () => {
          const finalBlob =
            file.type === "image"
              ? await useCompressedImage(sourceBlob)
              : sourceBlob
          await localMedia.saveBlob({
            key: tempSlide.id,
            groupId: tempSlide.id,
            category: "slide",
            kind:
              file.type === "audio"
                ? "audio"
                : file.type === "video"
                ? "video"
                : "image",
            blob: finalBlob,
            mimeType: finalBlob.type,
            originalName: file.name,
            recoverable: false,
            userInitiated: true,
            onProgress: (fraction) =>
              setLocalSaveProgress(tempSlide.id, fraction),
          })
          const url = await localMedia.getPlaybackUrl(tempSlide.id)
          if (url && tempSlide.data) {
            ;(tempSlide.data as ExtendedFileT).url = url
            if (file.type !== "audio") tempSlide.background = url
          }
          completeLocalSave(tempSlide.id)
          republishLiveSlide(tempSlide.id)
          delete file.blob
        })()
          .catch((error) => {
            failLocalSave(tempSlide.id, error)
            console.error("Failed to persist local media:", error)
            useToast().add({
              title: "Media was not saved locally",
              description:
                "The preview remains available for this session. Retry after freeing storage or remove the slide.",
              icon: "i-bx-error",
              color: "red",
            })
          })
      }
    }

    usePosthogCapture("NEW_MEDIA_SLIDE_CREATED", {
      file_type: (tempSlide.data as any)?.type ?? file.type,
    })

    return tempSlide
  }

  /**
   * Create multiple media slides from a files array.
   *
   * ┌─────────────────────────────────────────────────────────┐
   * │  Step 1 (sync)   Build slide objects with local Blob    │
   * │                  URLs → returned immediately so the     │
   * │                  current user sees them right away.     │
   * ├─────────────────────────────────────────────────────────┤
   * │  Step 2 (async,  a. Compress image blobs (>500KB).      │
   * │  background)     b. Save compressed bytes locally      │
   * │                     (both plans).                       │
   * │                  c. Upload compressed blobs to cloud    │
   * │                     (Teams plan only).                  │
   * │                  d. Patch slides with hosted URLs.      │
   * │                  e. POST all slides to the backend      │
   * │                     via batchCreateSlides.              │
   * │                  f. Emit batch-create-slides via        │
   * │                     WebSocket so other clients sync.    │
   * └─────────────────────────────────────────────────────────┘
   *
   * NOTE: The caller (PreviewContent.vue) must NOT emit its own
   * socket event for these slides — the background step handles it.
   */
  const createMultipleMediaSlides = (files: ExtendedFileT[]): Slide[] => {
    useGlobalEmit(appWideActions.appLoading, true)

    // ── Step 1 — build local slide objects synchronously ──────────────────
    // Capture blob references for compression, local persistence, and upload.
    const capturedBlobs: Array<Blob | null> = files.map((file) =>
      file.blob instanceof Blob ? file.blob : null
    )

    const newSlides: Slide[] = files.map((file) =>
      createMediaSlide(file, { oneOfManySlides: true })
    )

    useGlobalEmit(appWideActions.appLoading, false)

    newSlides.forEach((slide) => slidesCreatingInBackground.add(slide.id))

    // Files that have to reach the cloud make a pending slide: teammates get it
    // now, with a progress bar, instead of after the upload. External video
    // (YouTube, Vimeo) has nothing to upload and is shared once it is saved.
    // A video with the cloud-upload setting off has nothing to upload either,
    // so it skips the "Uploading" state entirely instead of sitting in it
    // until the whole background flow settles.
    const uploadVideosToCloud =
      appStore.currentState.settings.uploadVideosToCloud !== false
    const pendingSlides = newSlides.filter((slide, index) => {
      const blob = capturedBlobs[index]
      if (!blob || (files[index] as any)?.isExternal) return false
      if (blob.type?.includes("video") && !uploadVideosToCloud) return false
      return true
    })
    const pendingIds = new Set(pendingSlides.map((slide) => slide.id))
    pendingSlides.forEach((slide) => {
      markUploading(slide)
      uploadAborters.set(slide.id, new AbortController())
    })

      // ── Step 2 — background: share → upload → server create → settle ──────
      ; (async () => {
        const startedAt = Date.now()
        const uploadedIds = new Set<string>()
        const serverById = new Map<string, Slide>()
        let failureReason: string | null = null
        if (pendingSlides.length) {
          void broadcastPendingSlides(pendingSlides)
          usePosthogCapture("SLIDE_UPLOAD_STARTED", {
            slideType: slideTypes.media,
            count: pendingSlides.length,
          })
        }
        try {
          const { isTeamsPlan } = useSubscription()

          // 2a — Compress image blobs in the background (both plans).
          // useCompressedImage returns the original untouched for files <=500KB,
          // so small images skip the worker. This runs after the slides are
          // already on screen, so the user never waits on it.
          const compressedBlobs = await Promise.all(
            capturedBlobs.map(async (blob) => {
              if (!blob?.type?.includes("image")) return blob
              try {
                return await useCompressedImage(blob)
              } catch (err) {
                console.error("Background image compression failed", err)
                return blob
              }
            })
          )

          // 2b — Persist the final bytes before cloud upload or projection.
          // Large files are written sequentially to avoid competing 1 GB disk
          // streams and memory pressure.
          for (const [index, blob] of compressedBlobs.entries()) {
            const slide = newSlides[index]
            const file = files[index]
            if (!blob || !slide || !file || (file as any).isExternal) continue
            beginLocalSave(slide.id)
            try {
              await localMedia.saveBlob({
                key: slide.id,
                groupId: slide.id,
                category: "slide",
                kind: blob.type.includes("audio")
                  ? "audio"
                  : blob.type.includes("video")
                  ? "video"
                  : "image",
                blob,
                mimeType: blob.type,
                originalName: file.name,
                recoverable: false,
                userInitiated: true,
                onProgress: (fraction) =>
                  setLocalSaveProgress(slide.id, fraction),
              })
              const localUrl = await localMedia.getPlaybackUrl(slide.id)
              if (localUrl && slide.data) {
                ;(slide.data as ExtendedFileT).url = localUrl
                if (!blob.type.includes("audio")) slide.background = localUrl
              }
              completeLocalSave(slide.id)
              republishLiveSlide(slide.id)
              delete file.blob
            } catch (error) {
              failLocalSave(slide.id, error)
              throw error
            }
          }

          // 2c — Upload compressed image blobs to the cloud (every plan gets
          // durable cross-device storage up to its quota — 500 MB free, 10 GB
          // Teams — the server rejects with a quota error once exceeded).
          // Promise.all ensures batchCreateSlides never fires until every image
          // upload has finished.
          const remoteUrls = new Map<number, string>()
          let quotaExceeded = false
          // Videos are the heaviest thing a church can push to the cloud, so
          // they get their own opt-out (Settings → Storage). Off means the video
          // stays device-local; images and audio are unaffected.
          const uploadVideos = uploadVideosToCloud
          if (navigator.onLine && !isGuest.value) {
            const uploadPromises = files.map(async (file: ExtendedFileT, index: number) => {
              const blob = compressedBlobs[index]
              // Upload image and video files for durable, cross-device storage.
              // (Videos pass through compressedBlobs uncompressed, so the blob is
              // the original.) The local durable copy remains the playback
              // source on every device — the hosted URL is only a fetch fallback.
              // Audio and external files are still skipped.
              const isVideo = !!blob?.type?.includes("video")
              const isUploadable =
                !!blob &&
                (blob.type?.includes("image") ||
                  (isVideo && uploadVideos) ||
                  blob.type?.includes("audio"))
              if (isVideo && !uploadVideos) {
                failureReason = failureReason ?? "disabled"
                await localMedia.setCloudSyncState(newSlides[index]!.id, {
                  groupId: newSlides[index]!.id,
                  status: "local-only",
                  reason: "disabled",
                })
              }
              if (!isUploadable || !blob) return null
              try {
                // useUploadFile routes small images through the direct path and
                // videos (which exceed 5 MB / are media) through the presigned
                // multipart path. Pass the original filename so the server-side
                // record and multipart initiation carry a meaningful name.
                const slideId = newSlides[index]!.id
                const uploaded = await useUploadFile(blob, {
                  name: file.name,
                  signal: uploadAborters.get(slideId)?.signal,
                  onProgress: (fraction) => reportUploadProgress(slideId, fraction),
                })
                return { uploaded, index }
              } catch (err) {
                // Deleted while uploading: nothing to record, nothing to say.
                if ((err as Error)?.name === "AbortError") return null
                const storedSlide = newSlides[index]
                if (storedSlide) {
                  await localMedia.setCloudSyncState(storedSlide.id, {
                    groupId: storedSlide.id,
                    status: "failed",
                    reason: mediaCloudFailureReason(err),
                    error: err,
                  })
                }
                if (/quota|storage limit|storage full/i.test(String(err))) {
                  quotaExceeded = true
                } else {
                  failureReason = mediaCloudFailureReason(err)
                  console.error("Image upload failed for", file.name, err)
                }
                return null
              }
            })

            // Wait for ALL uploads to complete before proceeding to the batch call
            const results = await Promise.all(uploadPromises)

            // 2d — Record hosted URLs for the server copy. The active local
            // slides keep platform playback URLs.
            for (const res of results) {
              if (!res?.uploaded) continue
              remoteUrls.set(res.index, res.uploaded.file.url)
              uploadedIds.add(newSlides[res.index]!.id)
              const storedSlide = newSlides[res.index]
              if (storedSlide) {
                await localMedia.setCloudSyncState(storedSlide.id, {
                  groupId: storedSlide.id,
                  status: "uploaded",
                  remoteUrl: res.uploaded.file.url,
                })
              }
            }
          } else {
            // Offline: mark images as stranded so the reconnect sweep uploads
            // them, instead of leaving no trace that they never left the device.
            failureReason = "offline"
            for (const [index, blob] of compressedBlobs.entries()) {
              const storedSlide = newSlides[index]
              if (!storedSlide || !blob?.type?.includes("image")) continue
              await localMedia.setCloudSyncState(storedSlide.id, {
                groupId: storedSlide.id,
                status: "local-only",
                reason: "offline",
              })
            }
          }

          if (quotaExceeded) {
            failureReason = "quota"
            toast.add({
              title: isTeamsPlan.value
                ? "Cloud storage full"
                : "Free cloud storage full",
              description: isTeamsPlan.value
                ? "This media will only be available on this device until you free up cloud storage."
                : `This media will only be available on this device. ${STORAGE_UPSELL}`,
              icon: "i-bx-cloud",
              color: "amber",
            })
          }

          // 2e — POST all new slides to the backend with their final URLs
          const sanitizedSlides = newSlides.map((slide, index) => {
            const sanitizedSlide = { ...slide }
            const remoteUrl = remoteUrls.get(index)
            const file = files[index]
            if (sanitizedSlide.data && typeof sanitizedSlide.data === "object") {
              const sanitizedData = {
                ...(sanitizedSlide.data as unknown as Record<string, unknown>)
              }
              delete sanitizedData.blob
              if (!(file as any)?.isExternal && "url" in sanitizedData) {
                sanitizedData.url = remoteUrl || ""
              }
              sanitizedSlide.data = sanitizedData as unknown as typeof sanitizedSlide.data
            }
            if (
              !(file as any)?.isExternal &&
              (slide.data as any)?.type !== "audio"
            ) {
              sanitizedSlide.background = remoteUrl || ""
            }
            return sanitizedSlide
          })

          // A slide deleted while its media uploaded stays deleted.
          const slidesToCreate = await Promise.all(
            sanitizedSlides
              .filter((slide) => !slidesDeletedWhileCreating.has(slide.id))
              // So the saved slide remembers which files stayed behind.
              .map((slide) => withCloudSyncRecords(slide))
          )
          if (!slidesToCreate.length) return

          const { batchCreateSlides } = useSlides()
          const { inserted } = await batchCreateSlides(slidesToCreate)

          // Deleted while the create was in flight: remove the server copy.
          const deletedDuringCreate = inserted.filter((serverSlide) =>
            slidesDeletedWhileCreating.has(serverSlide.id)
          )
          await Promise.all(deletedDuringCreate.map(discardCreatedSlide))
          const kept = inserted.filter(
            (serverSlide) => !deletedDuringCreate.includes(serverSlide)
          )

          // Backfill _id and rev from the server response onto our local objects
          kept.forEach((serverSlide) => {
            const local = newSlides.find((s) => s.id === serverSlide.id)
            if (local) adoptServerIdentity(local, serverSlide)
            serverById.set(serverSlide.id, serverSlide)
          })

          // 2f — Broadcast to other clients only after server confirms creation.
          // Pending slides were shared up front and are settled in `finally`.
          const unshared = kept.filter((s) => !pendingIds.has(s.id))
          const socket = useNuxtApp().$socketio as any
          if (socket?.connected && unshared.length > 0) {
            socket.emit("batch-create-slides", {
              slides: unshared.map((s) => ({ ...s })),
              tabId: tabSessionId,
            })
          }
        } catch (err) {
          failureReason = failureReason ?? "save-failed"
          console.error("createMultipleMediaSlides background flow failed", err)
          toast.add({
            title: "Error saving media slides",
            icon: "i-bx-error",
            color: "red",
          })
        } finally {
          // 2g — Tell teammates how the upload ended: finished, or only on this
          // device. Runs before the in-flight markers go, so the offline sweep
          // cannot send a half-made copy meanwhile.
          try {
            await settlePendingSlides(
              pendingSlides.map((slide) => ({
                slideId: slide.id,
                deviceOnly: !uploadedIds.has(slide.id),
                serverSlide: serverById.get(slide.id),
              }))
            )
            if (pendingSlides.length) {
              const incomplete = pendingSlides.filter(
                (slide) => !uploadedIds.has(slide.id)
              ).length
              if (incomplete) {
                usePosthogCapture("SLIDE_UPLOAD_FAILED", {
                  slideType: slideTypes.media,
                  count: incomplete,
                  reason: failureReason ?? "upload-error",
                })
              }
              if (incomplete < pendingSlides.length) {
                noteCloudUpload()
                usePosthogCapture("SLIDE_UPLOAD_COMPLETED", {
                  slideType: slideTypes.media,
                  count: pendingSlides.length - incomplete,
                  durationMs: Date.now() - startedAt,
                })
              }
            }
          } finally {
            newSlides.forEach((slide) => {
              slidesCreatingInBackground.delete(slide.id)
              slidesDeletedWhileCreating.delete(slide.id)
              uploadAborters.delete(slide.id)
            })
          }
        }
      })()

    // Return slides immediately — caller adds them to the active slide list
    return newSlides
  }

  /**
   * Create a presentation slide from an array of rendered page images.
   *
   * ┌─────────────────────────────────────────────────────────┐
   * │  Step 1 (sync)   Build slide object → returned          │
   * │                  immediately with Blob image URLs.      │
   * ├─────────────────────────────────────────────────────────┤
   * │  Step 2 (async,  a. Persist each page in local storage  │
   * │  background)        (survives reload).                  │
   * │                  b. On Teams plan: upload each page to  │
   * │                     the cloud, replace Blob URLs with   │
   * │                     hosted URLs.                        │
   * │                  c. POST the slide to the backend via   │
   * │                     createSlide.                        │
   * │                  d. Emit create-slide via WebSocket.    │
   * └─────────────────────────────────────────────────────────┘
   *
   * NOTE: The caller must NOT emit its own socket event.
   *
   * `reuseHostedPages` is for a deck from the library: its pages are already in
   * the cloud, so they are kept on this device but not uploaded a second time.
   */
  const createPresentationSlide = (
    fileName: string,
    presentationObjects: PresentationObject[],
    options?: { reuseHostedPages?: boolean }
  ): Slide => {
    // ── Step 1 — build slide object synchronously ─────────────────────────
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.empty
    tempSlide.type = slideTypes.presentation
    tempSlide.name = fileName.replace(/\.[^/.]+$/, "") || "Presentation"
    tempSlide.presentationObjects = presentationObjects
    tempSlide.presentationPageIndex = 0
    tempSlide.backgroundType = "image"
    tempSlide.background = presentationObjects[0]?.imageUrl ?? ""
    tempSlide.backgroundVideoKey = null
    tempSlide.backgroundImageKey = null
    tempSlide.contents = []

    slidesCreatingInBackground.add(tempSlide.id)

    // A deck that has to be uploaded is shared with teammates now, as a pending
    // slide, and finished when its pages are in the cloud. A deck from the
    // library already lives there, so it is shared once it is saved.
    const isPending = !options?.reuseHostedPages
    if (isPending) {
      markUploading(tempSlide)
      uploadAborters.set(tempSlide.id, new AbortController())
    }
    const startedAt = Date.now()
    let allPagesUploaded = false
    let failureReason: string | null = null
    let createdOnServer: Slide | null = null

      // ── Step 2 — background ───────────────────────────────────────────────
      ; (async () => {
        const { isTeamsPlan } = useSubscription()
        const { createSlide } = useSlides()
        const nuxtApp = useNuxtApp()
        const socket = nuxtApp.$socketio as any

        if (isPending) {
          void broadcastPendingSlides([tempSlide])
          usePosthogCapture("SLIDE_UPLOAD_STARTED", {
            slideType: slideTypes.presentation,
            count: presentationObjects.length,
          })
        }

        beginLocalSave(tempSlide.id)
        let pagesProcessed = 0
        let localSaveFailed = false
        let quotaExceeded = false
        let cloudFailedPages = 0
        const remotePageUrls = new Map<number, string>()
        for (const obj of presentationObjects) {
          // Deleted while its pages uploaded: stop spending bandwidth on it.
          if (slidesDeletedWhileCreating.has(tempSlide.id)) break
          const hostedUrl =
            options?.reuseHostedPages &&
            /^https?:\/\//.test(obj.imageUrl ?? "") &&
            !isSessionMediaUrl(obj.imageUrl)
              ? obj.imageUrl
              : null
          try {
            const blobResponse = await fetch(obj.imageUrl)
            if (!blobResponse.ok) {
              throw new Error(`Page ${obj.page} fetch failed: ${blobResponse.status}`)
            }
            const blob = await blobResponse.blob()
            const mimeType = blob.type || "image/jpeg"
            const extension = mimeType === "image/png" ? "png" : "jpg"

            // 2a — Persist to the platform media store.
            await localMedia.saveBlob({
              key: `${tempSlide.id}-page-${obj.page}`,
              groupId: tempSlide.id,
              category: "presentation-page",
              kind: "image",
              blob,
              mimeType,
              originalName: `${fileName}-page-${obj.page}.${extension}`,
              recoverable: false,
              userInitiated: true,
              onProgress: (fraction) =>
                setLocalSaveProgress(tempSlide.id, fraction),
            })
            const localUrl = await localMedia.getPlaybackUrl(
              `${tempSlide.id}-page-${obj.page}`
            )
            if (localUrl) {
              obj.imageUrl = localUrl
              if (obj.page === 1) tempSlide.background = localUrl
            }

            // 2b — Upload to cloud (every plan, up to its storage quota — the
            // server rejects with a quota error once exceeded).
            if (hostedUrl) {
              remotePageUrls.set(obj.page, hostedUrl)
              await localMedia.setCloudSyncState(
                `${tempSlide.id}-page-${obj.page}`,
                { groupId: tempSlide.id, status: "uploaded", remoteUrl: hostedUrl }
              )
            } else if (navigator.onLine && !isGuest.value) {
              try {
                const uploaded = await useUploadImage(blob, {
                  signal: uploadAborters.get(tempSlide.id)?.signal,
                  onProgress: (fraction) =>
                    reportUploadProgress(
                      tempSlide.id,
                      (pagesProcessed + fraction) / presentationObjects.length
                    ),
                })
                remotePageUrls.set(obj.page, uploaded.file.url)
                await localMedia.setCloudSyncState(
                  `${tempSlide.id}-page-${obj.page}`,
                  {
                    groupId: tempSlide.id,
                    status: "uploaded",
                    remoteUrl: uploaded.file.url,
                  }
                )
              } catch (uploadErr) {
                // Deleted while uploading: the loop stops on its next turn.
                if ((uploadErr as Error)?.name === "AbortError") continue
                await localMedia.setCloudSyncState(
                  `${tempSlide.id}-page-${obj.page}`,
                  {
                    groupId: tempSlide.id,
                    status: "failed",
                    reason: mediaCloudFailureReason(uploadErr),
                    error: uploadErr,
                  }
                )
                if (/quota|storage limit|storage full/i.test(String(uploadErr))) {
                  quotaExceeded = true
                  failureReason = "quota"
                } else {
                  cloudFailedPages++
                  failureReason = mediaCloudFailureReason(uploadErr)
                  console.error(`Cloud upload failed for page ${obj.page}:`, uploadErr)
                }
              }
            } else {
              // Record the page as stranded rather than skipping it silently,
              // so the reconnect sweep knows to upload it later.
              cloudFailedPages++
              failureReason = "offline"
              await localMedia.setCloudSyncState(
                `${tempSlide.id}-page-${obj.page}`,
                { groupId: tempSlide.id, status: "local-only", reason: "offline" }
              )
            }
          } catch (err) {
            if (hostedUrl) {
              // The page is still safe in the cloud, so the deck is still
              // created; this device fetches the page when it is shown.
              remotePageUrls.set(obj.page, hostedUrl)
              console.warn(`Presentation page ${obj.page} kept in the cloud only:`, err)
            } else {
              localSaveFailed = true
              failureReason = "save-failed"
              console.error(`Failed to process presentation page ${obj.page}:`, err)
            }
          } finally {
            pagesProcessed++
          }
        }
        allPagesUploaded = presentationObjects.every((obj) =>
          remotePageUrls.has(obj.page)
        )
        if (localSaveFailed) {
          failLocalSave(
            tempSlide.id,
            "One or more presentation pages could not be saved locally."
          )
          return
        }
        completeLocalSave(tempSlide.id)
        republishLiveSlide(tempSlide.id)

        if (quotaExceeded) {
          toast.add({
            title: isTeamsPlan.value
              ? "Cloud storage full"
              : "Free cloud storage full",
            description: isTeamsPlan.value
              ? "This presentation will only be available on this device until you free up cloud storage."
              : `This presentation will only be available on this device. ${STORAGE_UPSELL}`,
            icon: "i-bx-cloud",
            color: "amber",
          })
        }

        // 2c — Create a transport-safe server copy. Local object URLs never
        // leave this document and each projection window resolves its own URL.
        const serverPresentationObjects = presentationObjects.map((obj) => ({
          ...obj,
          imageUrl: remotePageUrls.get(obj.page) || "",
        }))
        const serverSlide: Slide = await withCloudSyncRecords({
          ...tempSlide,
          presentationObjects: serverPresentationObjects,
          background: remotePageUrls.get(1) || "",
        })
        // Deleted while its pages uploaded: it stays deleted.
        if (slidesDeletedWhileCreating.has(tempSlide.id)) return

        let createdSlide: Slide | null = null
        try {
          createdSlide = await createSlide(serverSlide)
        } catch (err) {
          console.error("Failed to create presentation slide on server:", err)
        }

        if (!createdSlide) return

        // Deleted while the create was in flight: remove the server copy.
        if (slidesDeletedWhileCreating.has(tempSlide.id)) {
          await discardCreatedSlide(createdSlide)
          return
        }

        // Backfill the server-assigned _id and rev onto the local object
        adoptServerIdentity(tempSlide, createdSlide)
        createdOnServer = createdSlide

        // 2d — Notify other clients that this slide now exists. A pending slide
        // was shared up front and is settled below.
        if (!isPending && socket?.connected) {
          socket.emit("create-slide", { ...createdSlide, tabId: tabSessionId })
        }

        // 2e — Pages that didn't reach the cloud are only on this device.
        // Say so, and try again shortly; the reconnect sweep covers the rest.
        if (cloudFailedPages && !quotaExceeded) {
          const { retrySlideUploads } = useCloudUploadRetry()
          const retry = async (manual: boolean) => {
            const result = await retrySlideUploads(tempSlide.id, {
              force: manual,
            })
            if (manual && result.failed) {
              toast.add({
                title: "Some pages still didn't upload",
                description:
                  "They're safe on this device. We'll try again when the connection improves.",
                icon: "i-bx-cloud",
                color: "amber",
              })
            }
          }
          toast.add({
            title: `${cloudFailedPages} of ${presentationObjects.length} pages didn't upload`,
            description:
              "They show on this device, but not on other screens or for your team yet. We'll keep retrying in the background.",
            icon: "i-bx-cloud",
            color: "amber",
            timeout: 0,
            actions: [{ label: "Retry now", click: () => void retry(true) }],
          })
          if (navigator.onLine) setTimeout(() => void retry(false), 15_000)
        }
      })().finally(async () => {
        try {
          if (isPending) {
            // Tell teammates how the upload ended, before the in-flight marker
            // goes, so the offline sweep cannot send a half-made copy meanwhile.
            await settlePendingSlides([
              {
                slideId: tempSlide.id,
                deviceOnly: !allPagesUploaded,
                serverSlide: createdOnServer ?? undefined,
              },
            ])
            if (!slidesDeletedWhileCreating.has(tempSlide.id)) {
              if (allPagesUploaded) {
                noteCloudUpload()
                usePosthogCapture("SLIDE_UPLOAD_COMPLETED", {
                  slideType: slideTypes.presentation,
                  count: presentationObjects.length,
                  durationMs: Date.now() - startedAt,
                })
              } else {
                usePosthogCapture("SLIDE_UPLOAD_FAILED", {
                  slideType: slideTypes.presentation,
                  count: presentationObjects.length,
                  reason: failureReason ?? "upload-error",
                })
              }
            }
          }
        } catch (err) {
          console.warn("Could not settle the presentation upload:", err)
        } finally {
          slidesCreatingInBackground.delete(tempSlide.id)
          slidesDeletedWhileCreating.delete(tempSlide.id)
          uploadAborters.delete(tempSlide.id)
        }
      })

    usePosthogCapture("NEW_PRESENTATION_SLIDE_CREATED", {
      page_count: presentationObjects.length,
    })

    return tempSlide
  }

  const createCountdownSlide = (countdown: Countdown, opts?: { silent?: boolean }): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.countdown
    tempSlide.type = slideTypes.countdown
    const countdownBackground = useResolvedDefaultBackground("default")
    tempSlide.background = countdownBackground.background
    tempSlide.backgroundVideoKey = countdownBackground.backgroundVideoKey
    tempSlide.backgroundImageKey = countdownBackground.backgroundImageKey
    tempSlide.backgroundType = countdownBackground.backgroundType
    tempSlide.data = countdown
    tempSlide.name = `${countdown.time?.replace("00:", "")}`
    tempSlide.contents = useSlideContent(tempSlide, countdown)
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: 17.5,
      alignment: "center",
      font: appStore.currentState.settings.defaultFont,
    }
    if (!opts?.silent) usePosthogCapture("NEW_COUNTDOWN_SLIDE_CREATED")
    return tempSlide
  }

  const createTimeSlide = (label = ""): Slide => {
    const tempSlide = { ...preSlideCreation() }
    const timeData: TimeSlideData = { id: useID(), label }

    tempSlide.layout = slideLayoutTypes.time
    tempSlide.type = slideTypes.time
    tempSlide.slideMode = "slide"
    tempSlide.data = timeData
    tempSlide.name = "Live Time"
    tempSlide.contents = useSlideContent(tempSlide, timeData)
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: 17.5,
      alignment: "center",
      font: appStore.currentState.settings.defaultFont,
    }
    usePosthogCapture("NEW_TIME_SLIDE_CREATED")
    return tempSlide
  }

  const createInterludeSlide = (
    input: Omit<InterludeSlideData, "id">,
    opts?: { silent?: boolean }
  ): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.interlude
    tempSlide.type = slideTypes.interlude
    tempSlide.slideMode = "slide"
    // The interlude sets its own type, so global text effects stay off.
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      alignment: "center",
      textOutlined: false,
      textBold: false,
      textLinesBackground: false,
    }
    if (!opts?.silent) {
      usePosthogCapture("NEW_INTERLUDE_SLIDE_CREATED", {
        variant: input.variant,
      })
    }
    return withInterludeData(tempSlide, { id: useID(), ...input })
  }

  const createCameraSlide = (
    input: CameraSettings,
    options: { silent?: boolean } = {}
  ): Slide => {
    const tempSlide = { ...preSlideCreation() }
    tempSlide.layout = slideLayoutTypes.camera
    tempSlide.type = slideTypes.camera
    tempSlide.slideMode = "slide"
    if (!options.silent) {
      usePosthogCapture("NEW_CAMERA_SLIDE_CREATED", {
        fit: input.fit,
        mirror: input.mirror,
      })
    }
    return withCameraData(tempSlide, { id: useID(), ...input })
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Library
  // ─────────────────────────────────────────────────────────────────────────

  const saveSlideToLib = async (item: Slide): Promise<void> => {
    let tempItem = { ...item }
    let tempSong = { ...tempItem?.data } as Song

    if (tempItem.type === slideTypes.hymn) {
      const hymn = (await useHymn(tempItem.songId as string)) as Hymn
      const verses = [...hymn?.verses]
      if (hymn?.chorus !== "false") verses.splice(1, 0, hymn?.chorus)
      const lyrics = verses.join("\n")
      if (verses[0]) verses.push(verses[0])
      tempSong = {
        id: useID(),
        title: hymn?.title ?? "",
        artist: hymn?.author ?? "",
        lyrics: lyrics ?? "",
        createdBy: "me",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
    }

    tempItem.slideStyle = { ...tempItem?.slideStyle }
    tempItem.contents = [...tempItem?.contents]
    tempItem.data = { ...tempItem.data } as any

    if (tempItem.type === slideTypes.song || tempItem.type === slideTypes.hymn) {
      tempSong.verses = [...(tempSong?.verses ?? [])] as []
      await saveSong(tempSong)
    } else {
      delete (tempItem?.data as ExtendedFileT)?.blob
      // Pages shown from this device's cache are device URLs; the library copy
      // needs the hosted ones so it opens on every device. A page that has not
      // reached the cloud yet would be saved blank, so wait for it.
      if (tempItem.type === slideTypes.presentation) {
        tempItem = await toTransportSafeSlide(tempItem)
        const pages = tempItem.presentationObjects ?? []
        if (!pages.length || pages.some((obj) => !obj.imageUrl)) {
          toast.add({
            title: "This presentation is still uploading",
            description:
              "Save it to your library once every page has reached the cloud.",
            icon: "i-bx-cloud",
            color: "amber",
          })
          return
        }
        tempItem.background = pages[0]?.imageUrl ?? tempItem.background
      }
      await saveSlideToLibrary(tempItem)
      saveSlideOnline(tempItem)
    }

    usePosthogCapture("LIBRARY_SAVE_SLIDE")
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Public API
  // ─────────────────────────────────────────────────────────────────────────

  return {
    preSlideCreation,
    createTextSlide,
    createBibleSlide,
    createHymnSlide,
    createSongSlide,
    buildSongSlidePages,
    createSongSetlistSlide,
    createMediaSlide,
    createMultipleMediaSlides,
    createCountdownSlide,
    createTimeSlide,
    createInterludeSlide,
    createCameraSlide,
    createPresentationSlide,
    saveSlideToLib,
    duplicateSlide,
    duplicateSlideAsOverlay,
  }
}
