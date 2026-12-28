<template>
  <div ref="previewColumn" class="preview-column flex flex-col h-full min-w-0">
    <AppSection
      heading="Preview and Edit Content"
      :heading-styles="mobile ? 'mobile-preview-heading flex-wrap gap-x-2 gap-y-1' : undefined"
      :secondary-buttons="mobile ? [] : [
        {
          label: 'Select Slides',
          action: appWideActions.selectSlides,
          icon: '',
          color: 'primary',
          confirmAction: false,
          visible: !bulkSelectSlides,
        },
        {
          label: 'Select All',
          action: appWideActions.selectAllSlides,
          icon: 'i-bx-checkbox',
          color: 'primary',
          confirmAction: false,
          visible: bulkSelectSlides,
        },
        {
          label: 'Cancel',
          action: appWideActions.cancelSelectSlides,
          icon: 'i-mdi-close',
          color: 'gray',
          confirmAction: false,
          visible: bulkSelectSlides,
        },
        {
          label: 'Delete Slides',
          action: 'delete-selected-slides',
          icon: '',
          color: 'red',
          confirmAction: true,
          visible: bulkSelectedSlides.length > 0,
        },
      ]"
      :style="mobile ? undefined : { height: previewHeight + 'px', flexShrink: 0 }"
      :class="mobile ? 'flex-1 min-h-0' : 'min-h-0'"
      @delete-selected-slides="deleteMultipleSlides(bulkSelectedSlides)"
    >
      <template v-if="mobile" #actions>
        <div v-if="slides.length || bulkSelectSlides" class="flex flex-wrap items-center justify-end gap-2">
          <template v-if="bulkSelectSlides">
            <span class="whitespace-nowrap text-sm font-medium" aria-live="polite">{{ bulkSelectedSlides.length }} selected</span>
            <CowButton variant="secondary" size="sm" @click="addAllSlidesToSelectedSlides">Select all</CowButton>
            <CowButton variant="secondary" size="sm" @click="cancelBulkSelection">Cancel</CowButton>
            <ConfirmDialog
              v-if="bulkSelectedSlides.length"
              :header="`Delete ${bulkSelectedSlides.length} selected ${bulkSelectedSlides.length === 1 ? 'slide' : 'slides'}?`"
              :label="`Remove the selected slides from ${currentState.activeSchedule?.name || 'this schedule'}.`"
              :button-label="`Delete (${bulkSelectedSlides.length})`"
              button-icon=""
              button-styles="min-h-9"
              button-color="red"
              no-tooltip
              @confirm="deleteMultipleSlides(bulkSelectedSlides)"
            />
          </template>
          <CowButton v-else-if="mobileReordering" variant="primary" size="sm" @click="mobileReordering = false">
            Done
          </CowButton>
          <template v-else>
            <CowButton variant="secondary" size="sm" @click="bulkSelectSlides = true">Select slides</CowButton>
            <CowButton v-if="showPreparationReorder && gridSlides.length > 1" variant="secondary" size="sm" @click="mobileReordering = true">
              Reorder
            </CowButton>
          </template>
        </div>
      </template>
      <div
        ref="slidesScroll"
        data-tour="preview-slides"
        class="slides-ctn relative overflow-y-scroll rounded-lg transition flex-1 min-h-0 bg-gray-100 dark:bg-[#222938] touch-pan-y"
        :class="[slides?.length === 0 ? '' : 'p-2']"
        @scroll.passive="onSlidesGridScroll"
        @dragenter="onMediaDragEnter"
        @dragover="onMediaDragOver"
        @dragleave="onMediaDragLeave"
        @drop="onMediaDrop"
        @dragover.capture="onSlideDragAutoScroll"
      >
        <EmptyState
          v-if="isDraggingMediaFile"
          tinted
          icon="i-bx-cloud-upload"
          sub="Drop to add as a slide"
          class="absolute inset-0 z-20 pointer-events-none"
        />
        <div v-if="isLoadingSlides" class="grid slides-grid gap-3">
          <CowSkeleton variant="grid" :count="10" />
        </div>
        <ol v-else-if="mobileReordering && gridSlides.length" aria-label="Reorder slides">
          <li
            v-for="(slide, index) in gridSlides"
            :key="slide.id"
            class="flex min-h-12 items-center gap-2 border-b border-gray-200 py-1 last:border-0 dark:border-gray-700"
          >
            <span class="w-7 shrink-0 text-center tabular-nums">{{ index + 1 }}</span>
            <span class="flex-1 break-words min-w-0">{{ mobileSlideLabel(slide) }}</span>
            <UButton
              variant="ghost" color="gray" icon="i-tabler-arrow-up"
              class="size-11 shrink-0 justify-center"
              :aria-label="`Move ${mobileSlideLabel(slide)} up`"
              :disabled="index === 0"
              @click="movePreparationSlide(index, -1)"
            />
            <UButton
              variant="ghost" color="gray" icon="i-tabler-arrow-down"
              class="size-11 shrink-0 justify-center"
              :aria-label="`Move ${mobileSlideLabel(slide)} down`"
              :disabled="index === gridSlides.length - 1"
              @click="movePreparationSlide(index, 1)"
            />
          </li>
        </ol>
        <div
          v-else-if="slides?.length > 0"
          class="virtual-slides-grid min-h-full"
          @dragenter="onSlideReorderDragEnter"
          @dragover="onSlideReorderDragOver"
          @dragleave="onSlideReorderDragLeave"
          @drop="onSlideReorderDrop"
        >
          <div :style="{ height: `${virtualTopSpacer}px` }" />
          <div ref="slidesGrid" class="grid slides-grid gap-3 relative">
            <!-- A slide pair is one card, keyed by its first member and
                 showing the member this window is editing. Its later members
                 are left out of `gridSlides`. -->
            <SlideCard
              v-for="{ slide, index } in virtualSlides"
              :key="slide.id"
              v-memo="[
                slide.id,
                slide.updatedAt,
                slide.name,
                slide.pendingUpload?.state,
                isGridCardSelected(slide),
                bulkSelectSlides,
                isBulkSelected(slide),
                getSlideEditor(slide.id)?.userId,
                currentState.activeOverlaySlide?.id === slide.id,
                appStore.pairForSlide(slide.id),
                gridCardSlide(slide).id,
                gridCardSlide(slide).updatedAt,
              ]"
              :slide="gridCardSlide(slide)"
              :pair="appStore.pairForSlide(slide.id)"
              :live="false"
              :selectable="bulkSelectSlides"
              :id="slide?.id?.replace(/\d+/g, '')"
              :checkbox-selected="isBulkSelected(slide)"
              :full-title="mobile"
              :editing-by="getSlideEditor(gridCardSlide(slide).id)"
              grid-type
              :selected="isGridCardSelected(slide)"
              @click="onPreparationCardClick(slide)"
              @take-live="
                bulkSelectSlides ? null : handleTakeLiveAction(gridCardSlide(slide))
              "
              @pair-drop="onGridPairDrop(slide, $event)"
              @duplicate="duplicatePreviewSlide"
              @duplicate-as-overlay="duplicatePreviewSlideAsOverlay"
              @show-overlay="showSlideOverlay"
              @clear-overlay="clearSlideOverlay"
              @delete="(slideId: string) => deleteSlidesWithUndo([slideId])"
              @rename="(name: string) => renameSlide(gridCardSlide(slide), name)"
              @save-slide="saveSlide(gridCardSlide(slide))"
              @save-as-template="openSaveTemplateModal(gridCardSlide(slide))"
              @bulk-selected="addToSelectedSlides(slide?.id, $event)"
            />
            <!-- Where the dragged slide will land. Out of the grid's flow, and
                 last, so it never takes a cell or the card measurement. -->
            <div
              v-if="slideInsertionLine"
              class="absolute top-0 left-0 z-20 w-[3px] rounded-full bg-primary-500 pointer-events-none"
              :style="slideInsertionLine"
            />
          </div>
          <div :style="{ height: `${virtualBottomSpacer}px` }" />
        </div>
        <EmptyState
          v-else
          icon="i-tabler-device-desktop-plus"
          svg-icon="NoSlidesIcon"
          sub="No slides yet"
          :action="appWideActions.newBible"
          action-data="23:43:19"
          action-text="Create new slide"
        />
      </div>
    </AppSection>

    <!-- SLIDE EDITOR — the same panel in both layouts. On desktop it is the
         bottom half of this column, under a drag handle. On mobile there is no
         room to show the grid and the editor at once, so it moves into a
         full-screen sheet opened from the "Edit slide" button (and
         automatically for a slide that was just created). `editorBindings` /
         `editorHandlers` keep it a single invocation so the two layouts cannot
         drift apart. -->
    <template v-if="!mobile">
      <div
        class="v-resize-handle h-3 shrink-0 rounded cursor-ns-resize opacity-0 hover:opacity-100 hover:bg-primary-300/40 dark:hover:bg-[#313a4d]/70 transition-opacity"
        @mousedown.prevent="startVResize($event)"
      />

      <AppSection class="flex-1 min-h-0" slot-ctn-styles="!p-0">
        <EditLiveContent v-bind="editorBindings" v-on="editorHandlers" />
      </AppSection>
    </template>

    <MobileSheet
      v-else
      v-model="mobileEditorOpen"
      :title="activeSlide?.name || 'Edit slide'"
      headerless
      fit-viewport
    >
      <EditLiveContent
        v-if="activeSlide"
        v-bind="editorBindings"
        v-on="editorHandlers"
        :transcribing="transcribing"
        :overlay-on-screen="mobileOverlayOnScreen"
        :taking-live="mobileTakingLive"
        @close="mobileEditorOpen = false"
        @open-transcript="openEditorTranscript"
        @add-setlist-song="openEditorSongPicker"
      />
    </MobileSheet>

    <SaveAsTemplateModal
      v-model="showSaveTemplateModal"
      :slide="slideToSaveAsTemplate"
    />

    <SlidePairPicker
      :model-value="!!pairPicker"
      :camera-id="pairPicker?.cameraId ?? null"
      :pair-id="pairPicker?.pairId ?? null"
      @update:model-value="(open: boolean) => { if (!open) pairPicker = null }"
      @pick="onPairPicked"
    />

    <!-- Shown once, the first time a slide that can use Free layout is made. -->
    <FeatureIntroductionModal
      ref="freeLayoutIntroModal"
      feature-key="free-layout"
      title="Free layout"
      description="Place text anywhere, like a lower or upper third."
      :points="[
        {
          title: 'Drag and resize',
          body: 'Drag a box to move it, pull a corner to resize. Reset text layout undoes it.',
        },
      ]"
    >
      <template #hero>
        <FreeLayoutIntroAnimation />
      </template>
    </FeatureIntroductionModal>
  </div>
</template>

<script setup lang="ts">
import { useDebounceFn, useThrottleFn, useOnline } from "@vueuse/core"
import { go } from "fuzzysort"
import type { Emitter } from "mitt"
import { tabSessionId } from "~/composables/useRealtimeSlides"
import {
  abortSlideUpload,
  slidesCreatingInBackground,
  slidesDeletedWhileCreating,
} from "~/composables/useSlideCreation"
import { settleOrphanedUploads } from "~/composables/usePendingSlideUpload"
import {
  applyPendingState,
  markStayedBehindFromLocalRecords,
} from "~/composables/usePendingSlideState"
import { isLockedByUpload, stayedBehindFromSync } from "~/utils/pendingUpload"
import useSlideUploadProgress, {
  UPLOAD_GIVEN_UP_AFTER_MS,
} from "~/composables/useSlideUploadProgress"
import { onSocketConnected } from "~/composables/useSocketIO"
import { reportSongSearchPick } from "~/composables/useSongSearchLog"
import type { PillarAddSlidesRequest } from "~/composables/usePillar"
import { pillarInterludeData, withInterludeData } from "~/utils/interlude/slide"
import type { BackgroundUploadEvent } from "~/composables/useBackgroundUpload"
import { slideBackgroundKey } from "~/composables/useBackgroundUploadState"
import {
  countdownTime,
  escapeHtml,
  insertionIndex,
  libraryCopy,
  PillarApplyError,
  placePillarSlides,
  pillarTextEditContents,
  savesToLibrary,
  slideTitle,
  textSlideHtml,
  withTemplateLook,
  movedOrder,
  normalizePillarEdit,
  pillarBackground,
  pillarEditFingerprint,
  pillarStylePatch,
  pillarTextBoxes,
  type PillarContentEdit,
  type SlideToMove,
  type SlideToRestyle,
  type PillarSlideSpec,
  type SlideToEdit,
  type SlideToSwap,
  type SlideToSetlist,
  planSetlistSongs,
} from "~/utils/pillar"
import { fetchExternalVideoDetails } from "~/utils/externalVideo"
import { isSongPending, setSongPending } from "~/composables/useSongs"
import {
  enqueueCoalescedSlideShadowPut,
  enqueueSlideShadowWrite,
  flushSlideShadowWrites,
  getPendingSlideDraft,
  useSlideRepository,
} from "~/composables/useSlideRepository"
import {
  createScheduleSlideHydrator,
  mergeServerAndPendingScheduleSlides,
  replaceScheduleSlidesInCorpus,
} from "~/composables/useScheduleSlideHydration"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type {
  CameraSlideData,
  Hymn,
  InterludeSlideData,
  Scripture,
  Slide,
  Song,
  Countdown,
  Schedule,
  ExtendedFileT,
  PresentationObject,
  SongSetlistItem,
  TimeSlideData,
} from "~/types"
import {
  isSessionMediaUrl,
  toTransportSafePayload,
} from "~/utils/mediaTransport"
import { unavailableMediaCopy } from "~/utils/mediaCloudSync"
import {
  changedSlideFields,
  clearUndoHistory,
  isLatestUndoStep,
  pickSlideFields,
  recordUndoStep,
  type SlideUpdateMeta,
  type UndoStep,
} from "~/utils/undoHistory"
import type { CameraSettings } from "~/utils/camera"
import { postCameraPrewarm } from "~/composables/useCameraStream"
import { isPdfPresentationFile } from "~/utils/presentationFile"
import { appWideActions, MAX_PDF_FILE_SIZE } from "~/utils/constants"
import {
  bibleSlideForScripture,
  canBePairTarget,
  foldPairs,
  isCameraSlide,
  pairHasCamera,
  pairRejection,
} from "~/utils/slidePairs"
import {
  dropFromLivePair,
  SLIDE_DRAG_TYPE,
  draggingSlideId,
  editingMemberOf,
  holdMemberOffScreen,
  releaseMemberOffScreen,
  setEditingMember,
  useSlidePairSync,
} from "~/composables/useSlidePairs"
import {
  getAPIErrorMessage,
  getAPIErrorStatus,
  isConflictError,
  isNetworkError,
  isNotFoundError,
} from "~/utils/apiErrors"
import { baseRevFor, noteSlideRev, runSlideSave } from "~/utils/slideRev"
import {
  hasSlideConflict,
  savePendingSlide,
  scheduleSlideResync,
} from "~/composables/useSlideResync"
import posthog from "posthog-js"
import { supportsTextBoxes } from "~/utils/textBoxes"
import { preserveActiveVerse, trackActiveVerseNavigation } from "~/utils/activeVerseNavigation"
import { applyLook, bibleSampleOf, slideFromTemplate } from "~/utils/templates/apply"
import type { Template } from "~/types"

// Free layout's one-time intro. `show()` does nothing once it has been seen.
const freeLayoutIntroModal = ref<{ show: () => boolean } | null>(null)
const introduceFreeLayout = async () => {
  // The slide is in the schedule first, so the editor is already open behind it.
  await nextTick()
  freeLayoutIntroModal.value?.show()
}

// Incoming realtime slide events are handled once, centrally, in pages/index.vue
// (via useRealtimeSlides wired to the live socket). That handler mutates the
// shared Pinia store, which this component reads reactively — so there is no
// separate socket subscription here. A local onAny() listener used to live here
// but it double-processed every message and went stale after reconnects.

const props = withDefaults(
  defineProps<{
    /**
     * Renders for the mobile operator route (`/mobile`). The slide grid takes
     * the full column and the editor moves into a full-screen sheet — every
     * other behaviour in this component, slide creation included, is shared
     * verbatim with the desktop console.
     */
    mobile?: boolean
    transcribing?: boolean
  }>(),
  { mobile: false }
)

const emit = defineEmits<{
  /**
   * A slide was just created on this surface. The mobile route uses it to
   * dismiss the Quick Actions sheet, which would otherwise stay stacked over
   * the editor the new slide just opened.
   */
  (e: "slide-created"): void
  (e: "editor-visibility", open: boolean): void
  (e: "open-transcript"): void
}>()

// Drives the mobile editor sheet. Ignored entirely on desktop, where the editor
// is always on screen under the grid.
const mobileEditorOpen = ref<boolean>(false)
const showPreparationReorder = false
const mobileReordering = ref(false)

const appStore = useAppStore()
const authStore = useAuthStore()
const toast = useToast()
const { applyOverlaySettings } = useOverlaySettings()
const churchId = authStore.user?.churchId
const lastSelectedScheduleId = ref(
  appStore.currentState.activeSchedule?._id ?? null
)

// Composables
const {
  updateLiveOutput,
  batchCreateSlides,
  updateSlide: updateSlideAPI,
  deleteSlide: deleteSlideAPI,
  batchUpdateSlides,
} = useSlides()
const { hasRemoteTarget } = useLiveOutputControl()
const {
  createPair,
  deletePair,
  replaceMember,
  keepPairTogether,
  fetchSchedulePairs,
  loadCachedPairs,
  republishLivePair,
  updatePair,
} = useSlidePairs()
const {
  hasAccessToSlide,
  hasAccessToFeature,
  freeCountdownFor,
  requireCountdownSlot,
} = useSubscription()
// Pairs made offline go up as soon as the connection is back.
useSlidePairSync()

// Derived from the store rather than mirrored into a local ref. A ref captures
// the array reference at setup time, and every store action that touches slides
// reassigns `activeSlides`, so the mirror detaches and has to be re-synced by
// hand. Deriving it means it can never go stale, and every write has to go
// through a store action.
const slides = computed<readonly Slide[]>(() => appStore.activeScheduleSlides ?? [])

const { getLibraryItem, fetchSavedSlides } = useLibrary()
const { createSchedule, ensureScheduleSent } = useSchedules()
const {
  createTextSlide,
  createBibleSlide,
  createHymnSlide,
  createSongSlide,
  createSongSetlistSlide,
  createMediaSlide,
  createMultipleMediaSlides,
  createPresentationSlide,
  createCountdownSlide,
  createTimeSlide,
  createInterludeSlide,
  createCameraSlide,
  saveSlideToLib,
  duplicateSlide,
  duplicateSlideAsOverlay,
} = useSlideCreation()
const { gotoVerse } = useSlideNavigation()
const {
  appendSongToSetlist,
  getSetlistData,
  createSetlistItem,
  refreshSongSetlistSlide,
  removeSongFromSetlist,
  reorderSetlistSongs,
} = useSongSetlist()
const { askSongDestination } = useSongDestinationPrompt()

// Online status for conditional API/WS calls
// Gates every request to our API (false for a guest). Media downloads use
// the real network state instead.
const online = useApiSync()
const networkOnline = useOnline()

// Drag-and-drop media files onto the slide grid — mirrors the AddMedia.vue flow
const maxDroppedImageSize = computed(() => Infinity)
const maxDroppedVideoSize = computed(() => Infinity)
const isDraggingMediaFile = ref(false)
let mediaDragCounter = 0

const isFileDrag = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types || []).includes("Files")

const onMediaDragEnter = (event: DragEvent) => {
  if (!isFileDrag(event)) return
  mediaDragCounter++
  isDraggingMediaFile.value = true
}

const onMediaDragOver = (event: DragEvent) => {
  if (!isFileDrag(event)) return
  event.preventDefault()
}

const onMediaDragLeave = (event: DragEvent) => {
  if (!isFileDrag(event)) return
  mediaDragCounter = Math.max(0, mediaDragCounter - 1)
  if (mediaDragCounter === 0) isDraggingMediaFile.value = false
}

const isPdfFile = (file: File) => isPdfPresentationFile(file)
const maxPdfFileSizeMb = MAX_PDF_FILE_SIZE / (1024 * 1024)

const importDroppedPdf = async (file: File) => {
  // Explicit id: useToast derives ids from Date.now(), so two PDFs dropped in
  // the same tick would otherwise share one toast.
  const loadingToastId = `pdf-import-${useObjectID()}`
  toast.add({
    id: loadingToastId,
    title: `Reading ${file.name}…`,
    icon: "i-bx-loader-alt",
    timeout: 0,
  })

  try {
    const presentationObjects = await usePowerpointToImage(file)
    useGlobalEmit(appWideActions.newPresentation, {
      fileName: file.name,
      presentationObjects,
      fromImport: true,
    })
  } catch (err: any) {
    console.error("PDF import error:", err)
    toast.add({
      title: err?.message || "Something went wrong while reading the PDF.",
      icon: "i-bx-error",
      color: "red",
    })
  } finally {
    toast.remove(loadingToastId)
  }
}

// PDF.js decoding and canvas rendering are memory intensive. Keep one direct
// drop import active at a time, including files added by later drop events.
let droppedPdfImportTail: Promise<void> = Promise.resolve()
const enqueueDroppedPdfImports = (files: File[]) => {
  droppedPdfImportTail = droppedPdfImportTail
    .catch(() => undefined)
    .then(async () => {
      for (const file of files) await importDroppedPdf(file)
    })
}

