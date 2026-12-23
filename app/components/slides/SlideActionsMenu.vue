<template>
  <MoreActionsMenu
    ref="menuRef"
    v-slot="{ close }"
    flush
    :mobile="mobile"
    :trigger-label="mobile ? 'Slide actions' : undefined"
    :trigger-class="triggerClass"
    :icon-class="iconClass"
    @update:open="$emit('update:open', $event)"
  >
    <UButton
      v-if="
        slide.slideMode !== 'overlay' &&
        (slide.type === slideTypes.text ||
          slide.type === slideTypes.bible ||
          slide.type === slideTypes.interlude)
      "
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          $emit('duplicate', slide)
          close()
        }
      "
    >
      <template #leading><CopyIcon class="w-4 h-4" /></template>
      Duplicate Slide
    </UButton>

    <UButton
      v-if="canDuplicateAsOverlay"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          $emit('duplicate-as-overlay', slide)
          close()
        }
      "
    >
      <template #leading><StackSimpleIcon class="w-4 h-4" /></template>
      Duplicate as Overlay
    </UButton>

    <!-- A song slide is already backed by the library song it was created
    from, so "save to library" is redundant here — edit the source instead.
    A setlist edits whichever of its songs is currently showing. -->
    <UButton
      v-if="canEditSong && slide?.slideMode !== 'overlay'"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          close()
          handleEditSongClick()
        }
      "
    >
      <template #leading><EditIcon class="w-4 h-4" /></template>
      {{
        slide?.type === slideTypes.songSetlist
          ? "Edit active song in library"
          : "Edit song in library"
      }}
    </UButton>

    <ConfirmDialog
      v-if="
        slide?.slideMode !== 'overlay' &&
        (slide?.type === slideTypes.text ||
          slide?.type === slideTypes.media ||
          slide?.type === slideTypes.hymn ||
          slide?.type === slideTypes.interlude ||
          slide?.type === slideTypes.presentation)
      "
      button-icon="i-bx-save"
      no-tooltip
      button-variant="ghost"
      button-color="gray"
      :button-label="
        slide?.type === slideTypes.hymn
          ? 'Save Hymn as Song'
          : 'Save to Library'
      "
      :header="
        slide?.type === slideTypes.hymn
          ? 'Save Hymn as Song'
          : 'Save to Library'
      "
      button-styles=""
      :label="
        slide?.type === slideTypes.hymn
          ? 'You are about to save this hymn as a song for easy update, song slide benefits and future access. Continue?'
          : 'You are about to save this slide to your library for quick and easy access in the future. Continue?'
      "
      @confirm="
        () => {
          handleSaveConfirm()
          close()
        }
      "
    >
      <template #icon><SaveIcon class="w-4 h-4" /></template>
    </ConfirmDialog>

    <UButton
      v-if="canDownloadMedia(slide)"
      variant="ghost"
      color="gray"
      block
      :loading="downloadingMedia"
      @click.stop.prevent="
        () => {
          handleDownloadMediaClick()
          close()
        }
      "
    >
      <template v-if="!downloadingMedia" #leading>
        <DownloadIcon class="w-4 h-4" />
      </template>
      Download Media
    </UButton>

    <UButton
      v-if="canSaveAsTemplate"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          handleSaveAsTemplateClick()
          close()
        }
      "
    >
      <template #leading><TemplatesIcon class="w-4 h-4" /></template>
      Save as Template
    </UButton>

    <!-- A verse or a song keeps its words and takes a template's look. -->
    <UButton
      v-if="canApplyTemplate"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          handleApplyTemplateClick()
          close()
        }
      "
    >
      <template #leading><TemplatesIcon class="w-4 h-4" /></template>
      Apply a Template
    </UButton>

    <!-- Pairs need a camera, so a camera slide is where a pair starts: pick
         the slide to show with it. In a pair, the same picker changes the
         camera's partner. -->
    <UButton
      v-if="pairCameraId"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          useGlobalEmit(appWideActions.startSlidePair, {
            cameraId: pairCameraId,
            pairId: pair?.id,
          })
          close()
        }
      "
    >
      <template #leading>
        <UIcon name="i-tabler-layout-columns" class="w-4 h-4" />
      </template>
      {{ pair ? "Change Paired Slide" : "Start a Pair" }}
    </UButton>

    <!-- Splits a slide pair back into two ordinary slides. Nothing is deleted,
         so it needs no confirmation. -->
    <UButton
      v-if="pair"
      variant="ghost"
      color="gray"
      block
      @click.stop.prevent="
        () => {
          useGlobalEmit(appWideActions.unpairSlides, pair!.id)
          close()
        }
      "
    >
      <template #leading>
        <UIcon name="i-tabler-layout-columns" class="w-4 h-4" />
      </template>
      Unpair Slides
    </UButton>

    <slot />
    <ConfirmDialog
      button-icon="i-tabler-trash"
      no-tooltip
      button-variant="ghost"
      button-color="red"
      button-label="Delete Slide"
      header="Delete slide"
      button-styles="more-item-danger"
      label="Delete this slide? Cmd/Ctrl + Z brings it back."
      @confirm="
        () => {
          useGlobalEmit(appWideActions.deleteSlide, slide)
          close()
        }
      "
    >
      <template #icon><DeleteIcon class="w-4 h-4" /></template>
    </ConfirmDialog>
  </MoreActionsMenu>
