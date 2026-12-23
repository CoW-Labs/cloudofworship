<template>
  <div
    ref="versesPreview"
    class="behavior-smooth overflow-auto bg-white dark:bg-[#222938]"
    :class="inline ? ['mobile-verse-list overscroll-contain', { 'mobile-verse-list--glides': glide }] : 'verse-preview absolute right-0 left-0 top-[46px] z-40 rounded-b-2xl shadow-lg'"
  >
    <!-- One highlight that glides to the active verse, so the eye is carried
         to where the slide went. -->
    <div
      v-if="inline && glide"
      class="mobile-verse-glide"
      :class="{ 'mobile-verse-glide--still': !glide.moves }"
      :style="{ transform: `translateY(${glide.top}px)`, height: `${glide.height}px` }"
      aria-hidden="true"
    />
    <div
      v-if="slide?.type === slideTypes.songSetlist && section !== 'verses'"
      class="flex gap-2 border-b border-gray-200 bg-gray-100 px-4 py-3 dark:border-[#2b3344] dark:bg-[#171d2b]"
      :class="inline ? 'flex-col' : 'sticky top-0 z-10 overflow-x-auto'"
    >
      <!-- Drag a song to reorder the setlist; the active song stays active. -->
      <CowDraggable
        :model-value="songOrder"
        item-key="id"
        class="flex gap-2"
        :class="{ 'w-full flex-col': inline }"
        :animation="200"
        ghost-class="opacity-50"
        :delay="150"
        :delay-on-touch-only="true"
        @update:model-value="reorderSongs"
      >
        <template #item="{ element: item, index }">
          <div
            role="button"
            tabindex="0"
            class="group relative min-w-0 rounded-md border border-transparent px-3 py-2 text-left transition-all cursor-pointer outline-none text-black dark:text-white"
            :class="[
              inline ? 'min-h-11 w-full pr-12' : 'min-w-[150px] max-w-[210px] pr-9',
              item.id === activeSongId
                ? 'bg-gray-200 dark:bg-[#2b3242] shadow-sm ring-2 ring-primary-300 dark:ring-primary-500/50'
                : 'bg-gray-100 dark:bg-[#171d2b] hover:bg-gray-200 dark:hover:bg-[#2b3242] focus:bg-gray-200 dark:focus:bg-[#2b3242]'
            ]"
            @click="$emit('goto-song', savedSongIndex(item))"
            @keydown.enter.prevent="$emit('goto-song', savedSongIndex(item))"
            @keydown.space.prevent="$emit('goto-song', savedSongIndex(item))"
          >
            <p class="truncate text-sm font-bold leading-tight">
              {{ item.song?.title || `Song ${index + 1}` }}
            </p>
            <p
              class="truncate text-xs leading-tight text-black/70 dark:text-white/70"
            >
              {{ item.song?.artist || "Unknown artist" }}
            </p>
            <div
              class="absolute right-2 top-1/2 flex -translate-y-1/2 items-center justify-center transition-opacity"
              :class="section === 'songs' ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'"
            >
              <UButton
                icon="i-tabler-trash"
                size="xs"
                variant="ghost"
                color="gray"
                :aria-label="`Remove ${item.song?.title || `song ${index + 1}`}`"
                class="h-8 w-8 p-0 grid place-items-center hover:bg-gray-200 dark:hover:bg-[#333c4e]"
                :class="{ 'min-h-11 min-w-11': inline }"
                @keydown.stop
                @click.stop="$emit('remove-song', savedSongIndex(item))"
              />
            </div>
          </div>
        </template>
      </CowDraggable>
    </div>

    <!-- Bible verses -->
    <template v-if="slide?.type === slideTypes.bible">
      <UButton
        block
        variant="ghost"
        v-show="verseTemp?.scripture?.trim()"
        v-for="(verseTemp, index) in allChapterVerses"
        :key="`verse-${index}`"
        :id="convertStringToSlug(`${bibleChapter + '-' + verseTemp?.verse}`)"
        class="item rounded-none flex gap-4 px-5 py-3 justify-start border-t border-gray-100 dark:border-[#2b3344] hover:bg-gray-100 dark:hover:bg-[#2b3344] cursor-pointer w-[100%] text-left items-start font-normal text-black dark:text-white"
        :class="{
          'mobile-verse-row mobile-verse-row--bible': inline,
          'mobile-verse-row--active': inline && `${bibleChapter}:${verseTemp?.verse}` === verse,
          'bg-gray-100 dark:bg-[#2b3344]':
            !inline && `${bibleChapter}:${verseTemp?.verse}` === verse,
        }"
        :aria-current="inline && `${bibleChapter}:${verseTemp?.verse}` === verse ? 'true' : undefined"
        @click="$emit('goto-verse', `${bibleChapter}:${verseTemp?.verse}`)"
      >
        <div
          class="verse-reference flex-initial min-w-[7ch] text-xs font-semibold text-gray-500 dark:text-[#7d8695]"
        >
          <template v-if="inline">{{ verseTemp?.verse }}</template>
          <template v-else>{{
            `${bibleChapter?.substring(bibleChapter?.lastIndexOf(" "))}:${
              verseTemp?.verse
            }`
          }}</template>
        </div>
        <div class="verse-words flex-initial w-[100%] text-sm leading-relaxed">
          {{ formatScripturePreview(verseTemp?.scripture) }}
        </div>
        <span
          v-if="inline && onScreen && `${bibleChapter}:${verseTemp?.verse}` === verse"
          class="mobile-on-screen shrink-0 text-[13px] font-semibold text-red-700 dark:text-red-300"
        >
          On screen
        </span>
      </UButton>
    </template>

    <!-- Hymn verses with chorus after Verse 1 -->
    <template v-else-if="slide?.type === slideTypes.hymn">
      <UButton
        block
        variant="ghost"
        v-show="item.content?.trim()"
        v-for="(item, index) in hymnVersesWithChorus"
        :key="`hymn-${index}`"
        :id="item.type === 'chorus' ? 'chorus' : `verse-${item.verseNum}`"
        class="item rounded-none flex gap-4 px-5 py-3 justify-start border-t border-gray-100 dark:border-[#2b3344] hover:bg-gray-100 dark:hover:bg-[#2b3344] cursor-pointer w-[100%] text-left items-start font-normal text-black dark:text-white"
        :class="{
          'mobile-verse-row': inline,
          'mobile-verse-row--active': inline && (item.type === 'chorus' ? displayedVerse === 'Chorus' : `Verse ${item.verseNum}` === displayedVerse),
          'bg-gray-100 dark:bg-[#2b3344]':
            !inline && (item.type === 'chorus' ? verse === 'Chorus' : `Verse ${item.verseNum}` === verse),
        }"
        @click="
          $emit(
            'goto-verse',
            item.type === 'chorus' ? 'Chorus' : `Verse ${item.verseNum}`
          )
        "
      >
        <div
          class="flex-initial min-w-[7ch] text-xs font-semibold text-gray-500 dark:text-[#7d8695]"
        >
          {{ item.type === "chorus" ? "Chorus" : `Verse ${item.verseNum}` }}
        </div>
        <div class="flex-initial w-[100%] text-sm leading-relaxed">
          {{ item.content }}
        </div>
      </UButton>
    </template>

    <!-- Song verses -->
    <template v-else-if="section !== 'songs'">
      <UButton
        block
        variant="ghost"
        v-show="verseTemp?.trim()"
        v-for="(verseTemp, index) in relatedData?.verses"
        :key="`verse-${index}`"
        :id="convertStringToSlug(`Verse ${Number(index) + 1}`)"
        class="item rounded-none flex gap-4 px-5 py-3 justify-start border-t border-gray-100 dark:border-[#2b3344] hover:bg-gray-100 dark:hover:bg-[#2b3344] cursor-pointer w-[100%] text-left items-start font-normal text-black dark:text-white"
        :class="{
          'mobile-verse-row': inline,
          'mobile-verse-row--active': inline && `Verse ${Number(index) + 1}` === verse,
          'bg-gray-100 dark:bg-[#2b3344]':
            !inline && `Verse ${Number(index) + 1}` === verse,
        }"
        :aria-current="inline && `Verse ${Number(index) + 1}` === verse ? 'true' : undefined"
        @click="$emit('goto-verse', `Verse ${Number(index) + 1}`)"
      >
        <div
          class="flex-initial min-w-[7ch] text-xs font-semibold text-gray-500 dark:text-[#7d8695]"
        >
          {{ `Verse ${Number(index) + 1}` }}
        </div>
        <div class="flex-initial w-[100%] text-sm leading-relaxed">
          {{ verseTemp }}
        </div>
        <UTooltip
          v-if="verseTranslations[Number(index)]?.length"
          text="This line has been translated"
          class="shrink-0 ml-auto self-center"
        >
          <UIcon name="i-ph-translate" class="block w-4 h-4 text-primary" />
        </UTooltip>
      </UButton>
    </template>
  </div>