const onMediaDrop = (event: DragEvent) => {
  if (!isFileDrag(event)) return
  event.preventDefault()
  mediaDragCounter = 0
  isDraggingMediaFile.value = false

  const droppedFiles = Array.from(event.dataTransfer?.files || [])
  if (droppedFiles.length === 0) return

  const validFiles: File[] = []
  const pdfFiles: File[] = []
  droppedFiles.forEach((file) => {
    if (
      file.type.startsWith("image") &&
      file.size > maxDroppedImageSize.value * 1024 * 1024
    ) {
      toast.add({
        title: `Image size exceeds ${maxDroppedImageSize.value}MB`,
        icon: "i-bx-info-circle",
        color: "red",
      })
      return
    }
    if (
      file.type.startsWith("video") &&
      file.size > maxDroppedVideoSize.value * 1024 * 1024
    ) {
      toast.add({
        title: `Video size exceeds ${maxDroppedVideoSize.value}MB`,
        icon: "i-bx-info-circle",
        color: "red",
      })
      return
    }
    if (isPdfFile(file)) {
      if (file.size > MAX_PDF_FILE_SIZE) {
        toast.add({
          title: `PDF size exceeds the ${maxPdfFileSizeMb}MB limit`,
          icon: "i-bx-info-circle",
          color: "red",
        })
        return
      }
      pdfFiles.push(file)
      return
    }
    if (!/^(image|video|audio)/.test(file.type)) return
    validFiles.push(file)
  })

  // A dropped PDF becomes a presentation slide (one slide, one page each),
  // the same result as the Import Slides screen — no media slides involved.
  if (pdfFiles.length > 0) enqueueDroppedPdfImports(pdfFiles)

  if (validFiles.length === 0) return

  // Same shape AddMedia.vue's addMediaEmitter builds for regular files.
  // fromDrop tells QuickActions.vue not to switch its panel to the Add Media
  // page — the slides are already created, no need to navigate there too.
  const mediaFiles = validFiles.map((file) => ({
    blob: file,
    name: file.name,
    size: file.size,
    type: file.type?.split("/")?.[0],
    url: URL.createObjectURL(file),
    fromDrop: true,
  })) as unknown as ExtendedFileT[]

  useGlobalEmit(appWideActions.newMedia, mediaFiles)
}

/**
 * Send slide update via Socket.IO for realtime collaboration
 * Only sends when online. Includes tabId to allow same user on different tabs/devices to receive updates
 */
const broadcastSlideUpdate = async (action: string, data: any) => {
  // Don't broadcast when offline
  if (!online.value) return

  const nuxtApp = useNuxtApp()
  if (!(nuxtApp.$socketio as any)?.connected) return

  // Stripping device-only media URLs reads IndexedDB, so the socket can be torn
  // down (schedule switch, reconnect, unmount) while we await. Re-read
  // `$socketio` afterwards instead of holding the pre-await reference — the
  // proxy behind it points at whichever socket is live *now*.
  const safeData = await toTransportSafePayload(data)
  const socket = nuxtApp.$socketio as any
  if (!socket?.connected) return
  socket.emit(action, { ...safeData, tabId: tabSessionId })
}

const previewNuxtApp = useNuxtApp()
const broadcastSavedSlide = async (slide: Slide) => {
  if (!online.value || isMediaVideoSlide(slide) ||
    appStore.currentState.activeSchedule?._id !== slide.scheduleId ||
    await getPendingSlideDraft(slide.scheduleId, slide.id)) return
  const socket = previewNuxtApp.$socketio as any
  if (!socket?.connected || appStore.currentState.activeSchedule?._id !== slide.scheduleId) return
  // The REST response already contains transport-safe content.
  socket.emit("update-slide", {
    ...slide,
    slideId: slide.id,
    tabId: tabSessionId,
    revisionConfirmed: true,
  })
}

/**
 * Broadcast a single slide creation for immediate real-time feedback
 */
const broadcastSlideCreated = (slide: any) => {
  broadcastSlideUpdate("create-slide", slide)
}

/**
 * Get the user currently editing a slide (if any)
 */
const getSlideEditor = (
  slideId: string
):
  | { userId: string; userName: string; avatar?: string; theme?: string }
  | undefined => {
  const editInfo = appStore.currentState.slidesBeingEdited?.[slideId]
  if (editInfo && editInfo.userId !== authStore.user?._id) {
    return editInfo
  }
  return undefined
}

// --- Collaborative on-slide presence ("X is on this slide") ---
// Announced when a user lands on a slide (and re-affirmed on edit), so peers
// see an avatar on a slide someone is already working on. We announce ONCE per
// slide (not per keystroke): the cheap `editingSlideId.value === slideId` guard
// makes repeat calls a single string compare with no socket traffic. While on
// the slide we refresh every 20s — comfortably under the 35s auto-expiry on the
// receive side — so one session is ~1 frame + a heartbeat, not a flood. Peers
// populate `slidesBeingEdited` from the `slide-editing` event (carrying avatar
// + theme; see useRealtimeSlides).
// NOTE: this relies on the server relaying `slide-editing` to room peers.
const editingSlideId = ref<string | null>(null)
let presenceRefreshTimer: ReturnType<typeof setInterval> | null = null

const emitEditingPresence = (slideId: string) => {
  if (!online.value) return
  const socket = useNuxtApp().$socketio as any
  if (!socket?.connected) return
  socket.emit("slide-editing", {
    slideId,
    userId: authStore.user?._id,
    userName: authStore.user?.fullname,
    avatar: authStore.user?.avatar,
    // Normalize to a single leading '#' so peers can use it directly as a CSS color.
    theme: authStore.user?.theme
      ? `#${String(authStore.user.theme).replace(/^#+/, "")}`
      : undefined,
    tabId: tabSessionId,
  })
}

const announceEditing = (slideId?: string) => {
  if (!slideId || editingSlideId.value === slideId) return
  stopEditing()
  editingSlideId.value = slideId
  emitEditingPresence(slideId)
  presenceRefreshTimer = setInterval(() => {
    if (editingSlideId.value) emitEditingPresence(editingSlideId.value)
  }, 20000)
}

const stopEditing = () => {
  if (presenceRefreshTimer) {
    clearInterval(presenceRefreshTimer)
    presenceRefreshTimer = null
  }
  if (editingSlideId.value) {
    // Best-effort instant clear on peers; if it isn't relayed, their copy
    // self-expires after 35s.
    if (online.value) {
      const socket = useNuxtApp().$socketio as any
      if (socket?.connected) {
        socket.emit("unlock-slide", {
          slideId: editingSlideId.value,
          tabId: tabSessionId,
        })
      }
    }
    editingSlideId.value = null
  }
}

// Countdown state - kept in component for tight coupling with slide updates
const activeCountdownInterval = ref<any>(null)
const activeCountdownSlideId = ref<string | null>(null)
const countdownTimeLeft = ref<number>(0)
const countdownStartTime = ref<number>(0)
const countdownDuration = ref<number>(0)
const countdownRAF = ref<number>(0)

// Vertical resize between "Preview and Edit Content" and "Edit Content" sections.
// The split is a fraction of the available column height, so the editor below
// stays visible on short screens instead of being pushed off the bottom.
const { panelBounds, panelSize, commitPanelSize } = usePanelLayout()
const previewBounds = panelBounds("previewHeight")
const previewLayoutHeight = panelSize("previewHeight")
const previewHeight = ref(previewLayoutHeight.value)
const previewColumn = ref<HTMLDivElement | null>(null)
let vResizeStartY = 0
let vResizeStartHeight = 0
let isVResizing = false

watch(previewLayoutHeight, (height) => {
  if (!isVResizing) previewHeight.value = height
})

const startVResize = (event: MouseEvent) => {
  isVResizing = true
  vResizeStartY = event.clientY
  vResizeStartHeight = previewHeight.value
  document.addEventListener("mousemove", onVResizeMove)
  document.addEventListener("mouseup", onVResizeEnd)
  document.body.style.cursor = "ns-resize"
  document.body.style.userSelect = "none"
}
const onVResizeMove = (event: MouseEvent) => {
  const delta = event.clientY - vResizeStartY
  const { min, max } = previewBounds.value
  previewHeight.value = Math.min(max, Math.max(min, vResizeStartHeight + delta))
}
const onVResizeEnd = () => {
  isVResizing = false
  commitPanelSize("previewHeight", previewHeight.value)
  document.removeEventListener("mousemove", onVResizeMove)
  document.removeEventListener("mouseup", onVResizeEnd)
  document.body.style.cursor = ""
  document.body.style.userSelect = ""
}

// Component state
const windowHeight = ref<number>(0)
const activeSlide = ref<Slide>()
const activeVerseNavigation = trackActiveVerseNavigation(activeSlide)
const { currentState } = storeToRefs(appStore)
// Drives the slide-grid skeleton. Kept separate from appStore.slidesLoading
// (which only tracks the network request) so the skeleton stays up through
// the local `slides` ref sync + grid render that happens after the fetch
// resolves, not just the fetch itself.
const isLoadingSlides = ref(false)
const slideRepository = useSlideRepository()
// Replays only slide PUTs explicitly marked after a network failure. The
// installer is process-wide and idempotent.
const { flushPendingSlides } = useSlideResync((slide, acceptedTheirs) => {
  if (acceptedTheirs) {
    slideEditGeneration += 1
    updateLiveOutput(slide)
    if (appStore.currentState.activeOverlaySlide?.id === slide.id) {
      showSlideOverlay(slide, { capture: false })
    }
  }
  void broadcastSavedSlide(slide).catch((error) =>
    console.warn("Unable to relay the saved slide:", error)
  )
})
const scheduleSlideHydrator = createScheduleSlideHydrator({
  repository: slideRepository,
  getActiveScheduleId: () => appStore.currentState.activeSchedule?._id,
  getLegacySlides: (scheduleId) =>
    appStore.slidesBySchedule[scheduleId] || [],
  applyScheduleSlides: (scheduleId, hydratedSlides) => {
    appStore.setActiveSlides(
      replaceScheduleSlidesInCorpus(
        appStore.activeSlides,
        scheduleId,
        hydratedSlides
      )
    )
    // The cached copies carry no device URL (see resolveScheduleMedia).
    void resolveScheduleMedia(scheduleId)
  },
  onError: (error, scheduleId) => {
    console.warn(
      `Unable to hydrate schedule ${scheduleId} from IndexedDB, using legacy slides:`,
      error
    )
  },
})
let externalSlideReadGeneration = 0
const cleanupSlideDatabaseNotifications = useSlideDatabaseNotifications(() => {
  const scheduleId = appStore.currentState.activeSchedule?._id
  if (!scheduleId) return
  const requestGeneration = ++externalSlideReadGeneration
  void (async () => {
    // Commit this window's coalesced edits before adopting another window's
    // snapshot, otherwise the external read can overwrite newer local typing.
    await flushSlideShadowWrites()
    if (requestGeneration !== externalSlideReadGeneration) return
    const storedSlides = await slideRepository.getScheduleSlides(scheduleId)
    if (
      requestGeneration !== externalSlideReadGeneration ||
      appStore.currentState.activeSchedule?._id !== scheduleId
    ) {
      return
    }
    const navigation = activeVerseNavigation.current
    appStore.setActiveSlides(
      replaceScheduleSlidesInCorpus(
        appStore.activeSlides,
        scheduleId,
        navigation
          ? storedSlides.map((slide) => preserveActiveVerse(slide, navigation))
          : storedSlides
      )
    )
    void resolveScheduleMedia(scheduleId)
  })().catch((error) =>
    console.warn("Unable to apply an external slide database update:", error)
  )
})
const slidesGrid = ref<HTMLDivElement | null>(null)
const slidesScroll = ref<HTMLDivElement | null>(null)
const bulkSelectSlides = ref<boolean>(false)
const bulkSelectedSlides = ref<string[]>([])
if (props.mobile) {
  watch(mobileReordering, () => {
    if (slidesScroll.value) slidesScroll.value.scrollTop = 0
    updateSlideGridMetrics()
  }, { flush: "post" })
  watch(() => appStore.currentState.activeSchedule?._id, () => {
    mobileReordering.value = false
    bulkSelectSlides.value = false
    bulkSelectedSlides.value = []
  })
  watch(() => slides.value.map((slide) => slide.id), (ids) => {
    const currentIds = new Set(ids)
    bulkSelectedSlides.value = bulkSelectedSlides.value.filter((id) => currentIds.has(id))
  })
}
const slideGridColumns = ref(1)
const slideVirtualStartRow = ref(0)
const slideViewportHeight = ref(0)
// Grid geometry is measured from the DOM (see updateSlideGridMetrics) because
// the card width and height both shrink on short viewports. These are only the
// fallbacks used before the first measurement lands.
const slideCardRowHeight = ref(132)
const slideGridGap = 12
const slideMinCardWidth = 170
const slideOverscanRows = 3
let slidesResizeObserver: ResizeObserver | null = null

// Save as Template Modal
const showSaveTemplateModal = ref(false)
const slideToSaveAsTemplate = ref<Slide | null>(null)

const makeSlideActive = (
  slide: Slide,
  options?: {
    goLive: boolean
    newlyCreated: boolean
    // Where in `appStore.activeSlides` a new slide goes; the end when omitted.
    position?: number
  }
) => {
  // A teammate's slide that is still uploading has nothing to edit or show.
  if (isLockedByUpload(slide, authStore.user?._id)) return
  activeSlide.value = slide
  if (options?.newlyCreated) {
    // "Preview / edit" on a card comes through here too, with a slide that is
    // already on the schedule: only a slide that was not there is an add.
    const added = !appStore.activeSlidesById.has(slide.id)
    appStore.appendActiveSlide(slide, options.position)
    if (added) recordSlideMembership("Add slide", [slide], true)
    if (added && supportsTextBoxes(slide)) introduceFreeLayout()
    // Lets the mobile route dismiss the Quick Actions sheet the slide was
    // created from, so it does not stay stacked over the editor.
    if (props.mobile) emit("slide-created")
  }
  // On desktop the editor is permanently on screen under the grid, so selecting
  // a slide is enough. On mobile there is only room for one of the two, so
  // selecting *is* the request to edit — there is nothing else a tap could mean.
  if (props.mobile && options) mobileEditorOpen.value = true
  // Selecting a slide has to resolve its media the same way going live does,
  // or the editor preview and the slide's card stay blank until it is on air.
  void resolveSlideMedia(slide)
  if (options?.goLive) {
    updateLiveOutput(activeSlide.value, { forceGoLive: true })
  }
}

const updateBibleSlideFromScripture = (
  slide: Slide,
  scripture: Scripture
): Slide => {
  const updatedSlide = { ...slide }
  updatedSlide.title = scripture.label
  updatedSlide.data = scripture
  updatedSlide.slideStyle = {
    ...updatedSlide.slideStyle,
    fontSize: Number(useScreenFontSize(scripture.content as string)),
  }
  updatedSlide.contents = useSlideContent(updatedSlide, scripture)
  updatedSlide.name = useSlideName(updatedSlide)
  return updatedSlide
}

const duplicatePreviewSlide = (slide: Slide) => {
  if (slide.type === slideTypes.countdown && !requireCountdownSlot(slide.scheduleId)) return
  const newSlide = duplicateSlide(slide)
  if (!newSlide) return

  // The copy goes straight after its source, or after the source's whole pair,
  // and the schedule is renumbered there and then. It used to be appended
  // carrying the source's index, so it sat at the end of the grid until the
  // next refresh sorted by index and pulled it back beside the source.
  const anchorIds = appStore.pairForSlide(slide.id)?.slideIds ?? [slide.id]
  const scheduleSlides = [...slides.value]
  const at =
    Math.max(
      ...anchorIds.map((id) => scheduleSlides.findIndex((s) => s.id === id))
    ) + 1
  if (at === 0) {
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    uploadOfflineSlides()
    return
  }

  insertSlideAt(newSlide, at)
  uploadOfflineSlides()
}

// Puts a new slide at `at` in the schedule's order (0 is the start), moves the
// slides after it down one place and renumbers them on the server. Used by
// duplicate and by Pillar. A slide at or past the end is simply appended.
const insertSlideAt = (newSlide: Slide, at: number) => {
  const scheduleSlides = [...slides.value]
  if (at >= scheduleSlides.length) {
    // Last in the order, so it needs its own index: a copy would otherwise keep
    // its source's and sort back beside it on the next refresh.
    newSlide.index = scheduleSlides.length
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    return
  }

  newSlide.index = at
  const position =
    at > 0
      ? appStore.activeSlides.findIndex((s) => s.id === scheduleSlides[at - 1]!.id) + 1
      : appStore.activeSlides.findIndex((s) => s.id === scheduleSlides[0]!.id)
  const ordered = [
    ...scheduleSlides.slice(0, at),
    newSlide,
    ...scheduleSlides.slice(at),
  ].map((s, index) => (s.index === index ? s : { ...s, index }))
  const unchanged = new Set(scheduleSlides)
  const renumbered = ordered.filter((s) => s._id && !unchanged.has(s))

  makeSlideActive(newSlide, { goLive: false, newlyCreated: true, position })
  appStore.replaceScheduleActiveSlides(ordered)
  if (renumbered.length && online.value) batchUpdateSlides(renumbered)
}

// The overlay revamp: overlays live in the church's library, not in the
// schedule, so "Duplicate as overlay" saves one there and opens the panel on it.
const { isEnabled: overlaysV2Enabled } = useFeatureFlags("overlays-v2")
const overlayLibrary = useOverlayLibrary()
const liveOverlays = useLiveOverlays()

const duplicatePreviewSlideAsOverlay = (slide: Slide) => {
  if (overlaysV2Enabled.value) {
    const overlay = overlayFromLegacySlide(slide)
    if (!overlay) return
    const fresh = { ...overlay, id: useID() }
    void overlayLibrary.save(fresh)
    usePosthogCapture("OVERLAY_CREATED", { type: fresh.type, style: fresh.style, source: "duplicate" })
    useGlobalEmit(appWideActions.newOverlay, { source: "duplicate" })
    return
  }
  const newSlide = duplicateSlideAsOverlay(slide)
  if (!newSlide) return

  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
  broadcastSlideCreated(newSlide)
  uploadOfflineSlides()
}

const showSlideOverlay = (
  slide: Slide,
  options: { capture?: boolean } = { capture: true }
) => {
  const overlaySlide = applyOverlaySettings(slide)
  appStore.setActiveOverlaySlide(overlaySlide)
  useBroadcastOverlayPost(appWideActions.showSlideOverlay, overlaySlide)
  broadcastSlideUpdate(appWideActions.showSlideOverlay, overlaySlide)
  if (options.capture !== false) {
    usePosthogCapture("SLIDE_OVERLAY_SHOWN", {
      slideId: slide.id,
      slideType: slide.type,
    })
  }
}

const clearSlideOverlay = (options: { capture?: boolean } = { capture: true }) => {
  // Counted only when the operator took an overlay down. A schedule switch or a
  // deleted slide also lands here, and used to count as a clear every time.
  const wasShowing = !!appStore.currentState.activeOverlaySlide
  appStore.setActiveOverlaySlide(null)
  useBroadcastOverlayPost(appWideActions.removeSlideOverlay)
  broadcastSlideUpdate(appWideActions.removeSlideOverlay, {})
  if (wasShowing && options.capture !== false) usePosthogCapture("SLIDE_OVERLAY_CLEARED")
}

const { transferFor } = useMediaDownloadProgress()
const projectionMediaStorage = useLocalMediaStorage()
const { rehydrateSlideMedia: prepareSlideMediaForProjection } =
  useSlideMediaCache()
const slideMediaResolutionGenerations = new Map<string, number>()

// Media bytes are device-local. Every durable copy of a slide — the IndexedDB
// cache and the server record — can only carry a hosted URL or an empty one,
// never the session URL that actually renders, so a slide that arrives from
// either source has nothing to paint until its playback URL is resolved
// against local storage. Taking a slide live already ran that pass, which is
// why a media slide used to appear only once it had been on screen.
const isExternalVideoSlide = (slide?: Slide) => {
  const type = (slide?.data as any)?.type
  return type === "youtube" || type === "vimeo"
}