</template>

<script setup lang="ts">
/**
 * The per-slide actions menu (duplicate, save to library, download media,
 * delete…).
 *
 * Extracted from SlideCard so the slide editor can offer the same actions next
 * to the slide's name. On mobile that is the only place they are reachable at
 * all: the editor covers the grid, so the card's own menu is off screen for as
 * long as the operator is editing.
 */
import { appWideActions } from "~/utils/constants"
import type { Slide, Song, SongSetlistData } from "~/types"
import { useAuthStore } from "~/store/auth"
import { useAppStore } from "~/store/app"
import { canBePairTarget, isCameraSlide } from "~/utils/slidePairs"
import { textBoxesOf } from "~/utils/textBoxes"
import { lookOf } from "~/utils/templates/apply"

const authStore = useAuthStore()
const appStore = useAppStore()
const { hasAccessToFeature } = useSubscription()
const { getLibraryItem } = useLibrary()
const { canDownloadMedia, downloadSlideMedia } = useSlideMediaDownload()

const props = defineProps<{
  slide: Slide
  mobile?: boolean
  triggerClass?: string
  iconClass?: string
}>()

const emit = defineEmits([
  "duplicate",
  "duplicate-as-overlay",
  "save-slide",
  "save-as-template",
  "update:open",
])

// SlideCard opens this menu from a right-click on the card itself.
const menuRef = ref<{ open: () => void; close: () => void } | null>(null)
defineExpose({
  open: () => menuRef.value?.open(),
  close: () => menuRef.value?.close(),
})

const pair = computed(() => appStore.pairForSlide(props.slide?.id))

// The camera a pair starts from, or whose partner changes. On a pair's card
// the menu may be showing the words, so the pair's camera stands in.
const pairCameraId = computed(() => {
  const current = pair.value
  if (!current) return canBePairTarget(props.slide) ? props.slide.id : null
  if (isCameraSlide(props.slide)) return props.slide.id
  return (
    current.slideIds.find((id) => isCameraSlide(appStore.activeSlidesById.get(id))) ??
    null
  )
})

const canDuplicateAsOverlay = computed(
  () =>
    props.slide.slideMode !== "overlay" &&
    (props.slide.type === slideTypes.time ||
      (props.slide.type === slideTypes.text &&
        [slideLayoutTypes.full_text, slideLayoutTypes.heading_sub].includes(
          props.slide.layout
        )))
)