</template>
<script setup lang="ts">
import { useResizeObserver } from "@vueuse/core"
import { useAppStore } from "~/store/app"
import { motionReduced } from "~/utils/motion"
import {
  buildTranslationLookup,
  getSongTranslation,
  lineKey,
  songOnSlide,
} from "~/utils/songTranslation"
import type {
  Scripture,
  Slide,
  BibleVerse,
  Hymn,
  Song,
  SongSetlistData,
  SongSetlistItem,
} from "~/types"

const props = defineProps<{
  slide: Slide
  verse: string
  section?: "songs" | "verses"
  inline?: boolean
  onScreen?: boolean
}>()
const emit = defineEmits<{
  (e: "goto-verse", verse: string): void
  (e: "goto-song", index: number): void
  (e: "remove-song", index: number): void
  (e: "reorder-songs", songs: SongSetlistItem[]): void
}>()

const allChapterVerses = ref<BibleVerse[]>()
const relatedData = ref<Hymn | Song | null>(null)
const displayedVerse = computed(() => props.inline ? props.verse.split(":")[0] : props.verse)
const bibleChapter = computed(() => props.verse?.split(":")?.[0])
const versesPreview = ref<HTMLDivElement | null>(null)
const setlistData = computed<SongSetlistData>(() => {
  const data = props.slide?.data as SongSetlistData | undefined
  return {
    songs: Array.isArray(data?.songs) ? data.songs : [],
    activeSongIndex: data?.activeSongIndex || 0,
  }
})