const firstRemoteMediaUrl = (...urls: (string | null | undefined)[]) =>
  urls.find((url) => !!url && /^https?:\/\//.test(url))

const bearsResolvableMedia = (slide?: Slide) =>
  !!slide &&
  !isExternalVideoSlide(slide) &&
  (slide.type === slideTypes.media ||
    slide.type === slideTypes.presentation ||
    !!slide.backgroundImageKey ||
    !!slide.backgroundVideoKey)

// Audio keeps its playable URL on `data` — its background is only artwork.
const slideMediaUrl = (slide: Slide) =>
  slide.type === slideTypes.media &&
  (slide.data as ExtendedFileT)?.type === "audio"
    ? (slide.data as ExtendedFileT)?.url
    : slide.background

// Resolution writes into the store objects the grid and editor already render.
// Splicing a replacement in would be skipped by the cards' `v-memo`, which only
// watches id/name/updatedAt — an in-place URL change is what reaches the DOM.
const resolveSlideMedia = async (slide: Slide) => {
  const resolutionGeneration =
    (slideMediaResolutionGenerations.get(slide.id) || 0) + 1
  slideMediaResolutionGenerations.set(slide.id, resolutionGeneration)

  if (!bearsResolvableMedia(slide)) return
  // A local save still streaming to disk assigns the URL itself when it lands.
  if (transferFor(slide.id)?.status === "pending") return

  const target =
    appStore.activeSlides.find((stored) => stored.id === slide.id) || slide
  const selectedBackground = {
    background: target.background,
    backgroundType: target.backgroundType,
    imageKey: target.backgroundImageKey,
    videoKey: target.backgroundVideoKey,
  }
  // Nothing paintable on this device: pull the cloud copy down rather than
  // leave the operator looking at an empty preview. A slide that already holds
  // a hosted URL renders while it streams, so it can wait for the idle
  // prefetch instead of downloading on every selection.
  const url = slideMediaUrl(target)
  await prepareSlideMediaForProjection(target, {
    allowDownload: networkOnline.value && (!url || isSessionMediaUrl(url)),
  })

  // A newer edit or selection owns the editor now. The older resolution may
  // still warm the detached store object, but it must not write back over it.
  if (
    slideMediaResolutionGenerations.get(slide.id) !== resolutionGeneration
  ) {
    return
  }

  // `activeSlide` can hold its own copy of the slide (one just created, or one
  // handed over by an event), so point the editor at the URL just resolved.
  const editing = activeSlide.value
  // `target` was captured before the await, so the operator may have picked a
  // different background while the bytes were being resolved. Adopting the
  // result then reinstates the media they just replaced — only copy back while
  // both slides still point at the same media.
  const hasKeyedBackground =
    !!selectedBackground.imageKey || !!selectedBackground.videoKey
  const sameMedia =
    editing?.backgroundImageKey === selectedBackground.imageKey &&
    editing?.backgroundVideoKey === selectedBackground.videoKey &&
    (hasKeyedBackground ||
      (editing?.background === selectedBackground.background &&
        editing?.backgroundType === selectedBackground.backgroundType))
  if (editing && editing !== target && editing.id === target.id && sameMedia) {
    if (target.background) editing.background = target.background
    const resolvedUrl = (target.data as ExtendedFileT)?.url
    if (resolvedUrl && editing.data) {
      ;(editing.data as ExtendedFileT).url = resolvedUrl
    }
    if (target.presentationObjects) {
      editing.presentationObjects = target.presentationObjects
    }
  }
}

// A batch that just landed from IndexedDB or the server. Local copies only —
// pulling missing media down stays the startup prefetch's job — and only for
// slides with nothing paintable, so a schedule whose slides all inherit the
// default hosted background doesn't re-read storage on every refresh.
const resolveScheduleMedia = async (scheduleId: string) => {
  const unresolved = appStore.activeSlides.filter((slide) => {
    if (slide.scheduleId !== scheduleId) return false
    if (!bearsResolvableMedia(slide)) return false
    if (transferFor(slide.id)?.status === "pending") return false
    const url = slideMediaUrl(slide)
    return !url || isSessionMediaUrl(url)
  })

  for (let index = 0; index < unresolved.length; index += 5) {
    await Promise.all(
      unresolved
        .slice(index, index + 5)
        .map((slide) =>
          prepareSlideMediaForProjection(slide, { allowDownload: false })
        )
    )
  }
}

// The bytes a slide cannot be shown without: a media file, or the current
// presentation page. Missing inherited backgrounds never block a slide.
const requiredMediaFor = (slide: Slide) => {
  if (slide.type === slideTypes.media && !isExternalVideoSlide(slide)) {
    return {
      key: slide.id,
      label:
        (slide.data as ExtendedFileT)?.type === "video"
          ? "Video"
          : (slide.data as ExtendedFileT)?.type === "audio"
          ? "Audio"
          : "Image",
      remoteUrl: firstRemoteMediaUrl(
        (slide.data as ExtendedFileT)?.url,
        slide.background,
        slide.mediaCloudSync?.[slide.id]?.remoteUrl
      ),
    }
  }
  if (slide.type === slideTypes.presentation) {
    const page = slide.presentationObjects?.[slide.presentationPageIndex ?? 0]
    if (!page) return null
    const key = `${slide.id}-page-${page.page}`
    return {
      key,
      label: "Image",
      remoteUrl: firstRemoteMediaUrl(
        page.imageUrl,
        slide.mediaCloudSync?.[key]?.remoteUrl
      ),
    }
  }
  return null
}

/**
 * Why a slide cannot go on screen yet, as toast copy, or null when it can.
 * Session URLs cannot cross into the live window, so its media needs either a
 * durable local copy or a remote fallback.
 */
const missingMediaCopy = async (slide: Slide) => {
  const requiredMedia = requiredMediaFor(slide)
  if (!requiredMedia) return null
  const hasLocalCopy = await projectionMediaStorage.getPlaybackUrl(
    requiredMedia.key
  )
  const hasRemoteFallback = /^https?:\/\//.test(requiredMedia.remoteUrl || "")
  if (hasLocalCopy || hasRemoteFallback) return null
  const transfer =
    transferFor(requiredMedia.key) ||
    (slide.type === slideTypes.presentation ? transferFor(slide.id) : null)
  return transfer?.status === "pending"
    ? {
        title: `${requiredMedia.label} is still being saved`,
        description: "Wait for local storage to finish before taking it live.",
      }
    : transfer?.status === "failed"
    ? {
        title: `${requiredMedia.label} is not saved locally`,
        description: "Retry or remove this media before taking it live.",
      }
    : unavailableMediaCopy(
        slide.mediaCloudSync?.[requiredMedia.key],
        requiredMedia.label
      )
}

// How long a pair waits for its other slide's media before going live without
// it. The slide that was taken live is never held back by its partner.
const PARTNER_MEDIA_WAIT_MS = 2000

// How long Go Live waits for a slide's own media to be saved on this computer.
// Past this, a slide with a cloud copy goes live streaming it, and the
// projection switches to the local copy once it lands without restarting the
// clip. Waiting for the whole file left a large video on a slow church
// connection looking like Go Live had done nothing at all.
const MAIN_MEDIA_WAIT_MS = 3000

const mediaTypeFor = (slide: Slide) =>
  slide.type === slideTypes.presentation
    ? "presentation"
    : (slide.data as ExtendedFileT)?.type || slide.backgroundType || "unknown"

const handleTakeLiveAction = async (slide: Slide, { fromEditor = false } = {}) => {
  if (isLockedByUpload(slide, authStore.user?._id)) return
  const projectSlide = () => {
    // A phone operator can close the editor while media is being prepared.
    // Taking that slide live should leave their new selection alone.
    if (fromEditor) updateLiveOutput(slide, { forceGoLive: true })
    else makeSlideActive(slide, { goLive: true, newlyCreated: false })
  }
  // When this device is driving another device's screen, that device projects
  // from its own copy of the media, so neither the download below nor the "not
  // saved locally" gate after it belongs here — a phone has no reason to pull a
  // service's video down over mobile data for a projector it is not attached
  // to, and no business refusing a slide the output device can play perfectly
  // well. Overlays fall through: they are broadcast to every device as they
  // always have been, not addressed to one output.
  if (hasRemoteTarget.value && slide.slideMode !== "overlay") {
    projectSlide()
    return
  }

  // Resolving before broadcast keeps projection local-first: a slide that
  // arrived from a teammate still holds remote URLs until its bytes are pulled
  // down here. A pair goes on screen whole, so its other member is prepared
  // alongside, in parallel (a camera needs nothing).
  const prepare = async (member: Slide) => {
    await prepareSlideMediaForProjection(member, { allowDownload: true })
    appStore.updateSlideInActiveSlides(member)
  }
  const pair = appStore.pairForSlide(slide.id)
  if (pair) releaseMemberOffScreen(pair.id)
  const partners = (pair?.slideIds ?? [])
    .filter((memberId) => memberId !== slide.id)
    .map((memberId) => appStore.activeSlidesById.get(memberId))
    .filter((member): member is Slide => !!member)
  const partnerPrep = partners.map((member) => ({
    member,
    done: bearsResolvableMedia(member)
      ? prepare(member).then(
          () => true,
          () => false
        )
      : Promise.resolve(true),
  }))
  const startedAt = Date.now()

  if (bearsResolvableMedia(slide)) {
    const mainPrep = prepare(slide).then(
      () => true,
      (error) => {
        console.warn("Go-live media preparation failed:", error)
        return false
      }
    )
    // Only a slide with a cloud copy has something to stream meanwhile; a
    // local-only file still being saved has to be waited for.
    const canStream = !!requiredMediaFor(slide)?.remoteUrl
    const ready = canStream
      ? await Promise.race([
          mainPrep,
          new Promise<false>((resolve) =>
            setTimeout(() => resolve(false), MAIN_MEDIA_WAIT_MS)
          ),
        ])
      : await mainPrep
    if (!ready && canStream) {
      const mediaType = mediaTypeFor(slide)
      usePosthogCapture("GO_LIVE_MEDIA_STREAMED", { mediaType })
      void mainPrep.then(async (ok) => {
        const required = requiredMediaFor(slide)
        const saved =
          ok &&
          (!required ||
            !!(await projectionMediaStorage
              .getPlaybackUrl(required.key)
              .catch(() => null)))
        usePosthogCapture(
          saved ? "GO_LIVE_MEDIA_SAVED_LATE" : "GO_LIVE_MEDIA_SAVE_FAILED",
          { mediaType, seconds: Math.round((Date.now() - startedAt) / 1000) }
        )
      })
    }
  }

  const mainProblem = await missingMediaCopy(slide)
  if (mainProblem) {
    toast.add({
      title: mainProblem.title,
      description: mainProblem.description,
      icon: "i-bx-error",
      color: "red",
    })
    return
  }

  // A partner still downloading, or with nothing to show, waits off the screen
  // and joins the pair once its media lands.
  let heldPartner: { member: Slide; done: Promise<boolean> } | null = null
  for (const prep of partnerPrep) {
    const remaining = Math.max(0, PARTNER_MEDIA_WAIT_MS - (Date.now() - startedAt))
    const ready = await Promise.race([
      prep.done,
      new Promise<false>((resolve) => setTimeout(() => resolve(false), remaining)),
    ])
    if (!ready || (await missingMediaCopy(prep.member))) {
      heldPartner = prep
      break
    }
  }
  if (pair && heldPartner) {
    holdMemberOffScreen(pair.id, heldPartner.member.id)
    toast.add({
      icon: "i-tabler-layout-columns",
      title: `${heldPartner.member.name || "The other slide"} isn't on this computer yet`,
      description: "It joins the pair on screen as soon as its media is saved here.",
      color: "amber",
    })
    const { member, done } = heldPartner
    void done.then(async (ok) => {
      if (!ok || (await missingMediaCopy(member))) return
      if (!releaseMemberOffScreen(pair.id)) return
      republishLivePair(pair.id)
    })
  }

  if (slide.slideMode === "overlay") {
    // An overlay slide not yet moved to the library still works, through the
    // new overlay layer when the revamp is on.
    if (overlaysV2Enabled.value) {
      const overlay = overlayFromLegacySlide(slide)
      if (overlay && liveOverlays.toggle(overlay, "schedule")) void overlayLibrary.save(overlay, { shown: true })
      return
    }
    if (appStore.currentState.activeOverlaySlide?.id === slide.id) {
      clearSlideOverlay()
    } else {
      showSlideOverlay(slide)
    }
    return
  }

  projectSlide()
}

onMounted(() => {
  windowHeight.value = document.documentElement.offsetHeight
  addEventListener("resize", () => {
    windowHeight.value = document.documentElement.offsetHeight
    updateSlideGridMetrics()
  })
  nextTick(() => {
    updateSlideGridMetrics()
    if (slidesScroll.value) {
      slidesResizeObserver = new ResizeObserver(updateSlideGridMetrics)
      slidesResizeObserver.observe(slidesScroll.value)
    }
  })
  uploadOfflineSlides()
})

onBeforeUnmount(() => {
  // Not persisted here — onVResizeEnd already commits, and saving on unmount
  // would mark a viewport-derived height as user-chosen.
  slidesResizeObserver?.disconnect()
  slidesResizeObserver = null
  cleanupSlideDatabaseNotifications()
  stopEditing()
  document.removeEventListener("mousemove", onVResizeMove)
  document.removeEventListener("mouseup", onVResizeEnd)
})

// Move presence with the user's active slide: release the slide they left and
// announce the one they're now on, so peers see an avatar on the slide someone
// is sitting on (not just when actively typing).
watch(
  () => activeSlide.value?.id,
  (newId, oldId) => {
    if (newId === oldId) return
    stopEditing()
    if (newId) announceEditing(newId)
  }
)

// Selecting a camera slide usually means it goes live next. Let the projector
// open the camera now, so going live does not wait on a cold start.
watch(
  () => activeSlide.value?.id,
  (newId, oldId) => {
    if (props.mobile || newId === oldId) return
    const slide = activeSlide.value
    if (slide?.type !== slideTypes.camera || !slide.data) return
    postCameraPrewarm(slide.data as CameraSlideData)
  }
)

const updateSlideGridMetrics = () => {
  const scrollEl = slidesScroll.value
  if (!scrollEl) return

  slideViewportHeight.value = scrollEl.clientHeight

  // Read the resolved grid rather than re-deriving it from a fixed card width:
  // `.slides-grid` narrows its columns on short viewports, so a hardcoded
  // 170px would put the virtualiser's row maths out of step with the layout.
  const gridEl = slidesGrid.value
  const templateColumns = gridEl
    ? getComputedStyle(gridEl).gridTemplateColumns
    : ""
  const measuredColumns = templateColumns.includes("px")
    ? templateColumns.split(/\s+/).filter(Boolean).length
    : 0
  slideGridColumns.value = Math.max(
    1,
    measuredColumns ||
      Math.floor(
        (scrollEl.clientWidth + slideGridGap) /
          (slideMinCardWidth + slideGridGap)
      )
  )

  const cardHeight =
    (gridEl?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
  if (cardHeight > 0) {
    slideCardRowHeight.value = Math.round(cardHeight + slideGridGap)
  }

  slideVirtualStartRow.value = Math.floor(
    scrollEl.scrollTop / slideCardRowHeight.value
  )
}

const onSlidesGridScroll = () => {
  const scrollEl = slidesScroll.value
  if (!scrollEl) return
  slideVirtualStartRow.value = Math.floor(
    scrollEl.scrollTop / slideCardRowHeight.value
  )
}

// The grid's cards: a slide pair folds into one card, at the place of its
// member that comes first in the schedule.
const gridSlides = computed<readonly Slide[]>(() =>
  appStore.activeSchedulePairs.length
    ? foldPairs(slides.value, appStore.pairForSlide)
    : slides.value
)

// What a card shows and acts on: the slide itself, or the member of its pair
// this window is editing.
const gridCardSlide = (slide: Slide): Slide => {
  const pair = appStore.pairForSlide(slide.id)
  if (!pair) return slide
  const memberId = editingMemberOf(pair)
  if (memberId === slide.id) return slide
  return appStore.activeSlidesById.get(memberId) || slide
}

const mobileSlideLabel = (slide: Slide) =>
  gridCardSlide(slide).name || "Untitled slide"

const isGridCardSelected = (slide: Slide) => {
  const selectedId = activeSlide.value?.id
  if (!selectedId) return false
  const pair = appStore.pairForSlide(slide.id)
  return pair ? pair.slideIds.includes(selectedId) : selectedId === slide.id
}

const totalSlideRows = computed(() => {
  return Math.ceil((gridSlides.value?.length || 0) / slideGridColumns.value)
})

const virtualStartRow = computed(() => {
  return Math.max(0, slideVirtualStartRow.value - slideOverscanRows)
})

const virtualVisibleRows = computed(() => {
  return (
    Math.ceil(slideViewportHeight.value / slideCardRowHeight.value) +
    slideOverscanRows * 2
  )
})

const virtualEndRow = computed(() => {
  return Math.min(
    totalSlideRows.value,
    virtualStartRow.value + virtualVisibleRows.value
  )
})

const virtualSlides = computed(() => {
  const startIndex = virtualStartRow.value * slideGridColumns.value
  const endIndex = Math.min(
    gridSlides.value?.length || 0,
    virtualEndRow.value * slideGridColumns.value
  )

  return (gridSlides.value || [])
    .slice(startIndex, endIndex)
    .map((slide, offset) => ({
      slide,
      index: startIndex + offset,
    }))
})

const virtualTopSpacer = computed(
  () => virtualStartRow.value * slideCardRowHeight.value
)
const virtualBottomSpacer = computed(() => {
  return Math.max(
    0,
    (totalSlideRows.value - virtualEndRow.value) * slideCardRowHeight.value
  )
})

// ── Drag a card to move it in the schedule ──────────────────────────────────
// Positions come from the grid's measured rows and columns, not from the cards,
// so the gaps between cards and the space after the last one work too, and a
// drag reads one rect however long the schedule is. The order changes once, on
// drop.
const slideInsertion = ref<{ at: number; row: number; column: number } | null>(
  null
)

const slideInsertionLine = computed(() => {
  const insertion = slideInsertion.value
  const gridEl = slidesGrid.value
  if (!insertion || !gridEl) return null
  const columnWidth =
    (gridEl.clientWidth + slideGridGap) / slideGridColumns.value
  const x = insertion.column * columnWidth - slideGridGap / 2 - 1.5
  const y =
    (insertion.row - virtualStartRow.value) * slideCardRowHeight.value
  return {
    height: `${slideCardRowHeight.value - slideGridGap}px`,
    transform: `translate(${x}px, ${y}px)`,
  }
})

const isGridSlideDrag = (event: DragEvent) =>
  !!draggingSlideId.value &&
  Array.from(event.dataTransfer?.types || []).includes(SLIDE_DRAG_TYPE)

const gridIndexOf = (slideId: string) => {
  const members = appStore.pairForSlide(slideId)?.slideIds ?? [slideId]
  return gridSlides.value.findIndex((slide) => members.includes(slide.id))
}

// The card index the slide would go in front of, or null where letting go
// would leave the order as it is.
const slideInsertionAt = (event: DragEvent, sourceId: string) => {
  const gridEl = slidesGrid.value
  const count = gridSlides.value.length
  const from = gridIndexOf(sourceId)
  if (!gridEl || from < 0) return null
  const box = gridEl.getBoundingClientRect()
  const columns = slideGridColumns.value
  const cellX =
    (event.clientX - box.left + slideGridGap / 2) /
    ((box.width + slideGridGap) / columns)
  const cellY =
    (event.clientY - box.top + slideGridGap / 2) / slideCardRowHeight.value
  const column = Math.min(columns - 1, Math.max(0, Math.floor(cellX)))
  const row = Math.max(0, virtualStartRow.value + Math.floor(cellY))
  const pointed = row * columns + column
  // Past the last card means the end of the schedule.
  const index = Math.min(count - 1, pointed)
  const after = pointed > index || cellX - column >= 0.5
  const at = index + (after ? 1 : 0)
  if (at === from || at === from + 1) return null
  return {
    at,
    row: Math.floor(index / columns),
    column: (index % columns) + (after ? 1 : 0),
  }
}

// Crossing onto a new card refuses the drop until the next dragover unless its
// dragenter is taken too.
const onSlideReorderDragEnter = (event: DragEvent) => {
  if (!isGridSlideDrag(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
}

const onSlideReorderDragOver = (event: DragEvent) => {
  if (!isGridSlideDrag(event)) return
  // A camera card that would pair with the slide has already taken the event.
  const next = event.defaultPrevented
    ? null
    : slideInsertionAt(event, draggingSlideId.value!)
  const shown = slideInsertion.value
  if (
    next?.at !== shown?.at ||
    next?.row !== shown?.row ||
    next?.column !== shown?.column
  ) {
    slideInsertion.value = next
  }
  if (event.defaultPrevented) return
  // Taken even where nothing would move. The browser goes by the last dragover,
  // so refusing over the slide's own place would lose a quick flick away from it.
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
}

const onSlideReorderDragLeave = (event: DragEvent) => {
  const next = event.relatedTarget as Node | null
  if (next && (event.currentTarget as HTMLElement).contains(next)) return
  slideInsertion.value = null
}

const onSlideReorderDrop = (event: DragEvent) => {
  slideInsertion.value = null
  if (event.defaultPrevented || !isGridSlideDrag(event)) return
  event.preventDefault()
  const sourceId = draggingSlideId.value!
  draggingSlideId.value = null
  const target = slideInsertionAt(event, sourceId)
  if (target) moveGridCard(sourceId, target.at)
}

// Holding a slide near the top or bottom of the grid scrolls it, to reach
// slides out of view. dragover keeps firing while the pointer is still.
const slideDragScrollEdge = 40
const onSlideDragAutoScroll = (event: DragEvent) => {
  const scrollEl = slidesScroll.value
  if (!scrollEl || !isGridSlideDrag(event)) return
  const box = scrollEl.getBoundingClientRect()
  const step =
    event.clientY < box.top + slideDragScrollEdge
      ? -12
      : event.clientY > box.bottom - slideDragScrollEdge
        ? 12
        : 0
  // The grid scrolls smoothly, which would restart its easing on every step.
  if (step) scrollEl.scrollBy({ top: step, behavior: "instant" })
}

// Scrolling far enough takes the dragged card out of the page, and then its
// dragend never fires. No pointer moves are sent during a drag, so the first
// one after it means the drag is over.
const endSlideDrag = () => {
  draggingSlideId.value = null
}
watch(draggingSlideId, (slideId) => {
  window.removeEventListener("pointermove", endSlideDrag)
  if (slideId) {
    // Not in the same task as dragstart, which a last pointermove can follow.
    setTimeout(() => {
      if (draggingSlideId.value === slideId)
        window.addEventListener("pointermove", endSlideDrag)
    }, 100)
  } else {
    slideInsertion.value = null
  }
})
onBeforeUnmount(() => {
  window.removeEventListener("pointermove", endSlideDrag)
  draggingSlideId.value = null
})

const scrollToSlide = (slideId?: string) => {
  const scrollEl = slidesScroll.value
  if (!scrollEl || !slideId) return

  // A pair member scrolls to its pair's card.
  const pairId = appStore.pairForSlide(slideId)?.id
  const slideIndex = gridSlides.value.findIndex((slide) =>
    pairId ? appStore.pairForSlide(slide.id)?.id === pairId : slide.id === slideId
  )
  if (slideIndex < 0) return

  const row = Math.floor(slideIndex / slideGridColumns.value)
  const top = row * slideCardRowHeight.value

  if (
    top < scrollEl.scrollTop ||
    top + slideCardRowHeight.value > scrollEl.scrollTop + scrollEl.clientHeight
  ) {
    scrollEl.scrollTop = top
    onSlidesGridScroll()
  }
}

// LISTEN TO EVENTS
// Every handler registered below is taken off the shared emitter when this
// panel unmounts. Without that, leaving the operator page and coming back (for
// example a visit to /update) stacks a second copy of each handler, and one
// "new-song" would then create the slide twice.
const sharedEmitter = useNuxtApp().$emitter as Emitter<any>
const emitterHandlers: [any, (event?: any) => void][] = []
const emitter = {
  on(type: any, handler: (event?: any) => void) {
    sharedEmitter.on(type, handler)
    emitterHandlers.push([type, handler])
  },
}
onBeforeUnmount(() => {
  emitterHandlers.forEach(([type, handler]) => sharedEmitter.off(type, handler))
  emitterHandlers.length = 0
})
const { commitPreview: commitBackgroundPreview } = useBackgroundUploadState()
emitter.on(
  appWideActions.backgroundUploadUpdated,
  ({ slideId, key, localUrl }: BackgroundUploadEvent) => {
    const latest = appStore.activeSlidesById.get(slideId)
    if (!latest) return
    if (localUrl) {
      const updated = commitBackgroundPreview(latest, key, localUrl)
      if (updated) onUpdateInactiveSlide(updated)
    } else if (slideBackgroundKey(latest) === key) {
      // Reuse the editor's save so revision tracking sees the hosted URL update.
      applySlideVersion({ ...latest, updatedAt: new Date().toISOString() })
    }
  }
)
emitter.on("new-slide", () => {
  const newSlide = createTextSlide()
  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
  uploadOfflineSlides()
})

emitter.on(appWideActions.newTimeSlide, () => {
  const newSlide = createTimeSlide()
  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
  broadcastSlideCreated(newSlide)
  uploadOfflineSlides()
})

emitter.on(
  appWideActions.newInterlude,
  (data?: Omit<InterludeSlideData, "id"> | Slide | Slide[]) => {
    // No payload is the Quick Actions panel opening, not a new slide.
    if (!data) return
    // A saved slide (from the library) is copied as it is.
    const saved = Array.isArray(data) ? data[0] : "type" in data ? data : null
    const newSlide = saved
      ? duplicateSlide(saved as Slide)
      : createInterludeSlide(data as Omit<InterludeSlideData, "id">)
    if (!newSlide) return
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
)

emitter.on(
  appWideActions.newCamera,
  (data?: CameraSettings | Slide | Slide[]) => {
    // No payload is the Quick Actions panel opening, not a new slide.
    if (!data) return
    // A saved slide (from the library) is copied as it is.
    const saved = Array.isArray(data) ? data[0] : "type" in data ? data : null
    const newSlide = saved
      ? duplicateSlide(saved as Slide)
      : createCameraSlide(data as CameraSettings)
    if (!newSlide) return
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
)

emitter.on("new-text", (slide: Slide[] | Slide) => {
  let newSlide: Slide | null
  if (slide) {
    const sourceSlide = Array.isArray(slide) ? slide[0] : slide
    newSlide = sourceSlide ? duplicateSlide(sourceSlide) : null
  } else {
    newSlide = createTextSlide()
  }
  if (!newSlide) return

  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
  // Broadcast slide creation immediately for real-time sync
  broadcastSlideCreated(newSlide)
  uploadOfflineSlides()
})

// A template becomes an ordinary slide, so editing, going live, syncing, pairs
// and undo need nothing of their own: a text slide, or a Bible slide when the
// template is made for scripture.
emitter.on(
  appWideActions.newTemplateSlide,
  (payload: { template: Template; text?: string }) => {
    if (!payload?.template) return
    // Words from a transcript line go in as the main text of a text slide.
    if (payload.text) {
      const styled = slideFromTemplate(createTextSlide(), payload.template, {
        text: payload.text,
      })
      makeSlideActive(styled, { goLive: false, newlyCreated: true })
      broadcastSlideCreated(styled)
      uploadOfflineSlides()
      return
    }
    const sample = bibleSampleOf(payload.template)
    const newSlide =
      (sample &&
        applyLook(
          createBibleSlide({
            label: sample.label,
            labelShortFormat: sample.label,
            version: "KJV",
            content: sample.content,
          }),
          payload.template
        )) ||
      slideFromTemplate(createTextSlide(), payload.template)
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
)

// A verse or song keeps its words and takes the template's boxes and
// background. It goes through the same path as any edit, so it is undoable.
emitter.on(
  appWideActions.applyTemplateLook,
  (payload: { slideId: string; template: Template }) => {
    const slide = appStore.activeSlidesById.get(payload?.slideId)
    const restyled = slide && applyLook(slide, payload.template)
    if (!restyled) {
      toast.add({
        icon: "i-bx-info-circle",
        title: "This template cannot restyle that slide",
      })
      return
    }
    onUpdateInactiveSlide(restyled)
    toast.add({ icon: "i-bx-check", title: "New look applied. Undo to go back." })
  }
)

emitter.on("new-bible", async (data: string) => {
  if (data) {
    const scripture = await useScripture(data)
    if (scripture) {
      const newSlide = createBibleSlide(scripture)
      makeSlideActive(newSlide, {
        goLive: true,
        newlyCreated: true,
      })
      appStore.setRecentBibleSearches(data)
      // Broadcast slide creation immediately for real-time sync
      broadcastSlideCreated(newSlide)
      uploadOfflineSlides()
    }
  }
})

emitter.on("update-or-create-bible", async (data: string) => {
  if (!data) return

  // Resolve the shortLabel to a scripture object — needed for both paths
  // to get the human-readable label (e.g. "Genesis 28:19") that gotoVerse expects.
  const scripture = await useScripture(data)
  if (!scripture) return

  // Chosen after the lookup, so it goes by what is on screen now.
  const existingBibleSlide = bibleSlideForScripture(slides.value, {
    isLive: appStore.isSlideLive,
    pairFor: appStore.pairForSlide,
  })

  if (existingBibleSlide) {
    const updatedSlide = updateBibleSlideFromScripture(
      existingBibleSlide,
      scripture
    )
    const slideIndex = slides.value.findIndex(
      (s: Slide) => s.id === updatedSlide.id
    )
    if (slideIndex < 0) return
    appStore.updateSlideInActiveSlides(updatedSlide)
    // A scripture sent to the screen has to be seen, so a hidden Bible slide
    // comes back. After the store update, so the old verse never flashes up.
    const pair = appStore.pairForSlide(updatedSlide.id)
    if (
      pair?.hiddenSlideId === updatedSlide.id &&
      (appStore.isSlideLive(updatedSlide.id) || hasAccessToSlide(updatedSlide))
    ) {
      void updatePair(pair.id, { hiddenSlideId: null })
    }
    makeSlideActive(updatedSlide, { goLive: true, newlyCreated: false })
    updateSlideOnline(updatedSlide)
  } else {
    const newSlide = createBibleSlide(scripture)
    makeSlideActive(newSlide, { goLive: true, newlyCreated: true })
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
  appStore.setRecentBibleSearches(data)
})

emitter.on("new-bible-whole-search", async (data: string) => {
  const scripture = await useScripture(data)
  if (scripture) {
    const newSlide = createBibleSlide(scripture, { fromWholeBibleSearch: true })
    makeSlideActive(newSlide, {
      goLive: false,
      newlyCreated: true,
    })
    appStore.setRecentBibleSearches(data)
    // Broadcast slide creation immediately for real-time sync
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
})

emitter.on("new-hymn", async (data: string) => {
  const hymn = await useHymn(data)
  if (hymn) {
    const newSlide = createHymnSlide(hymn)
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    // Broadcast slide creation immediately for real-time sync
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
})

// A free church's library search results are previews (first verse only).
// Turning one into a slide claims it first: that spends one of the month's
// library songs and returns the full lyrics, or opens the upgrade modal and
// returns null when none are left. Everything else passes straight through.
const { claimSong, getSongById } = useSongs()
const { songsLeft } = useUsageQuotas()
const claimIfPreview = async (song: Song): Promise<Song | null> =>
  song?.isPreview ? await claimSong(song) : song

// Spins the picked song's row (ActionCard) while `work` runs, so a slow claim
// or slide build reads as "on its way" rather than a dead click. Not held
// across the setlist question: that wait is the operator's, not ours.
const whileSongPending = async <T>(
  song: Song | undefined,
  work: () => Promise<T>
): Promise<T> => {
  const songId = (song as any)?._id as string | undefined
  setSongPending(songId, true)
  try {
    return await work()
  } finally {
    setSongPending(songId, false)
  }
}

emitter.on(appWideActions.newSongSetlist, (picked?: Song) =>
  whileSongPending(picked, async () => {
    if (picked?.isPreview && navigator.onLine && songsLeft.value !== 0) {
      return await addPreviewSetlistThenClaim(picked)
    }
    let song = picked
    if (song) {
      const claimed = await claimIfPreview(song)
      if (!claimed) return
      song = claimed
    }
    reportSongSearchPick(song)
    const resolvedSong = song ? await useSong(song) : undefined
    const newSlide = await createSongSetlistSlide(resolvedSong || undefined)
    makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  })
)

const getRelevantSongSetlist = () => {
  if (activeSlide.value?.type === slideTypes.songSetlist) {
    return activeSlide.value
  }
  return slides.value?.find((slide) => slide.type === slideTypes.songSetlist)
}

const addSongAsSeparateSlide = (song: Song) => {
  const newSlide = createSongSlide(song)
  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
  saveSlide(newSlide)
  broadcastSlideCreated(newSlide)
  uploadOfflineSlides()
}

// A library result is a preview until it is claimed, and the claim is a round
// trip. Rather than make the operator wait on it, the slide goes onto the
// schedule at once from the preview verse and the claim fills in the rest
// (`data` is what verse navigation reads) a moment later.
//
// The slide is not saved or broadcast until the claim lands. If the claim is
// refused (quota, daily ceiling, error) the slide is dropped again: the API
// treats a song one of the church's slides uses as already unlocked, so a
// slide left behind would hand the full lyrics over without spending a claim.
const addPreviewSongThenClaim = async (picked: Song) => {
  const preview = await useSong({ ...picked })
  if (!preview) return
  reportSongSearchPick(picked)

  const slide = createSongSlide(preview)
  const previewContents = JSON.stringify(slide.contents)
  makeSlideActive(slide, { goLive: false, newlyCreated: true })

  const claimed = await claimSong(picked)
  if (!claimed) {
    await deleteSlide(slide.id, false)
    return
  }

  const current = slides.value.find((item) => item.id === slide.id)
  const full = await useSong(
    { ...claimed },
    (current || slide).slideStyle?.linesPerSlide
  )
  // Deleted while the claim was out: nothing else to fill in.
  if (!current) return

  const updated: Slide = { ...current, data: full || current.data }
  // Replace what is on the slide only if it is still what the preview made.
  // The preview's opening verse is normally the song's own, and an edit made
  // in the meantime wins over it.
  const openingVerse = full?.verses?.[0]?.trim()
  if (
    openingVerse &&
    current.title === "Verse 1" &&
    JSON.stringify(current.contents) === previewContents
  ) {
    const contents = useSlideContent(updated, full as Song, openingVerse)
    if (JSON.stringify(contents) !== previewContents) {
      updated.contents = contents
      updated.slideStyle = {
        ...updated.slideStyle,
        fontSize: Number(useScreenFontSize(openingVerse)),
      }
    }
  }

  appStore.updateSlideInActiveSlides(updated)
  if (activeSlide.value?.id === updated.id) activeSlide.value = updated
  if (appStore.currentState.liveSlideId === updated.id) {
    updateLiveOutput(updated)
  }

  saveSlide(updated)
  if (updated._id) {
    // Something else already uploaded it while the claim was out.
    updateSlideOnline(updated)
  } else {
    broadcastSlideCreated(updated)
    uploadOfflineSlides()
  }
}

// Where a preview song sits in a setlist, found by id because the operator may
// have moved it while the claim was out. -1 when it is not there (any more).
const previewItemIndex = (slide: Slide, songKey: string) =>
  getSetlistData(slide).songs.findIndex(
    (item) => item.songId === songKey && item.song?.isPreview
  )

// One version of a setlist with its preview song settled: the full song in
// its place, or the item taken out again when the claim was refused (the
// setlist slide carries its active song's id as `songId`, which the API reads
// as "this church already uses the song").
const settleSetlistVersion = async (
  slide: Slide,
  songKey: string,
  claimed: Song | null
): Promise<Slide> => {
  const index = previewItemIndex(slide, songKey)
  if (index < 0) return slide
  const data = getSetlistData(slide)
  if (!claimed) return (await removeSongFromSetlist(slide, index)) || slide
  return await refreshSongSetlistSlide(
    {
      ...slide,
      data: {
        ...data,
        songs: data.songs.map((item, i) =>
          i === index ? { ...item, song: claimed } : item
        ),
      },
    },
    { activeSongIndex: data.activeSongIndex }
  )
}

// Settles a preview song sitting in a setlist once its claim has answered.
const settlePreviewInSetlist = async (
  slideId: string,
  picked: Song,
  claimed: Song | null
): Promise<Slide | null> => {
  const songKey = (picked as any)._id || picked.id
  const current = slides.value.find((item) => item.id === slideId)
  if (!current) return null
  const updated = await settleSetlistVersion(current, songKey, claimed)
  if (updated === current) return current

  appStore.updateSlideInActiveSlides(updated)
  if (activeSlide.value?.id === updated.id) activeSlide.value = updated
  if (appStore.currentState.liveSlideId === updated.id) {
    updateLiveOutput(updated)
  }
  return updated
}

// Same idea as addPreviewSongThenClaim, for a song going into a setlist that
// already exists. The edit stays local until the claim lands.
const addPreviewSongToSetlistThenClaim = async (
  picked: Song,
  setlistSlide: Slide
) => {
  const withPreview = await appendSongToSetlist(setlistSlide, { ...picked })
  if (!withPreview) return
  reportSongSearchPick(picked)

  appStore.updateSlideInActiveSlides(withPreview)
  makeSlideActive(withPreview, { goLive: false, newlyCreated: false })
  updateLiveOutput(withPreview)
  toast.add({
    icon: "i-lucide-list-music",
    title: `${picked.title} added to setlist`,
  })

  const claimed = await claimSong(picked)
  const settled = await settlePreviewInSetlist(withPreview.id, picked, claimed)
  if (!settled) return
  // Recorded only now: until the claim lands the setlist holds a preview,
  // which an undo step must never carry.
  if (claimed) recordSlideEdit(setlistSlide, settled)
  updateSlideOnline(settled)
}

// A brand new setlist opened with a library song: the setlist appears at once
// and is saved only once the claim lands (dropped again if it is refused).
const addPreviewSetlistThenClaim = async (picked: Song) => {
  const preview = await useSong({ ...picked })
  const newSlide = await createSongSetlistSlide(preview || undefined)
  reportSongSearchPick(picked)
  makeSlideActive(newSlide, { goLive: false, newlyCreated: true })

  const claimed = await claimSong(picked)
  if (!claimed) {
    await deleteSlide(newSlide.id, false)
    return
  }

  const settled = await settlePreviewInSetlist(newSlide.id, picked, claimed)
  if (!settled) return
  if (settled._id) {
    updateSlideOnline(settled)
  } else {
    broadcastSlideCreated(settled)
    uploadOfflineSlides()
  }
}

const addSongToSetlist = async (setlistSlide: Slide, song: Song) => {
  const updatedSlide = await appendSongToSetlist(setlistSlide, song)
  if (!updatedSlide) return

  recordSlideEdit(setlistSlide, updatedSlide)
  appStore.updateSlideInActiveSlides(updatedSlide)
  makeSlideActive(updatedSlide, { goLive: false, newlyCreated: false })
  updateLiveOutput(updatedSlide)
  updateSlideOnline(updatedSlide)
  toast.add({
    icon: "i-lucide-list-music",
    title: `${song.title} added to setlist`,
  })
}

emitter.on("new-song", async (data: Song) => {
  if (data) {
    // A second click on a row that is still spinning adds nothing.
    if (isSongPending((data as any)?._id)) return

    // Straight onto the schedule, claim in the background. Where the song
    // goes is still asked first (instant, and skipped when the operator ticked
    // "don't ask again"), so closing the prompt never spends a claim. Not
    // offline (the claim cannot run) or with the allowance known to be spent:
    // those claim first, so a song already claimed still works and a refusal
    // shows its modal without a slide appearing and vanishing.
    if (data.isPreview && navigator.onLine && songsLeft.value !== 0) {
      let destination: "setlist" | "separate" | null = "separate"
      if (getRelevantSongSetlist()) destination = await askSongDestination(data)
      if (!destination) return
      // Looked up again: the prompt can stay open for a while.
      const target =
        destination === "setlist" ? getRelevantSongSetlist() : undefined
      await whileSongPending(data, () =>
        target
          ? addPreviewSongToSetlistThenClaim(data, target)
          : addPreviewSongThenClaim(data)
      )
      return
    }

    const song = await whileSongPending(data, async () => {
      const claimed = await claimIfPreview(data)
      if (!claimed) return null
      reportSongSearchPick(claimed)
      return await useSong(claimed)
    })
    if (song) {
      const setlistSlide = getRelevantSongSetlist()

      if (!setlistSlide) {
        addSongAsSeparateSlide(song)
        return
      }

      // With a setlist already in the schedule the song could reasonably go
      // either way, so ask — unless the operator has already answered once and
      // ticked "don't ask again" for this session.
      const destination = await askSongDestination(song)
      if (!destination) return

      if (destination === "setlist") {
        whileSongPending(data, () => addSongToSetlist(setlistSlide, song))
      } else {
        addSongAsSeparateSlide(song)
      }
    }
  }
})

// Pillar's Apply: the server has claimed and created the songs; the slides are
// built here with the app's own builders (a setlist the way a template's is)
// and saved like a song added by hand, under the ids Apply reserved, so a
// repeated Apply finds them already there.
/** Builds a slide Pillar describes (not a song) with the app's own builders, like a schedule template does. */
const buildPillarSpecSlide = async (spec: PillarSlideSpec): Promise<Slide> => {
  switch (spec.kind) {
    case "text": {
      const slide = createTextSlide()
      slide.layout = slideLayoutTypes.full_text
      slide.contents = ["", textSlideHtml(spec)]
      slide.name = slideTitle(spec)
      return slide
    }
    case "scripture": {
      // The church's own Bible version, unless they asked Pillar for another.
      const scripture = await useScripture(spec.ref, spec.version)
      if (!scripture) {
        if (spec.version) throw new PillarApplyError(`Couldn't add ${spec.label} from ${spec.version}. Download ${spec.version} in Bible settings, then select Try again.`, "scripture_unavailable")
        const version = appStore.currentState.settings.defaultBibleVersion || "KJV"
        throw new PillarApplyError(`Couldn't add ${spec.label} from ${version}. Check your Bible version in Settings, then select Try again.`, "scripture_unavailable")
      }
      return createBibleSlide(scripture, { source: "pillar" })
    }
    case "hymn": {
      // From this device's copy of the hymnal, as Display Hymns adds it.
      const hymn = await useHymn(spec.number)
      if (!hymn) throw new PillarApplyError(`Couldn't add hymn ${spec.number}, “${spec.title}”. The hymnal may still be downloading. Select Try again in a moment.`, "hymn_unavailable")
      return createHymnSlide(hymn)
    }
    case "countdown": {
      const time = countdownTime(spec.minutes, spec.seconds)
      // A countdown's label goes into the slide's HTML as it is, so escape it.
      return createCountdownSlide({ id: useObjectID(), time, timeLeft: time, content: escapeHtml(spec.label) } as Countdown)
    }
    case "video": {
      // Named and pictured the way Add Media does it.
      const { title, thumbnail } = await fetchExternalVideoDetails(spec.url, spec.provider)
      return createMediaSlide({ isExternal: true, url: spec.url, type: spec.provider, name: title, thumbnail } as unknown as ExtendedFileT & { isExternal: boolean })
    }
    case "time":
      return createTimeSlide(spec.label ?? "")
    case "library": {
      // A copy, as the Library panel adds one; the saved slide stays in the Library.
      let item = await getLibraryItem(spec.slideId)
      if (!item) {
        await fetchSavedSlides()
        item = await getLibraryItem(spec.slideId)
      }
      const copy = libraryCopy(item?.content as Slide | undefined, duplicateSlide)
      if (!copy) throw new PillarApplyError(`Couldn't find “${spec.name}” in your library. It may have been removed.`, "library_unavailable")
      return copy
    }
    case "interlude":
      return createInterludeSlide(pillarInterludeData(spec))
  }
}

// The church's templates and the starters, read once per Apply that needs them.
const { loadStarters, loadChurchTemplates } = useTemplates()
const pillarTemplates = async () => [...(await loadChurchTemplates()), ...(await loadStarters())]

const buildPillarSlide = async (toAdd: PillarAddSlidesRequest["slides"][number]): Promise<Slide> => {
  if ("slide" in toAdd) {
    const slide = await buildPillarSpecSlide(toAdd.slide)
    const templateId = "template" in toAdd.slide ? toAdd.slide.template : undefined
    return templateId ? withTemplateLook(slide, templateId, await pillarTemplates(), applyLook) : slide
  }
  if ("song" in toAdd) {
    const resolved = await useSong({ ...toAdd.song })
    return createSongSlide(resolved || toAdd.song, "pillar")
  }
  const [first, ...rest] = toAdd.songs
  let setlist = await createSongSetlistSlide(first)
  for (const song of rest) setlist = (await appendSongToSetlist(setlist, song, { position: "end" })) ?? setlist
  return setlist
}

/**
 * Puts a different song on a song slide that's already in the schedule. The
 * slide keeps its id, place, background and name (if someone renamed it);
 * the song, its words and its auto-name change. Saved like any other edit.
 */
const swapPillarSong = async ({ slideId, song }: SlideToSwap) => {
  const existing = slides.value.find((slide) => slide.id === slideId)
  if (!existing) throw new Error("A song slide Pillar was asked to swap is no longer in the schedule.")
  if (existing.songId === (song._id || song.id)) return
  const resolved = await useSong({ ...song })
  const built = createSongSlide(resolved || song, "pillar")
  onUpdateInactiveSlide({
    ...existing,
    songId: built.songId,
    data: built.data,
    contents: built.contents,
    title: built.title,
    name: existing.customName ? existing.name : built.name,
    slideStyle: { ...existing.slideStyle, fontSize: built.slideStyle?.fontSize },
  })
}

/**
 * Gives a setlist already in the schedule the songs Pillar drafted, in that order. Songs it already has keep their
 * item (so their place in the song and the setlist's look stay); songs Pillar claimed or created are added. The
 * slide keeps its id, place, name and look. Saved like a song swap.
 */
// A song the setlist keeps but this window's copy doesn't have (a teammate's edit
// that hasn't arrived yet): taken from another slide in the schedule, or else the
// church's song from the API. Never a library preview, which would show one verse.
const keptSetlistSong = async (songId: string): Promise<Song | null> => {
  const named = (song?: Song) => !!song && [song._id, song.id].includes(songId)
  for (const slide of slides.value) {
    if (slide.type === slideTypes.songSetlist) {
      const item = getSetlistData(slide).songs.find((candidate) => candidate.songId === songId || named(candidate.song))
      if (item?.song) return item.song
    } else if (slide.type === slideTypes.song && named(slide.data as Song)) {
      return slide.data as Song
    }
  }
  const fetched = await getSongById(songId)
  return fetched && !fetched.isPreview ? fetched : null
}

const editPillarSetlist = async ({ slideId, entries }: SlideToSetlist) => {
  const existing = slides.value.find((slide) => slide.id === slideId)
  if (!existing || existing.type !== slideTypes.songSetlist) {
    throw new PillarApplyError("A setlist Pillar was asked to change is no longer in the schedule.", "slide_unavailable")
  }
  const current = getSetlistData(existing).songs
  const plan = planSetlistSongs(
    current.map((item) => [item.songId, item.song?._id, item.song?.id].filter((id): id is string => !!id)),
    entries.map((entry) => entry.songId)
  )
  const linesPerSlide = existing.slideStyle?.linesPerSlide ?? appStore.currentState.settings.slideStyles.linesPerSlide
  const items = []
  for (const [index, step] of plan.entries()) {
    if ("keep" in step) {
      items.push(current[step.keep]!)
      continue
    }
    const song = entries[index]?.song ?? (await keptSetlistSong(step.add))
    if (!song) throw new PillarApplyError("This setlist changed on another computer. Wait a moment for it to arrive, then select Try again.", "slide_not_saved")
    const item = await createSetlistItem(song, linesPerSlide)
    if (!item) throw new PillarApplyError(`Couldn't load “${song.title}” for the setlist. Select Try again.`, "slide_not_saved")
    items.push(item)
  }
  const updated = await reorderSetlistSongs(existing, items)
  if (!updated) throw new PillarApplyError("Couldn't change the setlist. Select Try again.", "slide_not_saved")
  onUpdateInactiveSlide({ ...updated, name: existing.customName ? existing.name : updated.name })
}

/** A slide's content changed the way Pillar drafted it, by the slide's kind. */
const pillarContentEdit = async (slide: Slide, content: PillarContentEdit): Promise<Slide> => {
  if (content.kind === "text" && slide.type === slideTypes.text) {
    return { ...slide, contents: pillarTextEditContents(slide, content), name: slide.customName ? slide.name : slideTitle(content) }
  }
  if (content.kind === "interlude" && slide.type === slideTypes.interlude && slide.data) {
    const current = slide.data as InterludeSlideData
    const looks = pillarInterludeData({
      heading: content.heading ?? current.heading,
      subtitle: content.subtitle ?? current.subtitle,
      variant: content.variant ?? current.variant,
      theme: content.theme ?? current.themeId ?? undefined,
    })
    const data = { ...current, heading: looks.heading, subtitle: looks.subtitle, variant: looks.variant, themeId: content.theme ? looks.themeId : current.themeId }
    const rebuilt = withInterludeData(slide, data)
    return slide.customName ? { ...rebuilt, name: slide.name } : rebuilt
  }
  if (content.kind === "scripture" && slide.type === slideTypes.bible) {
    const ref = content.ref ?? (slide.data as Scripture | undefined)?.labelShortFormat
    if (!ref) throw new PillarApplyError(`Pillar needs the passage to change “${slide.name}”. Ask it with the reference.`, "scripture_unavailable")
    const version = content.version ?? slide.slideStyle?.bibleVersion
    const scripture = await useScripture(ref, version)
    if (!scripture) {
      const shown = version || appStore.currentState.settings.defaultBibleVersion || "KJV"
      throw new PillarApplyError(`Couldn't load ${content.label ?? slide.title ?? "that passage"} from ${shown}. Check your Bible version in Settings, then select Try again.`, "scripture_unavailable")
    }
    const updated = updateBibleSlideFromScripture(slide, scripture)
    const withVersion = content.version ? { ...updated, slideStyle: { ...updated.slideStyle, bibleVersion: content.version } } : updated
    return slide.customName ? { ...withVersion, name: slide.name } : withVersion
  }
  if (content.kind === "countdown" && slide.type === slideTypes.countdown) {
    const current = (slide.data ?? {}) as Countdown
    // A new length can be minutes, seconds or both; with neither, the slide keeps the one it has.
    const newLength = content.minutes !== undefined || content.seconds !== undefined
    const time = newLength ? countdownTime(content.minutes ?? 0, content.seconds ?? 0) : current.time
    const data = {
      ...current,
      time,
      timeLeft: newLength ? time : current.timeLeft,
      remainingMs: newLength ? undefined : current.remainingMs,
      content: content.label !== undefined ? escapeHtml(content.label) : current.content,
    }
    const next = { ...slide, data }
    return { ...next, contents: useSlideContent(next, data), name: slide.customName ? slide.name : `${time?.replace("00:", "")}` }
  }
  if (content.kind === "time" && slide.type === slideTypes.time) {
    const data = { ...((slide.data ?? {}) as TimeSlideData), label: content.label }
    const next = { ...slide, data }
    return { ...next, contents: useSlideContent(next, data) }
  }
  if (content.kind === "hymn" && slide.type === slideTypes.hymn) {
    const hymn = await useHymn(content.number)
    if (!hymn) throw new PillarApplyError(`Couldn't load hymn ${content.number}, “${content.title}”. The hymnal may still be downloading. Select Try again in a moment.`, "hymn_unavailable")
    const built = createHymnSlide(hymn, { silent: true })
    return {
      ...slide,
      songId: built.songId,
      hasChorus: built.hasChorus,
      title: built.title,
      hymnVerseIndex: built.hymnVerseIndex,
      hymnSubVerseIndex: built.hymnSubVerseIndex,
      hymnSubVerseTotal: built.hymnSubVerseTotal,
      data: built.data,
      contents: built.contents,
      name: slide.customName ? slide.name : built.name,
      slideStyle: { ...slide.slideStyle, fontSize: built.slideStyle?.fontSize },
    }
  }
  throw new PillarApplyError(`“${slide.name}” has changed since Pillar drafted this edit.`, "slide_changed")
}

/**
 * Builds a slide with Pillar's change, in the order the editor would make it:
 * a template's look and any reset to automatic layout first, then the words,
 * style, background and explicit boxes. Nothing is saved here.
 */
const buildPillarEdit = async (existing: Slide, { edit, boxIdPrefix }: SlideToEdit, templates: Map<string, Template>): Promise<Slide> => {
  const change = normalizePillarEdit(edit)
  if (change.type !== existing.type) throw new PillarApplyError(`“${existing.name}” has changed since Pillar drafted this edit.`, "slide_changed")
  let slide = existing
  if (change.addBoxes && slide.slideStyle?.textBoxes?.some((box) => box.id.startsWith(boxIdPrefix))) {
    // Rebuild the boxes owned by this draft if the slide saved on a previous attempt.
    const textBoxes = slide.slideStyle.textBoxes.filter((box) => !box.id.startsWith(boxIdPrefix))
    slide = { ...slide, slideStyle: { ...slide.slideStyle, textBoxes } }
  }
  if (change.template) {
    const template = templates.get(change.template)
    const looked = template && applyLook(slide, template)
    if (!looked) throw new PillarApplyError(`The “${change.templateName ?? "chosen"}” template can't restyle “${existing.name}”.`, "template_unavailable")
    slide = looked
  }
  if (change.autoLayout) {
    const { textBoxes: _boxes, ...style } = slide.slideStyle ?? {}
    slide = { ...slide, slideStyle: style }
  }
  if (change.content) slide = await pillarContentEdit(slide, change.content)
  if (change.style) slide = { ...slide, slideStyle: { ...slide.slideStyle, ...pillarStylePatch(change.style) } }
  if (change.background) slide = pillarBackground(slide, change.background)
  if (change.boxes) slide = { ...slide, slideStyle: { ...slide.slideStyle, textBoxes: pillarTextBoxes(slide, change.boxes, "replace") } }
  if (change.addBoxes) {
    const textBoxes = pillarTextBoxes(slide, change.addBoxes, "add", (index) => `${boxIdPrefix}${index}`)
    slide = { ...slide, slideStyle: { ...slide.slideStyle, textBoxes } }
  }
  return slide
}

/** The templates Pillar's edits name, loaded once and checked before anything changes. */
const pillarEditTemplates = async (edits: SlideToEdit[]) => {
  const templates = new Map<string, Template>()
  if (!edits.some(({ edit }) => normalizePillarEdit(edit).template)) return templates
  for (const template of await pillarTemplates()) templates.set(template._id, template)
  return templates
}

const pillarEditMatches = (expected: Slide, actual?: Slide | null) =>
  !!actual && pillarEditFingerprint(expected) === pillarEditFingerprint(actual)

const getPillarEditTarget = (slideId: string) => {
  const slide = appStore.activeScheduleSlides.find((item) => item.id === slideId)
  if (!slide?._id) {
    throw new PillarApplyError("A slide Pillar was asked to change is unavailable in the schedule.", "slide_unavailable")
  }
  return { slide, serverId: slide._id }
}

const savePillarSlideVersion = async (slide: Slide, updated: Slide, serverId: string) => {
  const slideId = slide.id
  const churchId = authStore.user?.churchId
  if (!churchId) throw new PillarApplyError("Sign in again to save Pillar's edits.", "auth_required")

  if (pillarEditMatches(updated, slide)) {
    // The visible words may be from a previous attempt that is still pending.
    queueSlideEdit(slide)
  } else {
    const stamped = { ...updated, updatedAt: new Date().toISOString() }
    recordSlideEdit(slide, stamped)
    applySlideVersion(stamped, queueSlideEdit)
  }
  if (online.value) {
    // Bypass the typing throttle but keep the same revision and conflict
    // handling. Draft completion only checks that the existing slide exists.
    const result = await savePendingSlide(churchId, slide.scheduleId, slideId, serverId)
    if (result.status === "saved" && pillarEditMatches(updated, result.slide)) {
      appStore.setLastSynced(new Date().toISOString())
      return
    }
    if (result.status === "conflict" || hasSlideConflict(serverId)) {
      throw new PillarApplyError(`Resolve the two versions of “${slide.name}”, then try the Pillar draft again.`, "slide_conflict")
    }
    if (result.status === "skipped") {
      // A retry or another save may already have acknowledged these words.
      const record = await useSlideRepository().getStoredSlide(slide.scheduleId, slideId)
      if (
        record?.serverId === serverId &&
        record.syncState === "synced" &&
        !record.resyncRequestedAt &&
        !record.deletedAt &&
        pillarEditMatches(updated, record.slide)
      ) return
    }
    if (result.status === "missing") {
      appStore.removeActiveSlide(slide)
      throw new PillarApplyError(`“${slide.name}” is no longer in the schedule.`, "slide_unavailable")
    }
  } else {
    await flushSlideShadowWrites()
  }
  throw new PillarApplyError(`Pillar couldn't confirm the edit to “${slide.name}” was saved. Select Try again.`, "slide_not_saved")
}

const editPillarSlide = async (edit: SlideToEdit, templates: Map<string, Template>) => {
  const { slide, serverId } = getPillarEditTarget(edit.slideId)
  const updated = await buildPillarEdit(slide, edit, templates)
  await savePillarSlideVersion(slide, updated, serverId)
}

/**
 * Checks Pillar's new looks before anything changes: each slide is still
 * there, and its template exists and can style it. Gives back the templates.
 */
const checkPillarRestyles = async (restyles: SlideToRestyle[]) => {
  const templates = new Map<string, Template>()
  if (!restyles.length) return templates
  for (const template of await pillarTemplates()) templates.set(template._id, template)
  for (const { slideId, template, templateName } of restyles) {
    const { slide } = getPillarEditTarget(slideId)
    const found = templates.get(template)
    if (!found || !applyLook(slide, found)) throw new PillarApplyError(`The “${templateName}” template can't restyle “${slide.name}”.`, "template_unavailable")
  }
  return templates
}

/** Saves and confirms the new template look just like any other Pillar edit. */
const restylePillarSlide = async ({ slideId, template, templateName }: SlideToRestyle, templates: Map<string, Template>) => {
  const { slide, serverId } = getPillarEditTarget(slideId)
  const found = templates.get(template)
  const restyled = found && applyLook(slide, found)
  if (!restyled) throw new PillarApplyError(`The “${templateName}” template can't restyle “${slide.name}”.`, "template_unavailable")
  await savePillarSlideVersion(slide, restyled, serverId)
}

/** Saves one final slide order, including any moved pairs, before telling teammates. */
const savePillarMoves = async (moves: SlideToMove[], scheduleId: string | undefined) => {
  if (!moves.length) return
  if (!scheduleId || appStore.currentState.activeSchedule?._id !== scheduleId) {
    throw new PillarApplyError("Open the original schedule, then try the Pillar draft again.", "schedule_changed")
  }
  const current = slides.value
  const initialOrder = current.map((slide) => slide.id)
  let order = initialOrder
  for (const { slideId, position } of moves) {
    getPillarEditTarget(slideId)
    const pair = appStore.pairForSlide(slideId)?.slideIds ?? []
    order = movedOrder(order, slideId, position, pair)
  }
  const positions = new Map(order.map((id, index) => [id, index]))
  try {
    await batchUpdateSlides(current.map((slide) => ({ _id: slide._id, index: positions.get(slide.id)! })), { required: true, scheduleId })
  } catch {
    throw new PillarApplyError("Pillar couldn't save the new slide order. Select Try again.", "slide_order_not_saved")
  }
  const latest = slides.value
  // Keep any slide edits made while saving, and let newer reorders take precedence.
  if (appStore.currentState.activeSchedule?._id !== scheduleId ||
    latest.length !== initialOrder.length ||
    latest.some((slide, index) => slide.id !== initialOrder[index])) return
  const byId = new Map(latest.map((slide) => [slide.id, slide] as const))
  appStore.replaceScheduleActiveSlides(order.map((id, index) => ({ ...byId.get(id)!, index })))
  void broadcastSlideUpdate("reorder-slides", { slideOrder: order, reorderedByName: authStore.user?.fullname || "Anonymous" })
  recordScheduleMoves(initialOrder, order, scheduleId)
}

// Puts the schedule in `order`, the way the moves were saved. Slides that came
// or went since are kept in place at the end instead of being lost, and false
// comes back when the order is already what was asked.
const applyScheduleOrder = (wanted: string[], scheduleId: string) => {
  if (appStore.currentState.activeSchedule?._id !== scheduleId) return false
  const current = slides.value
  const byId = new Map(current.map((slide) => [slide.id, slide] as const))
  const order = [
    ...wanted.filter((id) => byId.has(id)),
    ...current.map((slide) => slide.id).filter((id) => !wanted.includes(id)),
  ]
  if (order.every((id, index) => id === current[index]?.id)) return false
  const reordered = order.map((id, index) => ({ ...byId.get(id)!, index }))
  slideEditGeneration += 1
  appStore.replaceScheduleActiveSlides(reordered)
  // Only each slide's place, as savePillarMoves saves it, so an older copy of a slide never overwrites a teammate's edit.
  void batchUpdateSlides(reordered.map((slide) => ({ _id: slide._id, index: slide.index })), { scheduleId })
  void broadcastSlideUpdate("reorder-slides", { slideOrder: order, reorderedByName: authStore.user?.fullname || "Anonymous" })
  return true
}

const recordScheduleMoves = (before: string[], after: string[], scheduleId: string) => {
  recordUndoStep({
    label: "Move slides",
    undo: () => applyScheduleOrder(before, scheduleId),
    redo: () => applyScheduleOrder(after, scheduleId),
  })
}

// Moves a card in front of the card at `at` (the end of the schedule when there
// is none). A pair's slides move together.
const moveGridCard = (slideId: string, at: number) => {
  const scheduleId = currentState.value.activeSchedule?._id
  if (!scheduleId) return
  const before = slides.value.map((slide) => slide.id)
  const moving = appStore.pairForSlide(slideId)?.slideIds ?? [slideId]
  const target = gridSlides.value[at]
  if (target && moving.includes(target.id)) return
  const rest = before.filter((id) => !moving.includes(id))
  const insertion = target ? rest.indexOf(target.id) : rest.length
  const after = [
    ...rest.slice(0, insertion),
    ...before.filter((id) => moving.includes(id)),
    ...rest.slice(insertion),
  ]
  if (!applyScheduleOrder(after, scheduleId)) return
  recordScheduleMoves(before, after, scheduleId)
  usePosthogCapture("SLIDES_REORDERED", {
    slideCount: after.length,
    source: "preview_grid",
  })
}

const movePreparationSlide = (index: number, direction: -1 | 1) => {
  const card = gridSlides.value[index]
  if (!card || !gridSlides.value[index + direction]) return
  moveGridCard(card.id, direction === 1 ? index + 2 : index - 1)
}

emitter.on(appWideActions.pillarAddSlides, async ({ slides: toAdd, swaps = [], setlists = [], edits = [], restyles = [], moves = [], done }: PillarAddSlidesRequest) => {
  const scheduleId = appStore.currentState.activeSchedule?._id
  try {
    const editTemplates = await pillarEditTemplates(edits)
    for (const edit of edits) await buildPillarEdit(getPillarEditTarget(edit.slideId).slide, edit, editTemplates)
    const templates = await checkPillarRestyles(restyles)
    for (const { slideId } of moves) getPillarEditTarget(slideId)
    for (const { slideId } of setlists) getPillarEditTarget(slideId)
    // Built before anything changes, so a slide that can't be built leaves the schedule as it was.
    const alreadyThere = new Set(slides.value.map((slide) => slide.id))
    let addingCountdown = false
    await placePillarSlides(toAdd, {
      has: (slideId) => slides.value.some((slide) => slide.id === slideId),
      build: async (item) => {
        const slide = await buildPillarSlide(item)
        if (slide.type === slideTypes.countdown && slide.slideMode !== "overlay") {
          const occupied = addingCountdown || freeCountdownFor(slide.scheduleId)
          if (occupied && !hasAccessToFeature("additional-countdown")) {
            throw new PillarApplyError(
              "This schedule can have one countdown on Free. Edit the existing countdown or upgrade to Teams to add another.",
              "teams_required"
            )
          }
          addingCountdown = true
        }
        return slide
      },
      insert: (newSlide, { position }) => {
        insertSlideAt(newSlide, insertionIndex(slides.value, position))
        if (savesToLibrary(newSlide)) saveSlide(newSlide)
        broadcastSlideCreated(newSlide)
      },
    })
    // One undo step for everything this reply added. A retry finds them
    // already there, so it records nothing the second time.
    const added = toAdd.filter(({ slideId }) => !alreadyThere.has(slideId)).map(({ slideId }) => appStore.activeSlidesById.get(slideId)).filter((slide): slide is Slide => !!slide)
    if (added.length) recordSlideMembership("Add slides", added, true)
    for (const swap of swaps) await swapPillarSong(swap)
    for (const setlist of setlists) await editPillarSetlist(setlist)
    for (const edit of edits) await editPillarSlide(edit, editTemplates)
    for (const restyle of restyles) await restylePillarSlide(restyle, templates)
    await uploadOfflineSlides()
    if (moves.length && toAdd.some(({ slideId }) => !appStore.activeSlidesById.get(slideId)?._id)) {
      throw new PillarApplyError("The new slides are still saving. Select Try again to finish the slide order.", "slides_not_saved")
    }
    await savePillarMoves(moves, scheduleId)
    done()
  } catch (error) {
    done(error)
  }
})

emitter.on("new-song-search", (query: string) => {
  // Do nothing
})

emitter.on("new-media", async (data: ExtendedFileT[]) => {
  if (data && data?.length > 0) {
    let newSlides: Slide[]

    if (
      (data?.[0] as ExtendedFileT & { fromTemplate?: boolean })?.fromTemplate
    ) {
      newSlides = data as unknown as Slide[]
      newSlides.forEach((slide) => {
        delete slide._id
        slide.id = useObjectID()
      })
    } else {
      newSlides = createMultipleMediaSlides(data)
    }

    // Append new slides immediately so the current user sees them right away
    newSlides.forEach((slide) => {
      appStore.appendActiveSlide(slide)
    })

    // NOTE: Do NOT call uploadOfflineSlides() here for media slides.
    // createMultipleMediaSlides handles: upload → patch URLs → batchCreateSlides
    // → socket broadcast entirely in its own background flow. Calling
    // uploadOfflineSlides() here would race against that flow and send
    // batchCreateSlides with blob: URLs before the images have been uploaded.
  }
})

emitter.on(
  "new-presentation",
  async (
    payload:
      | {
          fileName?: string
          presentationObjects?: PresentationObject[]
          fromImport?: boolean
        }
      | Slide[]
  ) => {
    // A saved slide (from the library) is rebuilt from its pages, so the copy
    // gets its own id and local page storage, but points at the pages already
    // in the cloud instead of uploading them again.
    const saved = Array.isArray(payload) ? payload[0] : null
    const data = saved
      ? {
          // createPresentationSlide strips an extension, so give it one.
          fileName: `${saved.name || "Presentation"}.pdf`,
          // Copies: the pages are rewritten to this device's URLs, which must
          // not reach the library item they came from.
          presentationObjects: saved.presentationObjects?.map((obj) => ({
            ...obj,
          })),
        }
      : (payload as Exclude<typeof payload, Slide[]>)
    if (!data?.presentationObjects?.length || !data.fileName) return

    const newSlide = createPresentationSlide(
      data.fileName,
      data.presentationObjects,
      { reuseHostedPages: !!saved }
    )

    appStore.appendActiveSlide(newSlide)
  }
)

emitter.on("new-active-slide", (data: Slide) => {
  if (data) {
    makeSlideActive(data, { goLive: false, newlyCreated: true })
  }
})

emitter.on("new-countdown", (data: Countdown) => {
  if (data) {
    // Reuse the free slot, including its saved id, so syncing cannot bring
    // back the old countdown or remove other slides from a lapsed Teams plan.
    const canAddMore = hasAccessToFeature("additional-countdown")
    if (!canAddMore) {
      const existing = freeCountdownFor(appStore.currentState.activeSchedule?._id ?? "")
      if (existing) {
        const goLive = activeSlide.value?.id === existing.id
        stopCountdown()
        const updated = {
          ...existing,
          data,
          contents: useSlideContent(existing, data),
          slideStyle: { ...existing.slideStyle, isMediaPlaying: false },
        }
        if (!existing.customName) updated.name = useSlideName(updated)
        onUpdateSlide(updated)
        if (goLive && !appStore.isSlideLive(existing.id)) {
          makeSlideActive(updated, { goLive: true, newlyCreated: false })
        }
        return
      }
    }
    // Keep the existing Teams replacement behavior.
    if (canAddMore) {
      slides.value
        .filter((slide) => slide.type === slideTypes.countdown && slide.slideMode !== "overlay")
        .forEach((slide) => appStore.removeActiveSlide(slide))
    }
    stopCountdown()

    const newSlide = createCountdownSlide(data)

    // Take slide live if current active slide is a countdown
    if (
      activeSlide.value?.type === slideTypes.countdown &&
      activeSlide.value.slideMode !== "overlay"
    ) {
      makeSlideActive(newSlide, { goLive: true, newlyCreated: true })
    } else {
      makeSlideActive(newSlide, { goLive: false, newlyCreated: true })
    }
    // Broadcast slide creation immediately for real-time sync
    broadcastSlideCreated(newSlide)
    uploadOfflineSlides()
  }
})

// This can start and temporarily pause a countdown
emitter.on("start-countdown", (data: Slide) => {
  startCountdown(data)
})

emitter.on("restart-countdown", (data: Slide) => {
  const countdown = data?.data as Countdown
  if (countdown?.time) {
    startCountdown(data, true)
  }
})

emitter.on("delete-slide", (data: Slide) => {
  if (data?.id) deleteSlidesWithUndo([data.id])
})

// "Edit song in library" is reachable from the editor's own actions menu, and
// on mobile that editor is a full-viewport sheet stacked above the Quick
// Actions tab the library form opens in. Leaving it up would bury the form the
// operator just asked for, so the editor stands down and the grid (with the
// library over it) is what closing the form returns to.
emitter.on(appWideActions.addSong, () => {
  if (props.mobile) mobileEditorOpen.value = false
})

// ── Slide pairs ─────────────────────────────────────────────────────────────
// Every pair holds a camera. Dropping a slide on a camera slide, or picking one
// from the camera's "Start a pair", pairs the two with the camera as the main
// slide. The grid, the schedule list and the picker all send this.
//
// `pairId` is set when the drop landed on a pair's card, or the picker is
// changing a pair's slide (`replaceId` is then the slide to take out).
emitter.on(
  appWideActions.pairSlides,
  async (data: {
    targetId?: string
    sourceId: string
    pairId?: string
    replaceId?: string
  }) => {
    const source = data?.sourceId
      ? appStore.activeSlidesById.get(data.sourceId)
      : undefined

    const existing = data?.pairId
      ? appStore.slidePairsById.get(data.pairId)
      : undefined
    if (existing) {
      const members = existing.slideIds.map((id) => appStore.activeSlidesById.get(id))
      const cameras = members.filter(isCameraSlide)
      // A pair with one camera: the camera stays and the other slide goes.
      // Two cameras: ambiguous, so the picker asks which one.
      const outgoing =
        data.replaceId ||
        (cameras.length === 1
          ? members.find((member) => member && !isCameraSlide(member))?.id
          : undefined)
      if (!outgoing) {
        toast.add({
          title: "This pair has two cameras",
          description: "Use Change paired slide in a camera's ⋯ menu.",
          icon: "i-tabler-layout-columns",
          color: "amber",
        })
        return
      }
      const staying = members.find((member) => member && member.id !== outgoing)
      if (!source || existing.slideIds.includes(source.id)) return
      const rejection =
        source.slideMode === "overlay"
          ? "Overlay slides cannot be paired."
          : appStore.pairForSlide(source.id)
          ? "That slide is already in a pair. Unpair it first."
          : !pairHasCamera([staying, source])
          ? "A slide pair needs a camera slide."
          : null
      if (rejection) {
        toast.add({ title: rejection, icon: "i-tabler-layout-columns", color: "amber" })
        return
      }
      // The swap shows (here and on the live screen) before the server answers;
      // the reorder and the confirmation wait for it to be saved.
      const pair = await replaceMember(existing.id, outgoing, source.id, {
        onApplied: (applied) => {
          setEditingMember(applied.id, source.id)
          makeSlideActive(source, { goLive: false, newlyCreated: false })
        },
      })
      if (!pair) return
      keepPairTogether(pair, staying!.id)
      toast.add({
        icon: "i-tabler-layout-columns",
        title: "Pair updated",
        description: `${source.name || "The slide"} is paired with ${staying?.name || "the camera"} now.`,
      })
      return
    }

    const target = data?.targetId
      ? appStore.activeSlidesById.get(data.targetId)
      : undefined
    if (target && source && !canBePairTarget(target)) {
      toast.add({
        title: "Drop onto a camera slide to pair",
        description: "Every slide pair has a camera in it.",
        icon: "i-tabler-layout-columns",
        color: "amber",
      })
      return
    }
    const rejection = pairRejection(target, source, appStore.pairForSlide)
    if (rejection) {
      toast.add({
        title: rejection,
        icon: "i-tabler-layout-columns",
        color: "amber",
      })
      return
    }

    const pair = await createPair([target!, source!])
    if (!pair) return
    keepPairTogether(pair, target!.id)
    setEditingMember(pair.id, target!.id)
    makeSlideActive(target!, { goLive: false, newlyCreated: false })
    toast.add({
      icon: "i-tabler-layout-columns",
      title: "Slides paired",
      description: "Take the pair live to show both at once.",
    })
  }
)

emitter.on(appWideActions.unpairSlides, (pairId: string) => {
  if (pairId) void deletePair(pairId)
})

// Picking a member loads it in the editor with its own controls. It is this
// window's choice only: what is on screen and what Up/Down drives stay put.
emitter.on(
  appWideActions.setPairActiveMember,
  (data: { pairId: string; slideId: string }) => {
    const member = data?.slideId
      ? appStore.activeSlidesById.get(data.slideId)
      : undefined
    const pair = data?.pairId ? appStore.slidePairsById.get(data.pairId) : undefined
    if (!member || !pair?.slideIds.includes(member.id)) return
    setEditingMember(pair.id, member.id)
    makeSlideActive(member, { goLive: false, newlyCreated: false })
  }
)

// "Start a pair" and "Change paired slide" from a camera's ⋯ menu.
const pairPicker = ref<{ cameraId: string; pairId?: string } | null>(null)
emitter.on(
  appWideActions.startSlidePair,
  (data: { cameraId: string; pairId?: string }) => {
    if (data?.cameraId) pairPicker.value = { cameraId: data.cameraId, pairId: data.pairId }
  }
)
// "Create Slide Pair" from Quick Actions. A pair starts from a camera: the
// selected slide when it is an unpaired camera, else the first one in the
// schedule (the picker names it). No camera yet opens the Add Video Input panel,
// except on a phone, which cannot add one (see desktopOnlyActions).
emitter.on(appWideActions.slidePair, () => {
  const candidates = slides.value.filter(
    (slide) => canBePairTarget(slide) && !appStore.pairForSlide(slide.id)
  )
  const camera =
    candidates.find((slide) => slide.id === activeSlide.value?.id) ??
    candidates[0]
  if (camera) {
    pairPicker.value = { cameraId: camera.id }
    return
  }
  toast.add({
    icon: "i-tabler-layout-columns",
    title: "Add a camera slide first",
    description: "Every slide pair has a camera in it.",
  })
  if (!props.mobile) useGlobalEmit(appWideActions.newCamera)
})
const onPairPicked = (sourceId: string) => {
  const picker = pairPicker.value
  pairPicker.value = null
  if (!picker) return
  const pair = picker.pairId ? appStore.slidePairsById.get(picker.pairId) : undefined
  useGlobalEmit(
    appWideActions.pairSlides,
    pair
      ? {
          pairId: pair.id,
          sourceId,
          replaceId: pair.slideIds.find((id) => id !== picker.cameraId),
        }
      : { targetId: picker.cameraId, sourceId }
  )
}

const onGridPairDrop = (target: Slide, sourceId: string) => {
  // Dropped on a pair's card: the card stands for the pair.
  const pair = appStore.pairForSlide(target.id)
  useGlobalEmit(
    appWideActions.pairSlides,
    pair ? { pairId: pair.id, sourceId } : { targetId: target.id, sourceId }
  )
}

emitter.on(
  appWideActions.addSongSlideToSetlist,
  async (data: { setlistSlide: Slide; songSlide: Slide }) => {
    const setlistSlide = slides.value.find(
      (slide) => slide.id === data.setlistSlide?.id
    )
    const songSlide = slides.value.find(
      (slide) => slide.id === data.songSlide?.id
    )

    if (
      !setlistSlide ||
      !songSlide ||
      setlistSlide.type !== slideTypes.songSetlist ||
      songSlide.type !== slideTypes.song
    ) {
      return
    }

    const song = await useSong((songSlide.data as Song) || songSlide.songId!!)
    if (!song) return

    const updatedSlide = await appendSongToSetlist(setlistSlide, song)
    if (!updatedSlide) return

    appStore.updateSlideInActiveSlides(updatedSlide)
    makeSlideActive(updatedSlide, { goLive: false, newlyCreated: false })
    updateLiveOutput(updatedSlide)
    updateSlideOnline(updatedSlide)
    await deleteSlide(songSlide.id, false)
    toast.add({
      icon: "i-lucide-list-music",
      title: `${song.title} moved into setlist`,
    })
  }
)

// Song slides carry their own snapshot of the song they were built from, so a
// library edit has to be replayed onto every slide in the open schedule that
// uses that song — plain song slides and setlist entries alike.
const rebuildSongSlide = (slide: Slide, song: Song): Slide => {
  const verses = song.verses || []
  const requestedIndex = Number(slide.title?.split(" ")?.[1]) - 1
  // The edit may have removed verses — clamp instead of blanking the slide.
  const verseIndex = Math.min(
    Math.max(Number.isFinite(requestedIndex) ? requestedIndex : 0, 0),
    Math.max(verses.length - 1, 0)
  )
  const currentVerse = verses[verseIndex]?.trim() || ""

  const tempSlide: Slide = {
    ...slide,
    songId: song._id || song.id,
    title: `Verse ${verseIndex + 1}`,
    data: song,
  }
  tempSlide.slideStyle = {
    ...tempSlide.slideStyle,
    fontSize: Number(useScreenFontSize(currentVerse)),
  }
  tempSlide.contents = useSlideContent(tempSlide, song, currentVerse)
  tempSlide.layout = appStore.currentState.settings.songAndHymnLabelsVisibility
    ? slideLayoutTypes.bible
    : slideLayoutTypes.full_text
  tempSlide.name = useSlideName(tempSlide)
  return tempSlide
}

const refreshSlidesForSong = async (song: Song) => {
  const songId = song?._id || song?.id
  if (!songId) return

  // Re-derive verses from the edited lyrics once for setlists (which re-chunk
  // at their own linesPerSlide anyway); song slides re-chunk at their own value.
  const resolvedSong = await useSong({ ...song })
  if (!resolvedSong) return

  const isSameSong = (candidate?: Song) =>
    !!candidate && (candidate._id === songId || candidate.id === songId)

  for (const slide of [...slides.value]) {
    let updatedSlide: Slide | null = null

    if (
      slide.type === slideTypes.song &&
      (slide.songId === songId || isSameSong(slide.data as Song))
    ) {
      const slideSong = await useSong(
        { ...song },
        slide.slideStyle?.linesPerSlide
      )
      if (!slideSong) continue
      updatedSlide = rebuildSongSlide(slide, slideSong)
    } else if (slide.type === slideTypes.songSetlist) {
      const data = getSetlistData(slide)
      const itemMatches = (item: SongSetlistItem) =>
        item.songId === songId || isSameSong(item.song)
      if (!data.songs.some(itemMatches)) continue

      const songs = data.songs.map((item) =>
        itemMatches(item)
          ? {
              ...item,
              songId,
              song: resolvedSong,
              verseIndex: Math.min(
                Math.max(item.verseIndex || 0, 0),
                Math.max((resolvedSong.verses?.length || 1) - 1, 0)
              ),
            }
          : item
      )
      updatedSlide = await refreshSongSetlistSlide({
        ...slide,
        data: { ...data, songs },
      })
    }

    if (!updatedSlide) continue

    const stampedSlide: Slide = {
      ...updatedSlide,
      updatedAt: new Date().toISOString(),
    }
    appStore.updateSlideInActiveSlides(stampedSlide)
    if (activeSlide.value?.id === stampedSlide.id) {
      activeSlide.value = stampedSlide
    }
    updateSlideOnline(stampedSlide)
    updateLiveOutput(stampedSlide)
  }
}

emitter.on(appWideActions.songUpdated, (song: Song) => {
  refreshSlidesForSong(song).catch((error) =>
    console.warn("Unable to refresh slides after song edit:", error)
  )
})

emitter.on("refresh-slides", () => {
  retrieveSlidesOnline(appStore.currentState.activeSchedule?._id!!).catch(
    (error) => console.warn("Unable to refresh schedule slides:", error)
  )
})

// Teammates keep editing the schedule while the operator is away, and the
// realtime socket may have dropped events in the meantime (browsers throttle
// and freeze hidden tabs). Coming back reconciles with the server. "Away" is
// either the page being hidden (tab switch, minimise) or the window losing
// focus — the desktop app has no tabs, and its window often stays visible
// beside other apps, so visibility alone would rarely fire there. Quick
// alt-tabs are skipped so the grid does not churn.
const RETURN_REFRESH_AFTER_MS = 15_000
let awaySince: number | null =
  document.visibilityState === "hidden" || !document.hasFocus()
    ? Date.now()
    : null

const markAway = () => {
  awaySince ??= Date.now()
}
const markBack = () => {
  if (awaySince === null) return
  const awayFor = Date.now() - awaySince
  awaySince = null
  if (awayFor < RETURN_REFRESH_AFTER_MS) return
  const scheduleId = appStore.currentState.activeSchedule?._id
  if (!scheduleId) return
  retrieveSlidesOnline(scheduleId).catch((error) =>
    console.warn("Unable to refresh schedule slides on return:", error)
  )
}
const onVisibilityChange = () => {
  if (document.visibilityState === "hidden") markAway()
  else if (document.hasFocus()) markBack()
}
const onWindowBlur = () => {
  // Focus moving into an embedded iframe (e.g. a video in the live preview)
  // blurs the window without the operator leaving the app.
  setTimeout(() => {
    if (document.activeElement?.tagName !== "IFRAME") markAway()
  })
}
document.addEventListener("visibilitychange", onVisibilityChange)
window.addEventListener("blur", onWindowBlur)
window.addEventListener("focus", markBack)
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", onVisibilityChange)
  window.removeEventListener("blur", onWindowBlur)
  window.removeEventListener("focus", markBack)
})

emitter.on("upload-offline-slides", () => {
  uploadOfflineSlides()
})

emitter.on("batch-update-slides", (slides: Slide[]) => {
  appStore.setActiveSlides(slides)
  batchUpdateSlides(slides)
})

emitter.on(appWideActions.selectSlides, () => {
  bulkSelectSlides.value = true
})

emitter.on(appWideActions.selectAllSlides, () => {
  addAllSlidesToSelectedSlides()
})

emitter.on(appWideActions.cancelSelectSlides, () => {
  cancelBulkSelection()
})

emitter.on("promote-active-slide-live", () => {
  if (activeSlide.value) {
    handleTakeLiveAction(activeSlide.value)
  }
})

emitter.on("selected-schedule", (data: Schedule | string | null) => {
  const incomingId = typeof data === "string" ? data : data?._id ?? null
  const isReselectingSameSchedule =
    incomingId != null && incomingId === lastSelectedScheduleId.value
  lastSelectedScheduleId.value = incomingId

  // App boot re-emits this for the already-active schedule (e.g. on reload) —
  // only clear the live slide when the schedule actually changes.
  if (isReselectingSameSchedule) return

  // Clear the Edit Content pane — the selection belongs to the schedule we
  // just left, so keeping it would leave the editor on a slide that isn't in
  // the grid any more.
  activeSlide.value = undefined
  // Undo steps belong to the schedule they were made on.
  clearUndoHistory()

  // Clear live projection
  appStore.setLiveSlide("")
  useBroadcastPost(null)
  clearSlideOverlay({ capture: false })
})

// Utility functions for offline sync
const mergeSlideIds = (
  offlineSlides: Slide[],
  insertedSlides: Slide[],
  duplicateIds: string[]
): Slide[] => {
  // Build a map of id -> _id from successfully inserted slides
  const insertedMap = new Map(
    insertedSlides.map((slide) => [slide.id, slide])
  )

  // Duplicate slides already exist on the server — their _id equals their id
  // (because the server sets _id = slide.id on creation)
  const duplicateSet = new Set(duplicateIds)

  return offlineSlides.map((slide) => {
    const copy = { ...slide }
    const inserted = insertedMap.get(copy.id)
    if (inserted) {
      copy._id = inserted._id
      copy.rev = inserted.rev ?? 0
    } else if (duplicateSet.has(copy.id)) {
      // Already exists on server, _id is the same as id
      copy._id = copy.id
    }
    return copy
  })
}

// Concurrency guard for uploadOfflineSlides.
// If a batch upload is already in-flight and new slides arrive, we schedule
// one more run immediately after the current one finishes rather than dropping them.
let isUploadingOfflineSlides = false
let pendingUploadAfterLock = false

const uploadOfflineSlides = async () => {
  // Don't attempt upload when offline
  if (!online.value) return

  // If already uploading, mark that there are new slides waiting and return.
  // The in-flight call will trigger another run when it finishes.
  if (isUploadingOfflineSlides) {
    pendingUploadAfterLock = true
    return
  }

  // Snapshot offline slides at the moment the lock is acquired so that any
  // slides added while the request is in-flight are picked up on the next run.
  // The batch endpoint creates into the active schedule, so a slide still in
  // memory from the schedule being left (mid-switch) waits for its own. A
  // slide whose media flow is still running is that flow's to create.
  const activeScheduleId = appStore.currentState.activeSchedule?._id
  // Guest slides move with their schedule (useGuestMigration).
  if (isGuestSchedule(appStore.currentState.activeSchedule)) return
  // A slide of mine still marked "uploading" with no flow running is left over
  // from a reload mid-upload: its media is only on this device now.
  settleOrphanedUploads((id) => slidesCreatingInBackground.has(id))
  const offlineSlides = appStore.activeSlides.filter(
    (slide) =>
      slide._id === undefined &&
      slide.scheduleId &&
      slide.scheduleId === activeScheduleId &&
      !slidesCreatingInBackground.has(slide.id) &&
      // A teammate's slide that is still uploading, or only on their device, is
      // theirs to create. Sending it from here would save it without its media.
      (!slide.pendingUpload ||
        (slide.pendingUpload.state === "device-only" &&
          slide.pendingUpload.ownerId === authStore.user?._id))
  )
  if (offlineSlides.length === 0) return

  isUploadingOfflineSlides = true
  pendingUploadAfterLock = false
  try {
    const { inserted, duplicateIds } = await batchCreateSlides(offlineSlides)

    // Only proceed if something was actually processed
    if (inserted.length > 0 || duplicateIds.length > 0) {
      // Merge _id values back into the offline slides
      const reconciledSlides = mergeSlideIds(
        offlineSlides,
        inserted,
        duplicateIds
      )

      // Only the server _id comes back from the upload. A slide edited while
      // the request was in flight (a copy renamed straight after duplicating
      // it) is newer than the snapshot that was sent, so the store keeps that
      // edit and gains the _id. Writing the snapshot back reverted the grid,
      // the schedule and, through the selection watcher, the editor, and the
      // edit was never saved because it was made before the slide had an _id.
      const currentById = new Map(
        appStore.activeSlides.map((slide) => [slide.id, slide] as const)
      )
      const editedDuringUpload: Slide[] = []
      const savedSlides = reconciledSlides.map((reconciled) => {
        const current = currentById.get(reconciled.id)
        const sent = offlineSlides.find((slide) => slide.id === reconciled.id)
        if (!current || !reconciled._id || current.updatedAt === sent?.updatedAt) {
          return reconciled
        }
        const merged = { ...current, _id: reconciled._id, rev: reconciled.rev }
        editedDuringUpload.push(merged)
        return merged
      })
      const savedById = new Map(savedSlides.map((s) => [s.id, s]))
      appStore.setActiveSlides(
        appStore.activeSlides.map((slide) => savedById.get(slide.id) ?? slide)
      )
      enqueueSlideShadowWrite("reconcile uploaded slides", (repository) =>
        repository.putSlides(
          savedSlides.filter((slide) => !editedDuringUpload.includes(slide)),
          { syncState: "synced" }
        )
      )
      editedDuringUpload.forEach((slide) => {
        enqueueCoalescedSlideShadowPut(slide, {
          syncState: "pending",
          requestResync: needsSlideResync(slide),
        })
        scheduleSlideResync()
        persistSlideOnline(slide, true)
      })

      // Broadcast newly created slides via WebSocket after successful upload
      if (inserted.length > 0) {
        broadcastSlideUpdate("batch-create-slides", {
          slides: savedSlides,
        })
      }

      // Media in a slide created offline is still only on this device, and
      // the re-upload sweep needs the server id the slide has just gained.
      if (
        savedSlides.some(
          (slide) =>
            slide._id &&
            (slide.type === slideTypes.presentation ||
              slide.type === slideTypes.media)
        )
      ) {
        useCloudUploadRetry()
          .retryActiveScheduleUploads()
          .catch((err) => console.error("Cloud upload retry sweep failed:", err))
      }
    }
  } finally {
    isUploadingOfflineSlides = false
    // If new slides arrived while the request was in-flight, run again now
    if (pendingUploadAfterLock) {
      pendingUploadAfterLock = false
      uploadOfflineSlides()
    }
  }
}

// Slides created offline exist only on this device until they are sent, so
// send them as soon as the connection is back instead of waiting for the next
// slide to be created. A socket connect means the server is reachable; the
// browser's online event fires earlier, so it waits a moment first.
const OFFLINE_SLIDE_UPLOAD_DELAY_MS = 3000
let offlineSlideUploadTimer: ReturnType<typeof setTimeout> | undefined
watch(online, (isOnline) => {
  clearTimeout(offlineSlideUploadTimer)
  if (isOnline) {
    offlineSlideUploadTimer = setTimeout(
      () => uploadOfflineSlides(),
      OFFLINE_SLIDE_UPLOAD_DELAY_MS
    )
  }
})
const stopOfflineSlideUploadOnConnect = onSocketConnected(() =>
  uploadOfflineSlides()
)

// A teammate's upload that has gone quiet for good (their laptop closed, their
// connection lost) must not lock the slide forever. After a while it reads as
// "only on their device" and can be deleted like any other slide. A slide that
// arrived with no progress yet starts its clock the first time it is seen here.
const { uploadFractionFor } = useSlideUploadProgress()
const giveUpOnQuietUploads = () => {
  const { lastUploadUpdateFor, setUploadProgress, clearUploadProgress } =
    useSlideUploadProgress()
  const now = Date.now()
  appStore.activeSlides.forEach((slide) => {
    if (!isLockedByUpload(slide, authStore.user?._id)) return
    const last = lastUploadUpdateFor(slide.id)
    if (last === null) {
      setUploadProgress(slide.id, 0)
      return
    }
    if (now - last > UPLOAD_GIVEN_UP_AFTER_MS) {
      clearUploadProgress(slide.id)
      applyPendingState(slide.id, {
        ...slide.pendingUpload!,
        state: "device-only",
      })
    }
  })
}
const quietUploadTimer = setInterval(giveUpOnQuietUploads, 15_000)

onBeforeUnmount(() => {
  clearInterval(quietUploadTimer)
  clearTimeout(offlineSlideUploadTimer)
  stopOfflineSlideUploadOnConnect()
})

let networkRefreshGeneration = 0
let slideEditGeneration = 0

const retrieveSlidesOnline = async (scheduleId: string) => {
  const schedule = appStore.currentState.schedules.find(({ _id }) => _id === scheduleId)
  if (!online.value || !scheduleId || !authStore.user?.churchId || isGuestSchedule(schedule)) {
    return
  }

  // Asking for the slides of a schedule the server never had is a sure 404.
  if (isUnsentSchedule(schedule)) {
    try {
      await ensureScheduleSent(schedule)
    } catch (error) {
      console.warn("Schedule is not on the server yet:", error)
      return
    }
  }

  // Pairs ride alongside the slides. They hold no slide content, so they need
  // none of the pending-edit care below and are fetched straight away.
  fetchSchedulePairs(scheduleId).catch((error) =>
    console.warn("Unable to refresh slide pairs:", error)
  )

  const requestGeneration = ++networkRefreshGeneration
  const requestEditGeneration = slideEditGeneration

  // Only block the grid with a skeleton when there's nothing on screen yet —
  // background refreshes (e.g. "refresh-slides") shouldn't blank out
  // already-rendered slides.
  const showSkeletonWhileLoading = !slides.value?.length
  if (showSkeletonWhileLoading) isLoadingSlides.value = true
  appStore.setSlidesLoading(true)

  try {
    await flushPendingSlides()
    if (
      requestGeneration !== networkRefreshGeneration ||
      requestEditGeneration !== slideEditGeneration
    ) return

    const { data, error } = await useAPIFetch(
      `/church/${authStore.user?.churchId}/schedules/${scheduleId}/slides`
    )
    // A newer schedule selection or refresh owns the visible state now.
    if (
      requestGeneration !== networkRefreshGeneration ||
      requestEditGeneration !== slideEditGeneration
    ) {
      return
    }

    if (!error.value) {
      let tempSlides = (data.value as Slide[]) || []
      if (!Array.isArray(tempSlides)) {
        console.warn(
          "retrieveSlidesOnline: unexpected response shape",
          data.value
        )
        return
      }
      tempSlides.forEach((slide) => {
        if (
          slide.backgroundType === backgroundTypes.video &&
          (slide.backgroundVideoKey === "video-bg-1" ||
            slide.backgroundVideoKey === "/video-bg-1.mp4" ||
            slide.backgroundVideoKey === "video-bg-2" ||
            slide.backgroundVideoKey === "/video-bg-2.mp4" ||
            slide.backgroundVideoKey === "video-bg-3" ||
            slide.backgroundVideoKey === "/video-bg-3.mp4" ||
            slide.backgroundVideoKey === "video-bg-4" ||
            slide.backgroundVideoKey === "/video-bg-4.mp4" ||
            slide.backgroundVideoKey === "video-bg-5" ||
            slide.backgroundVideoKey === "/video-bg-5.mp4" ||
            slide.backgroundVideoKey === "video-bg-6" ||
            slide.backgroundVideoKey === "/video-bg-6.mp4")
        ) {
          slide.background = appStore.currentState.backgroundVideos?.find(
            (bg) => bg.id === slide.backgroundVideoKey
          )?.url
        } else if (
          (slide.backgroundType === backgroundTypes.image ||
            slide.backgroundType === backgroundTypes.video) &&
          (!slide.background || isSessionMediaUrl(slide.background))
        ) {
          // Custom (non-preset) image AND video backgrounds: the server holds a
          // cloud URL for this media or nothing at all — an empty string once
          // the bytes never left this device (added offline, over quota, video
          // uploads switched off), or a stale session-dead blob: URL from an
          // older client. Restore the still-valid locally rehydrated background
          // so the "server wins" merge can't clobber a working slide with a
          // broken or empty URL.
          const previousBackground = appStore.activeSlides.find(
            (s) => s.id === slide.id
          )?.background
          if (previousBackground) {
            slide.background = previousBackground
          }
        }
      })
      // The server does not keep `pendingUpload`, but each slide's sync records
      // say whether its files reached the cloud. A slide whose files stayed on
      // their owner's device gets its "Stayed behind" tag back after a reload.
      tempSlides.forEach((slide) => {
        const stayedBehind = stayedBehindFromSync(slide, authStore.user)
        if (stayedBehind) slide.pendingUpload = stayedBehind
      })
      const drafts = (await slideRepository.getPendingSlides()).filter(
        (record) => record.scheduleId === scheduleId && record.serverId
      )
      if (
        requestGeneration !== networkRefreshGeneration ||
        requestEditGeneration !== slideEditGeneration
      ) return
      const serverIds = new Set(tempSlides.map((slide) => slide.id))
      const draftsById = new Map(drafts.map(({ slide }) => [slide.id, slide]))
      // Preserve the local copy of a conflicted slide without blocking fresh
      // content and reorder changes elsewhere in the schedule.
      tempSlides = tempSlides.map((slide) => {
        const draft = draftsById.get(slide.id)
        return draft ? { ...draft, index: slide.index } : slide
      })
      tempSlides.push(...drafts.filter(({ id }) => !serverIds.has(id)).map(({ slide }) => slide))

      // Sort slides by index
      tempSlides = [...tempSlides].sort((a, b) => a.index - b.index)

      // What this device was showing before the server's list replaces it.
      const slidesShownBeforeRefresh = appStore.slidesBySchedule[scheduleId] || []
      const scheduleSnapshot = mergeServerAndPendingScheduleSlides(
        tempSlides,
        slidesShownBeforeRefresh,
        (slide) =>
          slide.pendingUpload?.ownerId === authStore.user?._id ||
          uploadFractionFor(slide.id) !== null
      )
      appStore.setActiveSlides(
        replaceScheduleSlidesInCorpus(
          appStore.activeSlides,
          scheduleId,
          scheduleSnapshot
        )
      )
      void resolveScheduleMedia(scheduleId)
      void markStayedBehindFromLocalRecords(authStore.user)
      // A teammate's placeholder left over from before this reload was dropped
      // from the snapshot above. Its saved copy is "pending", which the refresh
      // below keeps on purpose, so it would flash back on every reload. Delete
      // it for real.
      const keptSlideIds = new Set(scheduleSnapshot.map((slide) => slide.id))
      const abandonedPlaceholderIds = slidesShownBeforeRefresh
        .filter(
          (slide) =>
            !slide._id && slide.pendingUpload && !keptSlideIds.has(slide.id)
        )
        .map((slide) => slide.id)
      if (abandonedPlaceholderIds.length) {
        void enqueueSlideShadowWrite(
          "drop abandoned placeholders",
          (repository) =>
            repository.deleteSlides(scheduleId, abandonedPlaceholderIds)
        )
      }
      void enqueueSlideShadowWrite(
        "refresh schedule snapshot",
        (repository) =>
          repository.replaceScheduleSlides(scheduleId, scheduleSnapshot, {
            removeMissing: true,
            updatePendingOrder: true,
            syncState: (slide) => (slide._id ? "synced" : "pending"),
          })
      ).then(async () => {
        const verification = await slideRepository.verifySchedule(
          scheduleId,
          scheduleSnapshot
        )
        if (!verification.complete) {
          console.warn("IndexedDB schedule verification failed:", {
            scheduleId,
            ...verification,
          })
        }
      }).catch((error) =>
        console.warn("Unable to verify IndexedDB schedule snapshot:", error)
      )
      appStore.setLastSynced(new Date().toISOString())
    } else {
      console.warn("Unable to refresh schedule slides:", error.value)
    }
  } finally {
    if (requestGeneration === networkRefreshGeneration) {
      appStore.setSlidesLoading(false)
      if (
        showSkeletonWhileLoading &&
        appStore.currentState.activeSchedule?._id === scheduleId
      ) {
        // Wait for Vue to flush the hydrated/fetched slide cards before
        // dropping the skeleton, so the grid never paints a half-empty frame.
        await nextTick()
        isLoadingSlides.value = false
      }
    }
  }
}

// Scroll to the active slide only when a slide is added. Changing the active
// slide alone should not move the grid.
watch(
  () => slides.value?.length ?? 0,
  (newLength, oldLength) => {
    if (newLength <= oldLength) return

    nextTick(() => {
      scrollToSlide(activeSlide.value?.id)
      const slideId = activeSlide.value?.id
      const selectorId = slideId?.replace(/\d+/g, "")
      // Guard against an empty or invalid CSS selector (e.g. slide ID is all digits)
      if (!selectorId || selectorId === "#") return
      try {
        const newestSlide = slidesGrid.value?.querySelector(`#${selectorId}`)
        newestSlide?.scrollIntoView({ behavior: "auto" })
      } catch (err) {
        // querySelector throws SyntaxError on invalid selectors — silently ignore
      }
    })
  }
)

// Keep the selection pointing at the latest copy of itself when the schedule's
// slides change.
watch(
  slides,
  (scheduleSlides) => {
    if (!activeSlide.value?.id) return
    const updatedActiveSlide = scheduleSlides.find(
      (slide) => slide.id === activeSlide.value?.id
    )
    if (updatedActiveSlide) {
      activeSlide.value = updatedActiveSlide
      return
    }

    // The selected slide is gone from the schedule — deleted here, by a
    // teammate over the socket, or in another window. Drop the editor back to
    // its empty state instead of leaving a slide on screen that no longer
    // exists. Skipped while the schedule is still hydrating (the list is
    // briefly empty) and when the selection belongs to another schedule, which
    // is how switching schedules keeps the current selection.
    if (isLoadingSlides.value) return
    const activeScheduleId = appStore.currentState.activeSchedule?._id
    if (
      activeSlide.value.scheduleId &&
      activeScheduleId &&
      activeSlide.value.scheduleId !== activeScheduleId
    ) {
      return
    }
    activeSlide.value = undefined
  },
  { immediate: true }
)

const loadSelectedScheduleSlides = async (schedule: Schedule | null) => {
  const scheduleId = schedule?._id
  if (!scheduleId) {
    scheduleSlideHydrator.invalidate()
    networkRefreshGeneration += 1
    isLoadingSlides.value = false
    appStore.setSlidesLoading(false)
    return
  }

  // Invalidate any server response belonging to the previously selected
  // schedule before waiting on this schedule's IndexedDB read.
  networkRefreshGeneration += 1

  const hadLocalSlides = !!appStore.slidesBySchedule[scheduleId]?.length
  if (!hadLocalSlides) isLoadingSlides.value = true

  const hydration = await scheduleSlideHydrator.hydrate(scheduleId)
  if (
    hydration.source === "stale" ||
    appStore.currentState.activeSchedule?._id !== scheduleId
  ) {
    return
  }

  if (hydration.slides.length) {
    await nextTick()
    if (appStore.currentState.activeSchedule?._id === scheduleId) {
      isLoadingSlides.value = false
    }
  }

  // A guest's schedule stays on the device; once they sign in it is moved by
  // useGuestMigration, never created from here (that would race it).
  if (isGuestSchedule(schedule)) {
    isLoadingSlides.value = false
    appStore.setSlidesLoading(false)
    return
  }

  if (isUnsentSchedule(schedule)) {
    isLoadingSlides.value = false
    void loadCachedPairs(scheduleId)
    // Slides added while it could not be sent have been waiting for it.
    if (await createSchedule(schedule)) uploadOfflineSlides()
    return
  }

  if (!online.value) {
    isLoadingSlides.value = false
    appStore.setSlidesLoading(false)
    // The pairs this device last saw for this schedule.
    void loadCachedPairs(scheduleId)
    return
  }

  // The cache is already visible. Reconcile with the server in the background.
  void retrieveSlidesOnline(scheduleId).catch((error) =>
    console.warn("Unable to refresh schedule slides:", error)
  )
}

// Hydrate the selected schedule locally before refreshing it from the server.
watch(
  () => currentState.value.activeSchedule,
  (schedule, previousSchedule) => {
    if (schedule?._id === previousSchedule?._id && isGuestSchedule(schedule) === isGuestSchedule(previousSchedule)) return
    void loadSelectedScheduleSlides(schedule)
  },
  { immediate: true }
)

// Realtime collaborator cadence (~250ms): fast enough to feel live while still
// coalescing a burst of keystrokes into a few socket frames. IndexedDB writes
// use their own slower coalescing window below.
const broadcastSlideEdit = useThrottleFn(
  (slide: Slide) => {
    if (!online.value || isMediaVideoSlide(slide)) return
    // Broadcast regardless of whether the slide has a server `_id` yet —
    // collaborators hold it by client `id` from the create broadcast, so
    // id-keyed updates apply even before batch upload assigns an `_id`.
    broadcastSlideUpdate("update-slide", {
      ...slide,
      rev: baseRevFor(slide) ?? undefined,
      slideId: slide.id,
    })
  },
  250,
  true
)

// A slide the API rejects outright keeps failing on every 2s tick for as long
// as the operator keeps editing, so report it once and only report it again if
// it starts saving and later breaks anew. Keyed by server id where we have one.
const reportedSlideUpdateFailures = new Set<string>()

const slideFailureKey = (slide: Slide) => slide._id || slide.id

// Throwing from inside the throttled persist below could never reach a caller —
// it only ever became an unhandled rejection that the operator never saw, while
// their edit quietly failed to save. Report it with the server's own reason
// attached (the API puts the underlying failure in `data.error`, which the
// generic message drops) and tell the operator the change did not land.
const reportSlideUpdateFailure = (slide: Slide, error: any, durable: boolean) => {
  const key = slideFailureKey(slide)
  if (!key || reportedSlideUpdateFailures.has(key)) return
  reportedSlideUpdateFailures.add(key)

  posthog.captureException?.(
    new Error(getAPIErrorMessage(error, "Failed to update slide")),
    {
      source: "persistSlideOnline",
      slide_id: slide._id,
      slide_type: slide.type,
      status: getAPIErrorStatus(error),
      server_error: error?.data?.error,
      // A status-less failure is either the network or the fetch layer itself
      // throwing; only the constructor name separates the two once the message
      // is all that survives into error tracking.
      error_name: error?.name,
      durable,
    }
  )

  toast.add({
    icon: "i-bx-error",
    title: "This slide didn't save",
    description: durable
      ? "Your edit is saved on this device."
      : "The server could not save the change.",
    color: "red",
  })
}

// An edit to a server slide stays queued for replay until its PUT is
// confirmed. A video slide's replay sends only its settings (see
// toSlideUpdatePayload).
const needsSlideResync = (slide: Slide) => !!slide?._id

// HTTP persistence cadence (2s): decoupled from the broadcast above so live
// typing stays responsive without multiplying database writes.
const persistSlideOnline = useThrottleFn(
  async (slide: Slide, durable: boolean) => {
    // Persistence needs a server `_id`.
    const activeChurchId = authStore.user?.churchId
    if (!activeChurchId || !slide?._id) {
      return
    }

    // Offline, the edit exists only in this browser. Queue it so
    // useSlideResync replays it once the connection returns.
    if (!online.value) {
      if (durable) await flushSlideShadowWrites()
      return
    }

    try {
      if (durable) {
        const result = await savePendingSlide(activeChurchId, slide.scheduleId, slide.id, slide._id)
        if (result.status === "saved") {
          reportedSlideUpdateFailures.delete(slideFailureKey(slide))
          appStore.setLastSynced(new Date().toISOString())
          return result.slide
        }
        if (result.status === "missing") appStore.removeActiveSlide(slide)
        if (result.status === "failed" && !isNetworkError(result.error)) {
          reportSlideUpdateFailure(slide, result.error, true)
        }
        return null
      }

      // Runtime-only navigation has no durable draft to resolve. Never let
      // it write through a pending conflict.
      return await runSlideSave(slide._id, async () => {
        if (hasSlideConflict(slide._id) ||
          await getPendingSlideDraft(slide.scheduleId, slide.id)) return null
        const { data, error } = await useAPIFetch<Slide>(
          slideUpdatePath(activeChurchId, slide.scheduleId, slide._id!),
          { method: "PUT", body: await toSlideUpdatePayload(slide) }
        )
        if (!error.value) {
          noteSlideRev(slide._id, data.value?.rev)
          if (data.value) void broadcastSavedSlide(data.value).catch((error) =>
            console.warn("Unable to relay the saved slide:", error)
          )
          appStore.setLastSynced(new Date().toISOString())
          return data.value
        }
        if (isNotFoundError(error.value)) appStore.removeActiveSlide(slide)
        // A 409 here means another window or teammate saved the slide first.
        // This write is runtime-only (no draft), so there is nothing of the
        // operator's to lose, and a real edit is reconciled by the durable
        // path's conflict dialog instead of a misleading "didn't save" toast.
        else if (!isNetworkError(error.value) && !isConflictError(error.value)) {
          reportSlideUpdateFailure(slide, error.value, false)
        }
        return null
      })
    } catch (error) {
      if (durable) scheduleSlideResync()
      reportSlideUpdateFailure(slide, error, durable)
      return null
    }
  },
  2000,
  true
)

// A move through a slide (next verse, another song in a setlist, a page) is
// live state. It is saved on its own route with no base and no revision, so it
// can never be refused, never opens the conflict dialog, and never makes
// another window's draft look stale. The last move to arrive wins.
const notePositionAt = (slide: Slide, positionAt?: number) => {
  if (typeof positionAt !== "number") return
  const stored = appStore.activeSlidesById.get(slide.id)
  if (stored) stored.positionAt = positionAt
  if (activeSlide.value?.id === slide.id) activeSlide.value.positionAt = positionAt
  slide.positionAt = positionAt
}

const broadcastSlidePosition = (slide: Slide) => {
  if (!online.value || isMediaVideoSlide(slide)) return
  broadcastSlideUpdate("update-slide", {
    ...pickSlidePosition(slide),
    positionAt: slide.positionAt,
    positionOnly: true,
    id: slide.id,
    _id: slide._id,
    slideId: slide.id,
  })
}

const persistSlidePosition = useThrottleFn(
  async (slide: Slide) => {
    const activeChurchId = authStore.user?.churchId
    if (!activeChurchId || !slide?._id || !online.value) return
    try {
      await runSlideSave(slide._id, async () => {
        const { data, error } = await useAPIFetch<Slide>(
          slidePositionPath(activeChurchId, slide.scheduleId, slide._id!),
          { method: "PUT", body: await toSlidePositionPayload(slide) }
        )
        if (!error.value) {
          notePositionAt(slide, data.value?.positionAt)
          broadcastSlidePosition(slide)
          appStore.setLastSynced(new Date().toISOString())
        } else if (isNotFoundError(error.value)) {
          appStore.removeActiveSlide(slide)
        } else if (!isNetworkError(error.value)) {
          reportSlideUpdateFailure(slide, error.value, false)
        }
      })
    } catch (error) {
      reportSlideUpdateFailure(slide, error, false)
    }
  },
  500,
  true
)

const moveSlidePosition = (slide: Slide) => {
  // Any server snapshot already in flight predates this move.
  slideEditGeneration += 1
  // Peers see it at once; the acknowledged copy follows with `positionAt`.
  broadcastSlidePosition(slide)
  void persistSlidePosition(slide)
}

// Renamed from its card in the grid. Same path as any other edit. A typed name
// is marked `customName` so later edits keep it; an empty name clears the mark
// and the slide goes back to the name its content gives it.
const renameSlide = (slide: Slide, name: string) => {
  if (!slide) return
  const reset = !name
  if (reset && !slide.customName) return
  if (!reset && name === slide.name && slide.customName) return
  const renamed: Slide = {
    ...slide,
    customName: !reset,
    name: reset ? "" : name,
    updatedAt: new Date().toISOString(),
  }
  if (reset) renamed.name = useSlideName(renamed) || slide.name
  appStore.updateSlideInActiveSlides(renamed)
  if (activeSlide.value?.id === renamed.id) activeSlide.value = renamed
  updateSlideOnline(renamed)
  usePosthogCapture("SLIDE_RENAMED", { slideType: renamed.type, reset })
}

const queueSlideEdit = (slide: Slide, durable = true) => {
  // Any server snapshot already in flight predates this edit and must not be
  // allowed to replace it when that GET completes.
  slideEditGeneration += 1
  if (durable) {
    enqueueCoalescedSlideShadowPut(slide, {
      syncState: "pending",
      requestResync: needsSlideResync(slide),
    })
    if (needsSlideResync(slide)) scheduleSlideResync()
  }
  announceEditing(slide?.id)
  broadcastSlideEdit(slide)
}

// Announce the edit and let the typing throttle coalesce network writes.
const updateSlideOnline = (
  slide: Slide,
  options: { durable?: boolean } = { durable: true }
) => {
  const durable = options.durable !== false
  queueSlideEdit(slide, durable)
  persistSlideOnline(slide, durable)
}

const deleteSlide = async (
  slideId: string,
  addToast: boolean = true,
  // An undoable delete keeps the slide's local media until its undo step is
  // gone (see recordSlideMembership), or undo would bring back a blank slide.
  options: { keepLocalMedia?: boolean } = {}
) => {
  if (!slideId) return

  const slideMatchesId = (slide: Slide) =>
    slide.id === slideId || slide._id === slideId
  const tempSlide = slides.value.find(slideMatchesId) as Slide | undefined

  if (!tempSlide) {
    const activeStoreSlide =
      appStore.activeSlides.find(slideMatchesId)
    const wasLive =
      appStore.currentState.liveSlideId === slideId ||
      (activeStoreSlide
        ? appStore.currentState.liveSlideId === activeStoreSlide.id ||
          appStore.currentState.liveSlideId === activeStoreSlide._id
        : false)

    if (wasLive) {
      appStore.setLiveSlide("")
      useBroadcastPost(null)
    }

    if (
      appStore.currentState.activeOverlaySlide &&
      (appStore.currentState.activeOverlaySlide.id === slideId ||
        appStore.currentState.activeOverlaySlide._id === slideId)
    ) {
      clearSlideOverlay({ capture: false })
    }

    if (activeStoreSlide || wasLive) {
      broadcastSlideUpdate("delete-slide", {
        slideId: activeStoreSlide?.id || slideId,
        _id: activeStoreSlide?._id,
      })
    }

    if (activeStoreSlide) {
      appStore.removeActiveSlide(activeStoreSlide)
    } else {
      appStore.setActiveSlides(
        appStore.activeSlides.filter(
          (slide) => !slideMatchesId(slide)
        )
      )
    }
    return
  }

  const clientSlideId = tempSlide.id || slideId

  // Still uploading, so not on the server yet: tell its upload flow not to
  // create it, or it comes back once the upload finishes.
  if (slidesCreatingInBackground.has(clientSlideId)) {
    slidesDeletedWhileCreating.add(clientSlideId)
    abortSlideUpload(clientSlideId)
  }

  // Clear countdown animation if slide is a countdown slide before deleting
  if (tempSlide?.type === slideTypes.countdown) {
    stopCountdown()
  }

  // Clear live projection if the deleted slide is currently live. A member of
  // the live pair dissolves the pair instead, and the other member stays on
  // screen alone, so deleting the words never takes the camera off.
  if (dropFromLivePair(clientSlideId)) {
    // Handled.
  } else if (
    appStore.currentState.liveSlideId === clientSlideId ||
    appStore.currentState.liveSlideId === tempSlide._id
  ) {
    appStore.setLiveSlide("")
    useBroadcastPost(null)
  }

  if (
    appStore.currentState.activeOverlaySlide?.id === clientSlideId ||
    appStore.currentState.activeOverlaySlide?._id === tempSlide._id
  ) {
    clearSlideOverlay({ capture: false })
  }

  appStore.removeActiveSlide(tempSlide)

  // Broadcast deletion via WebSocket for realtime collaboration
  broadcastSlideUpdate("delete-slide", {
    slideId: clientSlideId,
    _id: tempSlide._id,
  })

  // Delete slide online if it has an _id
  if (tempSlide?._id) {
    await deleteSlideAPI(tempSlide)
  }

  if (!options.keepLocalMedia) await releaseLocalMedia(tempSlide)

  if (addToast) {
    toast.add({ title: `${tempSlide?.name} deleted`, icon: "i-tabler-trash" })
  }
  usePosthogCapture("DELETE_SLIDE")
}

// Deletes this device's copy of a deleted slide's media, unless the slide is
// back on the schedule or a library item still owns it. Library rows are keyed
// `_id || id` (see useLibrary.cacheSlidesInLibrary), so a saved slide is filed
// under its server id — looking it up by client id alone missed it and sent us
// into deleteGroup for media that was still owned.
const releaseLocalMedia = async (slide: Slide) => {
  if (appStore.activeSlidesById.has(slide.id)) return
  const itemSaved =
    (await getLibraryItem(slide.id)) ||
    (slide._id ? await getLibraryItem(slide._id) : undefined)
  if (itemSaved) return
  try {
    await useLocalMediaStorage().deleteGroup(slide.id)
  } catch (error) {
    // deleteGroup refuses to delete media another slide still points at.
    // That's the correct outcome, not a failure of this deletion — keep the
    // bytes and move on rather than aborting the rest of the flow.
    console.warn("Local media kept — still referenced by another slide", error)
  }
}

// The operator deleting slides from this schedule: the usual delete, recorded
// as one undo step. A slide not on this schedule (Storage settings can name
// one from anywhere) is deleted without a step.
const deleteSlidesWithUndo = (slideIds: string[], addToast = true) => {
  const removed: Slide[] = []
  slideIds.forEach((slideId) => {
    const slide = slides.value.find(
      (item) => item.id === slideId || item._id === slideId
    )
    if (slide) removed.push({ ...slide })
    void deleteSlide(slideId, addToast, { keepLocalMedia: !!slide })
  })
  if (removed.length) {
    recordSlideMembership(
      removed.length === 1 ? "Delete slide" : `Delete ${removed.length} slides`,
      removed,
      false
    )
  }
}

const deleteMultipleSlides = (slideIds: Array<string>) => {
  slideIds = slideIds.filter((id) => appStore.activeSlidesById.has(id))
  if (!slideIds.length) return
  // Broadcast batch deletion via WebSocket
  broadcastSlideUpdate("batch-delete-slides", { slideIds })

  deleteSlidesWithUndo(slideIds, false)
  toast.add({ title: `${slideIds.length} ${slideIds.length === 1 ? "slide" : "slides"} deleted`, icon: "i-tabler-trash" })
  bulkSelectedSlides.value = []
  bulkSelectSlides.value = false
}

const onUpdateSlide = (slide: Slide, meta?: SlideUpdateMeta) => {
  // Always pause countdown slide before updating it, remembering whether it
  // was actually running so an edit never starts one that was paused.
  const countdownWasRunning =
    slide.type === slideTypes.countdown &&
    activeCountdownInterval.value !== null &&
    activeCountdownSlideId.value === slide.id
  if (slide.type === slideTypes.countdown) {
    // pause the active countdown animation so edits don't conflict
    stopCountdown()
  }

  // Stamp a client-side updatedAt so v-memo detects the change and re-renders the card
  const updatedSlide: Slide = { ...slide, updatedAt: new Date().toISOString() }
  if (!meta?.navigation) {
    recordSlideEdit(appStore.activeSlidesById.get(slide.id), updatedSlide)
  }

  // The store copy has to be current *before* `makeSlideActive` runs. That call
  // kicks off `resolveSlideMedia`, which looks the slide up in `activeSlides` to
  // find the object the grid renders — and `updateSlideInActiveSlides` splices a
  // replacement in, so a lookup made first returned the pre-edit slide. The
  // copy-back at the end of resolution then wrote that slide's *old* background
  // onto the one the operator had just re-styled: picking a cached background
  // applied on the projector and silently reverted in the editor preview.
  appStore.updateSlideInActiveSlides(updatedSlide)
  makeSlideActive(updatedSlide)
  if (meta?.navigation) activeVerseNavigation.remember()

  if (meta?.navigation) moveSlidePosition(updatedSlide)
  else updateSlideOnline(updatedSlide)
  updateLiveOutput(updatedSlide)

  if (
    appStore.currentState.activeOverlaySlide?.id === updatedSlide.id &&
    updatedSlide.type !== slideTypes.countdown
  ) {
    showSlideOverlay(updatedSlide, { capture: false })
  }

  // Resume only a timer that was running before the edit
  if (updatedSlide.type === slideTypes.countdown && countdownWasRunning) {
    startCountdown(updatedSlide)
  }
}

// This function updates specific slide that is not active
const onUpdateInactiveSlide = (slide: Slide) => {
  const updatedSlide: Slide = { ...slide, updatedAt: new Date().toISOString() }
  recordSlideEdit(appStore.activeSlidesById.get(slide.id), updatedSlide)
  applySlideVersion(updatedSlide)
}

// Saves a new version of a slide without moving the selection: the store,
// the editor's copy, the server, and the projector or overlay when it is on
// screen.
const applySlideVersion = (
  updatedSlide: Slide,
  persist: (slide: Slide) => void = updateSlideOnline
) => {
  const countdownWasRunning =
    updatedSlide.type === slideTypes.countdown &&
    activeCountdownInterval.value !== null &&
    activeCountdownSlideId.value === updatedSlide.id
  if (countdownWasRunning) stopCountdown()

  appStore.updateSlideInActiveSlides(updatedSlide)

  // Toolbar actions use the selected slide as their source of truth. Keep that
  // reference in sync even when the edit intentionally uses the inactive-slide
  // persistence path, otherwise toggle buttons continue reading stale styles.
  if (activeSlide.value?.id === updatedSlide.id) {
    activeSlide.value = updatedSlide
  }

  persist(updatedSlide)
  if (countdownWasRunning) {
    startCountdown(updatedSlide)
    return
  }

  updateLiveOutput(updatedSlide)
  if (appStore.currentState.activeOverlaySlide?.id === updatedSlide.id) {
    showSlideOverlay(updatedSlide, { capture: false })
  }
}

// ── Undo ─────────────────────────────────────────────────────────────────────
// Steps for this operator's adds, deletes and edits (see utils/undoHistory).
// Teammates' changes arrive through useRealtimeSlides and are never recorded.

// A library preview stays off the server until its claim lands, and a slide
// carrying one reads to the API as the song being unlocked, so undo and redo
// never bring one back.
const carriesPreviewSong = (slide: Slide) =>
  !!(slide.data as Song | undefined)?.isPreview ||
  (slide.type === slideTypes.songSetlist &&
    getSetlistData(slide).songs.some((item) => item.song?.isPreview))

// Deletes the step's slides that are still on the schedule, keeping their
// media on this device while the step can bring them back. Returns copies of
// what was deleted, or null when nothing was left to delete.
const takeOutSlides = (held: Slide[]) => {
  const present = held
    .map((slide) => slides.value.find((item) => item.id === slide.id))
    .filter((slide): slide is Slide => !!slide)
  present.forEach(
    (slide) => void deleteSlide(slide.id, false, { keepLocalMedia: true })
  )
  return present.length ? present.map((slide) => ({ ...slide })) : null
}

// Puts deleted slides back, each at its place by `index`. The API soft-deletes,
// and creating a slide under its old id revives that record, so the slide
// returns under the same id for every teammate once uploadOfflineSlides sends
// it (straight away, or when the connection is back).
const putBackSlides = (held: Slide[]) => {
  const scheduleId = appStore.currentState.activeSchedule?._id
  const missing = held
    .filter(
      (slide) =>
        slide.scheduleId === scheduleId &&
        !appStore.activeSlidesById.has(slide.id) &&
        !carriesPreviewSong(slide)
    )
    .sort((a, b) => a.index - b.index)
  if (!missing.length) return false
  missing.forEach((slide) => {
    // Undone while its upload is still running: that flow creates it again.
    slidesDeletedWhileCreating.delete(slide.id)
    const restored: Slide = { ...slide }
    delete restored._id
    delete restored.pairId
    const next = appStore.activeSlides.findIndex(
      (other) => other.scheduleId === scheduleId && other.index > slide.index
    )
    appStore.appendActiveSlide(restored, next < 0 ? undefined : next)
    void resolveSlideMedia(restored)
  })
  uploadOfflineSlides()
  return true
}

// Adding and deleting slides are one step run in opposite directions.
const recordSlideMembership = (
  label: string,
  stepSlides: Slide[],
  added: boolean
) => {
  let held = stepSlides.map((slide) => ({ ...slide }))
  const takeOut = () => {
    const removed = takeOutSlides(held)
    if (removed) held = removed
    return !!removed
  }
  const putBack = () => putBackSlides(held)
  recordUndoStep({
    label,
    undo: added ? takeOut : putBack,
    redo: added ? putBack : takeOut,
    // Media kept for an undo goes with the step, unless the slide is back.
    discard: () => held.forEach((slide) => void releaseLocalMedia(slide)),
  })
}

// Puts a slide's fields back to the values a step holds. Fields the step did
// not touch keep whatever they hold now, a teammate's edit included.
const restoreSlideFields = (slideId: string, values: Record<string, any>) => {
  const current = slides.value.find((slide) => slide.id === slideId)
  if (!current) return false
  const restored: Slide = {
    ...current,
    ...pickSlideFields(values, Object.keys(values)),
    updatedAt: new Date().toISOString(),
  }
  if (carriesPreviewSong(restored)) return false
  if (!changedSlideFields(current, restored).length) return false
  applySlideVersion(restored)
  return true
}

// Edits to one slide in quick succession (a slider dragged, a few toggles)
// undo as one step.
const EDIT_MERGE_MS = 1500
let openEdit: {
  slideId: string
  step: UndoStep
  before: Record<string, any>
  after: Record<string, any>
  at: number
} | null = null

const recordSlideEdit = (before: Slide | undefined, after: Slide) => {
  if (!before || before.scheduleId !== appStore.currentState.activeSchedule?._id) {
    return
  }
  if (carriesPreviewSong(before) || carriesPreviewSong(after)) return
  const fields = changedSlideFields(before, after)
  if (!fields.length) return

  const now = Date.now()
  if (
    openEdit?.slideId === after.id &&
    now - openEdit.at < EDIT_MERGE_MS &&
    isLatestUndoStep(openEdit.step)
  ) {
    const edit = openEdit
    // The step keeps each field's oldest value and its newest.
    const firstSeen = fields.filter((field) => !(field in edit.before))
    Object.assign(edit.before, pickSlideFields(before, firstSeen))
    Object.assign(edit.after, pickSlideFields(after, fields))
    edit.at = now
    return
  }

  const values = {
    before: pickSlideFields(before, fields),
    after: pickSlideFields(after, fields),
  }
  const step: UndoStep = {
    label: "Edit slide",
    slideId: after.id,
    undo: () => restoreSlideFields(after.id, values.before),
    redo: () => restoreSlideFields(after.id, values.after),
  }
  openEdit = { slideId: after.id, step, ...values, at: now }
  recordUndoStep(step)
}

// Countdown management functions
const updateCountdownSlide = (
  slide: Slide,
  timeRemaining: number,
  isPlaying: boolean = true,
  options: { remainingMs?: number; syncOverlay?: boolean } = {}
) => {
  const tempSlide = { ...slide }
  tempSlide.data = {
    ...tempSlide.data,
    timeLeft: useMilliToTimeString(timeRemaining),
    remainingMs: isPlaying ? options.remainingMs : undefined,
  } as Countdown
  tempSlide.slideStyle = {
    ...tempSlide.slideStyle,
    isMediaPlaying: isPlaying,
  }
  tempSlide.contents = useSlideContent(tempSlide, tempSlide?.data!!)
  appStore.updateSlideInActiveSlides(tempSlide)

  // Countdown controls are rendered from activeSlide, while timer ticks update
  // the slides collection. Synchronize both so play/pause state is immediate.
  if (activeSlide.value?.id === tempSlide.id) {
    activeSlide.value = tempSlide
  }

  const isActiveOverlay =
    appStore.currentState.activeOverlaySlide?.id === tempSlide.id

  // Overlay outputs derive each visible second locally from remainingMs. Only
  // write the persisted/shared store when playback state changes, not per tick.
  if (!isActiveOverlay || options.syncOverlay) {
    updateLiveOutput(tempSlide)
  }
  if (isActiveOverlay && options.syncOverlay) {
    showSlideOverlay(tempSlide, { capture: false })
  }
}

const startCountdown = (slide: Slide, restartCountdown: boolean = false) => {
  const countdown = slide?.data as Countdown
  if (countdown?.time) {
    const duration = useTimeStringToMilli(
      restartCountdown
        ? (slide.data as Countdown)?.time
        : (slide.data as Countdown)?.timeLeft
    )

    if (
      activeCountdownInterval.value !== null &&
      activeCountdownSlideId.value !== slide.id
    ) {
      cancelAnimationFrame(countdownRAF.value)
      activeCountdownInterval.value = null
      countdownTimeLeft.value = 0
    }

    if (activeCountdownInterval.value === null || restartCountdown) {
      // Stop any existing animation
      if (countdownRAF.value) {
        cancelAnimationFrame(countdownRAF.value)
      }

      // Reset or initialize countdown state
      if (restartCountdown || activeCountdownSlideId.value !== slide.id) {
        countdownTimeLeft.value = duration
        countdownDuration.value = duration
      } else {
        countdownTimeLeft.value =
          countdownTimeLeft.value === 0 ? duration : countdownTimeLeft.value
        countdownDuration.value = duration
      }

      // Record start time
      countdownStartTime.value = performance.now()
      const startTimeLeft = countdownTimeLeft.value
      activeCountdownSlideId.value = slide.id

      // Publish the playing state immediately so toolbar controls do not wait
      // for the first one-second countdown tick before switching to pause.
      updateCountdownSlide(slide, countdownTimeLeft.value, true, {
        remainingMs: startTimeLeft,
        syncOverlay: true,
      })

      // Animation function
      const animate = (currentTime: number) => {
        const elapsed = currentTime - countdownStartTime.value
        const remaining = Math.max(0, startTimeLeft - elapsed)

        // Update only when we cross a second boundary to maintain the same visual update rate
        if (
          Math.floor(remaining / 1000) !==
          Math.floor(countdownTimeLeft.value / 1000)
        ) {
          countdownTimeLeft.value = remaining
          updateCountdownSlide(slide, remaining, true, {
            remainingMs: remaining,
          })
        }

        if (remaining > 0) {
          countdownRAF.value = requestAnimationFrame(animate)
          activeCountdownInterval.value = true
        } else {
          countdownTimeLeft.value = 0
          updateCountdownSlide(slide, 0, false, { syncOverlay: true })
          activeCountdownInterval.value = null
          activeCountdownSlideId.value = null
        }
      }

      // Start the animation
      countdownRAF.value = requestAnimationFrame(animate)
      activeCountdownInterval.value = true
    } else {
      // Pause the countdown
      cancelAnimationFrame(countdownRAF.value)
      activeCountdownInterval.value = null
      updateCountdownSlide(slide, countdownTimeLeft.value, false, {
        syncOverlay: true,
      })
    }
  }
}

const stopCountdown = () => {
  if (countdownRAF.value) {
    cancelAnimationFrame(countdownRAF.value)
  }
  activeCountdownInterval.value = null
  activeCountdownSlideId.value = null
  countdownTimeLeft.value = 0
}

const gotoAction = async (
  title: string,
  version: string,
  options: { durable?: boolean } = {}
) => {
  if (!activeSlide.value) return

  const source = activeSlide.value
  const updatedSlide = await gotoVerse(source, title, version)
  if (activeSlide.value?.id !== source.id ||
    activeSlide.value?.scheduleId !== source.scheduleId) return
  if (updatedSlide) {
    activeSlide.value = updatedSlide
    if (options.durable) activeVerseNavigation.clear()
    else activeVerseNavigation.remember()
    appStore.updateSlideInActiveSlides(updatedSlide)
    updateLiveOutput(activeSlide.value)
    // Regular verse navigation is live position state: its own save, no
    // revision. An explicit version change is an edit and stays durable.
    if (options.durable) updateSlideOnline(activeSlide.value)
    else moveSlidePosition(activeSlide.value)
  }
}

const saveSlide = async (item: Slide) => {
  await saveSlideToLib(item)
}

const openSaveTemplateModal = (slide: Slide) => {
  slideToSaveAsTemplate.value = slide
  showSaveTemplateModal.value = true
}

const addAllSlidesToSelectedSlides = () => {
  bulkSelectedSlides.value = slides.value.map((slide) => slide?.id)
}

const removeAllSelectedSlides = () => {
  bulkSelectedSlides.value = []
  usePosthogCapture("REMOVE_ALL_SELECTED_SLIDES_BTN_CLICKED")
}

const cancelBulkSelection = () => {
  removeAllSelectedSlides()
  bulkSelectSlides.value = false
}

const bulkCardIds = (id: string) =>
  (props.mobile && appStore.pairForSlide(id)?.slideIds) || [id]

const isBulkSelected = (slide: Slide) =>
  bulkCardIds(slide.id).every((id) => bulkSelectedSlides.value.includes(id))

const onPreparationCardClick = (slide: Slide) => {
  if (bulkSelectSlides.value) {
    if (props.mobile) addToSelectedSlides(slide.id, !isBulkSelected(slide))
    return
  }
  makeSlideActive(gridCardSlide(slide), { goLive: false, newlyCreated: false })
}

const addToSelectedSlides = (slideId: string, isSelected: boolean) => {
  const ids = bulkCardIds(slideId)
  bulkSelectedSlides.value = isSelected
    ? [...new Set([...bulkSelectedSlides.value, ...ids])]
    : bulkSelectedSlides.value.filter((id) => !ids.includes(id))
}

const mobileOverlayOnScreen = computed(() => {
  const slide = activeSlide.value
  if (slide?.slideMode !== "overlay") return false
  if (!overlaysV2Enabled.value) {
    return appStore.currentState.activeOverlaySlide?.id === slide.id
  }
  const overlay = overlayFromLegacySlide(slide)
  return !!overlay && liveOverlays.isLive(overlay.id)
})

const openEditorTranscript = () => {
  mobileEditorOpen.value = false
  emit("open-transcript")
}
const openEditorSongPicker = () => {
  mobileEditorOpen.value = false
  useGlobalEmit(appWideActions.openQuickActionPanel, { action: appWideActions.newSongSearch })
}
const mobileTakingLive = ref(false)
const projectEditorSlide = async () => {
  const slide = activeSlide.value
  if (!slide || mobileTakingLive.value) return
  if (!props.mobile) return handleTakeLiveAction(slide)
  mobileTakingLive.value = true
  try {
    await handleTakeLiveAction(slide, { fromEditor: true })
  } finally {
    mobileTakingLive.value = false
  }
}
if (props.mobile) {
  watch(mobileEditorOpen, (open) => {
    emit("editor-visibility", open)
    if (open && activeSlide.value) {
      usePosthogCapture("MOBILE_EDITOR_OPENED", { slideType: activeSlide.value.type })
    }
  })
  watch(activeSlide, (slide) => {
    if (!slide) mobileEditorOpen.value = false
  })
}

// Single source of truth for the editor's props and events. The desktop column
// and the mobile sheet both spread these, so adding a handler in one layout
// cannot silently miss the other.
const editorBindings = computed(() => ({
  slide: activeSlide.value,
  mobile: props.mobile,
  editingBy: activeSlide.value?.id
    ? getSlideEditor(activeSlide.value.id)
    : undefined,
}))

const editorHandlers = {
  "slide-update": (slide: Slide, meta?: SlideUpdateMeta) =>
    onUpdateSlide(slide, meta),
  "inactive-slide-update": (slide: Slide) => onUpdateInactiveSlide(slide),
  // EditLiveContent emits `goto-verse` as (title, version) — forward both, or
  // the Bible version silently falls back to the slide's current one.
  "goto-verse": (...args: Parameters<typeof gotoAction>) => gotoAction(...args),
  "update-bible-version": (version: string) =>
    gotoAction(activeSlide.value?.title!!, version, { durable: true }),
  "take-live": projectEditorSlide,
  // The editor's slide-actions menu is the same component the grid cards use,
  // so it lands on the same handlers. `save-slide` and `save-as-template` read
  // the active slide rather than the payload, matching the grid's binding.
  duplicate: (slide: Slide) => duplicatePreviewSlide(slide),
  "duplicate-as-overlay": (slide: Slide) =>
    duplicatePreviewSlideAsOverlay(slide),
  "save-slide": () => saveSlide(activeSlide.value!!),
  "save-as-template": () => openSaveTemplateModal(activeSlide.value!!),
}
</script>

<style scoped>
.preview-column :deep(.mobile-preview-heading > .actions) {
  margin-inline-start: auto;
  min-width: 0;
  max-width: 100%;
}

.slides-ctn {
  scroll-behavior: smooth;
}
/* .slides-ctn * {
  position: static;
} */
.slides-ctn-3-rows {
  height: 336px;
}

.slides-ctn-2-rows {
  height: 260px;
}
</style>