const handleSaveConfirm = () => {
  if (!hasAccessToFeature("new-library")) {
    useGlobalEmit("show-upgrade-modal")
    usePosthogCapture("UPGRADE_PROMPT_SHOWN", {
      feature: "My Library",
      location: "slide_card_save",
    })
  } else {
    emit("save-slide", props.slide?.id)
  }
}

// Opens the library's song editor on the song this slide was created from,
// preferring the saved library copy over the snapshot carried on the slide.
// The song this slide edits: its own for a song slide, the active entry for a
// setlist. Undefined for every other slide type, which hides the action.
const editableSong = computed<Song | undefined>(() => {
  if (props.slide?.type === slideTypes.songSetlist) {
    const data = props.slide?.data as SongSetlistData | undefined
    return data?.songs?.[data?.activeSongIndex || 0]?.song
  }
  if (props.slide?.type === slideTypes.song) {
    return props.slide?.data as Song | undefined
  }
  return undefined
})

const editableSongId = computed(() => {
  if (props.slide?.type === slideTypes.songSetlist) {
    const data = props.slide?.data as SongSetlistData | undefined
    const activeItem = data?.songs?.[data?.activeSongIndex || 0]
    return (
      activeItem?.songId || activeItem?.song?._id || activeItem?.song?.id || ""
    )
  }
  return (
    props.slide?.songId ||
    editableSong.value?._id ||
    editableSong.value?.id ||
    ""
  )
})

// A song slide always knows its song, by object or by id; a setlist needs at
// least one song in it.
const canEditSong = computed(
  () =>
    (props.slide?.type === slideTypes.song ||
      props.slide?.type === slideTypes.songSetlist) &&
    !!editableSongId.value
)

const handleEditSongClick = async () => {
  const songId = editableSongId.value
  const libraryItem = songId ? await getLibraryItem(songId) : undefined
  const song = (libraryItem?.content as Song) || editableSong.value

  if (!song) {
    useToast().add({
      icon: "i-bx-error",
      title: "This slide is not linked to a song yet",
      color: "red",
    })
    return
  }

  useGlobalEmit(appWideActions.addSong, song)
}

// Saves the slide's own media file to the user's computer, named after the
// slide (e.g. "Sunday Promo.mp4" → "sunday_promo.mp4"). Cloud-only media is
// pulled down first, so this can run for a while on a large video.
const downloadingMedia = ref(false)

const handleDownloadMediaClick = async () => {
  if (downloadingMedia.value) return
  downloadingMedia.value = true
  try {
    await downloadSlideMedia(props.slide)
  } finally {
    downloadingMedia.value = false
  }
}

// Only a slide with free layout boxes has a layout worth keeping. Teams
// churches save freely; others reach the upgrade modal from the click.
const { isEnabled: templatesEnabled } = useFeatureFlags("view-slide-templates")

const canSaveAsTemplate = computed(
  () =>
    templatesEnabled.value &&
    (props.slide?.type === slideTypes.text ||
      props.slide?.type === slideTypes.bible ||
      props.slide?.type === slideTypes.song ||
      props.slide?.type === slideTypes.hymn) &&
    props.slide?.slideMode !== "overlay" &&
    !!textBoxesOf(props.slide)
)

const canApplyTemplate = computed(
  () => templatesEnabled.value && !!lookOf(props.slide)
)

const handleApplyTemplateClick = () => {
  useGlobalEmit(appWideActions.newTemplates, { lookSlideId: props.slide.id })
}

const handleSaveAsTemplateClick = () => {
  if (!hasAccessToFeature("new-templates")) {
    useGlobalEmit("show-upgrade-modal", { feature: "new-templates" })
    usePosthogCapture("UPGRADE_PROMPT_SHOWN", {
      feature: "Slide Templates",
      location: "slide_card_template",
    })
  } else {
    emit("save-as-template", props.slide)
  }
}
</script>