// The order on screen. A drop shows here at once, while the reorder is still
// being saved; the saved setlist replaces it as soon as it arrives.
const songOrder = ref<SongSetlistItem[]>([])
watch(
  () => setlistData.value.songs,
  (songs) => {
    songOrder.value = [...songs]
  },
  { immediate: true }
)
const activeSongId = computed(
  () => setlistData.value.songs[setlistData.value.activeSongIndex]?.id
)
// Clicks name a song by its place in the saved setlist, which a pending
// reorder has not changed yet.
const savedSongIndex = (item: SongSetlistItem) =>
  setlistData.value.songs.findIndex((song) => song.id === item.id)
const reorderSongs = (songs: SongSetlistItem[]) => {
  songOrder.value = songs
  emit("reorder-songs", songs)
}

// Build hymn verses list with chorus after Verse 1
const hymnVersesWithChorus = computed(() => {
  const items: {
    type: "verse" | "chorus"
    content: string
    verseNum: number
  }[] = []
  const verses = relatedData.value?.verses || []
  const chorus = (relatedData.value as Hymn | null)?.chorus
  const hasChorus = props.slide?.hasChorus && chorus && chorus !== "false"

  verses.forEach((verse: string, index: number) => {
    items.push({ type: "verse", content: verse, verseNum: index + 1 })
    // Add chorus after Verse 1
    if (index === 0 && hasChorus) {
      items.push({ type: "chorus", content: chorus, verseNum: 0 })
    }
  })

  return items
})

const getAllChapterVerses = async () => {
  const slideVersion =
    (props.slide?.data as Scripture | undefined)?.version || ""
  const chapter = await useScriptureChapter(props.verse, slideVersion)
  // console.log("chapter", chapter?.content)
  allChapterVerses.value = chapter?.content as BibleVerse[]
}

// Return connected Hymn / Song object related
const getSongOrHymnObj = async () => {
  switch (props.slide?.type) {
    case slideTypes.hymn:
      return useHymn(props.slide.songId!)
    case slideTypes.song: {
      const song = songOnSlide(props.slide)
      return useSong(
        song ? { ...song } : props.slide.songId!,
        props.slide?.slideStyle?.linesPerSlide
      )
    }
    case slideTypes.songSetlist: {
      const activeItem = setlistData.value.songs[setlistData.value.activeSongIndex]
      return activeItem
        ? useSong(
            activeItem.song ? { ...activeItem.song } : activeItem.songId,
            props.slide?.slideStyle?.linesPerSlide
          )
        : null
    }
    default:
      return null
  }
}

// Each song verse's translated lines, found by lyric text (the same lookup the
// slide uses). Empty for a verse with none, or a song with no translation.
const verseTranslations = computed<string[][]>(() => {
  const verses: string[] = relatedData.value?.verses || []
  if (props.slide?.type === slideTypes.hymn) return []
  const song =
    [songOnSlide(props.slide), relatedData.value as Song | null].find((candidate) =>
      getSongTranslation(candidate)
    ) || null
  const translation = getSongTranslation(song)
  if (!song || !translation) return verses.map(() => [])
  const lookup = buildTranslationLookup(song, translation)
  return verses.map((verseText) =>
    (verseText || "")
      .split(/\r?\n/)
      .map((line) => lookup.get(lineKey(line)) || "")
      .filter(Boolean)
  )
})

const convertStringToSlug = (str: string) => {
  return str
    .toLowerCase()
    .replaceAll("1 ", "one-")
    .replaceAll("2 ", "two-")
    .replaceAll("3 ", "three-")
    .replaceAll(" ", "-")
    .replaceAll(":", "-")
}

const formatScripturePreview = (scripture: string | null = "") => {
  return (scripture || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

onMounted(() => {
  if (props.verse?.includes(":")) {
    getAllChapterVerses()
  }
  // Scroll active verse into view on first open
  nextTick(() => scrollActiveVerseIntoView())
})

// The phone's list: where the highlight sits, measured from the active row.
const glide = ref<{ top: number; height: number; moves: boolean } | null>(null)
const activeRow = () =>
  versesPreview.value?.querySelector<HTMLElement>(".mobile-verse-row--active")

const placeGlide = () => {
  const list = versesPreview.value
  const row = activeRow()
  if (!list || !row) {
    glide.value = null
    return
  }
  const previous = glide.value
  const top = row.offsetTop
  glide.value = {
    top,
    height: row.offsetHeight,
    // Across half a chapter it would only streak past, so it jumps.
    moves: !!previous && Math.abs(previous.top - top) < list.clientHeight,
  }
}

// Keeps the active verse in the middle, so the next one is always in view.
const followActiveVerse = () => {
  const list = versesPreview.value
  const settled = !!glide.value
  placeGlide()
  if (!list || !glide.value) return
  const { top, height, moves } = glide.value
  list.scrollTo({
    top: top - (list.clientHeight - height) / 2,
    behavior: settled && moves && !motionReduced() ? "smooth" : "instant",
  })
}

if (props.inline) {
  // The rows arrive after the chapter or song has loaded, and rewrap when the
  // phone turns.
  watch([allChapterVerses, relatedData], followActiveVerse, { flush: "post" })
  useResizeObserver(versesPreview, placeGlide)
}

const scrollActiveVerseIntoView = () => {
  if (!versesPreview.value) return
  if (props.inline) return followActiveVerse()

  let selector: string | null = null

  if (props.slide?.type === slideTypes.bible) {
    // Bible button IDs are generated in the template as:
    //   convertStringToSlug(`${bibleChapter}-${verseTemp.verse}`)
    // e.g. bibleChapter="John 3", verse=16 → id="john-3-16"
    // Reconstruct the exact same ID from props.verse ("John 3:16").
    const verseNum = props.verse?.split(":")?.[1]?.split("-")?.[0]
    if (verseNum && bibleChapter.value) {
      const id = convertStringToSlug(`${bibleChapter.value}-${verseNum}`)
      selector = `#${id}`
    }
  } else if (props.slide?.type === slideTypes.hymn) {
    // Hymn IDs: "chorus" or "verse-{n}"
    if (displayedVerse.value === "Chorus") {
      selector = "#chorus"
    } else {
      const verseNum = displayedVerse.value?.split(" ")?.[1]
      if (verseNum) selector = `#verse-${verseNum}`
    }
  } else {
    // Song IDs: convertStringToSlug("Verse {n}") — digits get stripped to "verse-"
    // Match by the data label instead: look for the item at the correct index.
    const verseNum = props.verse?.split(" ")?.[1]
    if (verseNum) {
      // Find the nth .item button (1-indexed)
      const allItems = versesPreview.value.querySelectorAll(".item")
      const target = allItems[Number(verseNum) - 1] as HTMLElement | undefined
      target?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      return
    }
  }

  if (selector) {
    try {
      const el = versesPreview.value.querySelector(
        selector
      ) as HTMLElement | null
      el?.scrollIntoView({ block: "nearest" })
    } catch (err) {
      // querySelector throws SyntaxError for invalid selectors (e.g. book names
      // with dots or leading hyphens). This is safe to ignore — the list remains
      // visible; only the auto-scroll is skipped.
    }
  }
}

watch(
  () => props.slide,
  (newVal, oldVal) => {
    if (newVal?.id !== oldVal?.id) {
      // Slide changed — wait for the list to re-render then scroll
      nextTick(() => scrollActiveVerseIntoView())
    }
  },
  { immediate: true }
)

// Scroll whenever the active verse changes (next/prev navigation on the same slide)
watch(
  () => props.verse,
  () => {
    nextTick(() => scrollActiveVerseIntoView())
  }
)

watch(bibleChapter, () => {
  if (props.slide.type === slideTypes.bible) getAllChapterVerses()
})

// Re-fetch chapter verses when the user switches Bible translation.
// The version is stored on the slide's data object (set by gotoScripture),
// NOT in the store's defaultBibleVersion (which is only set when no version exists yet).
const appStore = useAppStore()
watch(
  () => (props.slide?.data as Scripture | undefined)?.version,
  (newVersion, oldVersion) => {
    if (
      newVersion &&
      newVersion !== oldVersion &&
      props.slide?.type === slideTypes.bible
    ) {
      getAllChapterVerses()
    }
  }
)

watch(
  () => props.slide,
  async (_slide, _previous, onCleanup) => {
    if (props.section === "songs") return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    const data = await getSongOrHymnObj()
    if (cancelled) return
    relatedData.value = data
    if (props.section === "verses") nextTick(scrollActiveVerseIntoView)
  },
  { immediate: true }
)

// Return bible verses in proximity to currentVerse
// const nearBibleVerses = computed(() => {
//   if (props.slide?.type === slideTypes.bible) {
//     const verseLineup: Scripture[] = []
//     const currentVerse = Number(props.verse?.split(":")?.[1])
//     const verseNumbers = getNumberRange(currentVerse)

//     verseNumbers?.forEach((n) => {
//       if (allChapterVerses.value?.[n]) {
//         verseLineup.push(allChapterVerses.value?.[n])
//       }
//     })

//     return verseLineup
//   }
//   return []
// })

const getNumberRange = (number: number, rangeBound = 20) => {
  const lowerRange = []
  const higherRange = []

  if (number <= rangeBound) {
    for (let i = 1; i <= number; i++) {
      lowerRange.push(i)
    }
  } else {
    for (let i = number - 9; i < number; i++) {
      lowerRange.push(i)
    }
  }

  for (let i = number + 1; i <= number + rangeBound; i++) {
    higherRange.push(i)
  }

  const range = new Set(
    [...lowerRange, number, ...higherRange]?.filter((n) => n !== 0)
  )

  return Array.from(range)
}
</script>

<style scoped>
.mobile-verse-list {
  position: relative;
  background: transparent;
}
.mobile-verse-glide {
  position: absolute;
  inset: 0 0 auto;
  border-radius: 14px;
  background: var(--cow-m-surface);
  pointer-events: none;
  transition: transform 0.32s cubic-bezier(0.2, 0.7, 0.2, 1),
    height 0.32s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.mobile-verse-glide--still {
  transition: none;
}
.mobile-verse-list .mobile-verse-row {
  align-items: baseline;
  gap: 12px;
  min-height: 48px;
  margin-bottom: 4px;
  padding: 11px 12px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--cow-m-muted);
  position: relative;
  transition: color 0.2s ease, scale 0.16s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.mobile-verse-list .mobile-verse-row--active {
  background: var(--cow-m-surface);
  color: var(--cow-m-ink);
}
.mobile-verse-list--glides .mobile-verse-row--active {
  background: transparent;
}
.mobile-verse-list .mobile-verse-row:active {
  scale: 0.985;
  color: var(--cow-m-ink);
}
/* A tap leaves a phone's row in its hover state, which read as a second
   active verse. */
@media (hover: hover) {
  .mobile-verse-list .mobile-verse-row:not(.mobile-verse-row--active):hover {
    background: color-mix(in srgb, var(--cow-m-surface) 60%, transparent);
    color: var(--cow-m-ink);
  }
}
.mobile-on-screen {
  animation: on-screen-in 0.32s cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
}
@keyframes on-screen-in {
  from {
    opacity: 0;
    transform: translateX(8px) scale(0.9);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mobile-verse-glide {
    transition: none;
  }
  .mobile-on-screen {
    animation: none;
  }
}
.mobile-verse-row--bible .verse-reference {
  flex: none;
  min-width: 14px;
  color: var(--cow-m-accent);
  font-size: 15px;
}
.mobile-verse-row--bible .verse-words {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  line-height: 1.4;
}
</style>
