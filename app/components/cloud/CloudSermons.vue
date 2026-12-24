<template>
  <div>
    <!-- ONE SERMON -->
    <template v-if="openSermon">
      <!-- Keyed, so a half-typed title never carries over to another sermon. -->
      <header :key="openSermon.id" class="cloud-settle pt-2">
        <h3 class="ds-display-point-title text-gray-900 dark:text-white">
          <CowInlineText
            :model-value="openSermon.title"
            label="Message title"
            placeholder="Untitled sermon"
            :save="(title) => saveTags({ title })"
          />
        </h3>
        <div class="mt-3 text-base font-medium">
          <CowInlineText
            :model-value="openSermon.preacher"
            label="Preacher"
            placeholder="Add the preacher"
            :maxlength="80"
            :options="preachers"
            :save="(preacher) => saveTags({ preacher })"
          />
        </div>
        <p class="mt-1.5 text-[15px] text-gray-600 dark:text-[#a7afbd]">
          {{ formatSermonDay(openSermon.startedAt) }}, {{ formatSermonLength(openSermon.durationSeconds) }}
        </p>
      </header>

      <CloudProblem v-if="detailFailed" @retry="open(openSermon.id)" />
      <div v-else-if="!detail" class="mt-6"><CowSkeleton variant="row" :count="6" /></div>
      <template v-else>
        <section v-if="scriptures.length" class="mt-7">
          <h4 class="cloud-sermon__label">
            {{ scriptures.length === 1 ? "1 scripture" : `${scriptures.length} scriptures` }}
          </h4>
          <div class="overflow-hidden rounded-2xl bg-[#f1f3f6] dark:bg-[#222938]">
            <button
              v-for="stop in shownScriptures"
              :key="stop.verse"
              type="button"
              class="cloud-scripture"
              @click="readFrom(stop.index)"
            >
              <span class="flex items-baseline justify-between gap-3">
                <span class="font-semibold text-primary-700 dark:text-primary-300">{{ stop.verse }}</span>
                <span class="text-[13px] tabular-nums text-gray-600 dark:text-[#a7afbd]">{{ stop.time }}</span>
              </span>
              <span v-if="passages[stop.verse]" class="mt-1 line-clamp-3 text-[15px] leading-normal">
                {{ passages[stop.verse] }}
              </span>
            </button>
            <button
              v-if="shownScriptures.length < scriptures.length"
              type="button"
              class="cloud-scripture text-sm font-medium"
              @click="allScriptures = true"
            >
              Show {{ scriptures.length - shownScriptures.length }} more
            </button>
          </div>
        </section>

        <section v-if="transcript.paragraphs.length" class="mt-7">
          <h4 class="cloud-sermon__label">Transcript</h4>
          <template v-if="reading">
            <p
              v-for="(paragraph, index) in transcript.paragraphs"
              :key="index"
              class="cloud-paragraph"
              :class="{ 'is-lit': index === lit }"
              :data-paragraph="index"
            >
              <span class="block text-[13px] tabular-nums text-gray-600 dark:text-[#a7afbd]">
                {{ formatOffset(paragraph.offsetSeconds) }}
              </span>
              {{ paragraph.text }}
            </p>
          </template>
          <template v-else>
            <p class="line-clamp-3 text-base leading-relaxed">{{ transcript.paragraphs[0]?.text }}</p>
            <CowButton variant="secondary" size="sm" class="mt-4" @click="read('button')">Read it all</CowButton>
          </template>
        </section>
      </template>
    </template>

    <!-- THE LIST -->
    <template v-else>
      <CloudProblem v-if="!sermons && failed.sermons" @retry="loadSermons" />
      <CowSkeleton v-else-if="!sermons" variant="row" :count="6" />
      <EmptyState
        v-else-if="!sermons.length"
        icon="i-bx-microphone"
        sub="No sermons yet"
        desc="Use Transcribe on a Sunday and the sermon is kept here, verses and all."
      />
      <button
        v-for="sermon in sermons ?? []"
        v-else
        :key="sermon.id"
        type="button"
        class="cloud-sermon"
        :data-sermon="sermon.id"
        @click="open(sermon.id)"
      >
        <span class="cloud-sermon__day">
          <span class="text-lg font-semibold leading-none tabular-nums">{{ new Date(sermon.startedAt).getDate() }}</span>
          <span class="text-[13px] leading-none">{{ monthOf(sermon) }}</span>
        </span>
        <span class="min-w-0 flex-1">
          <span class="flex items-baseline gap-3">
            <span class="min-w-0 flex-1 truncate text-base font-semibold">{{ sermon.title || "Untitled sermon" }}</span>
            <span v-if="!sermon.title" class="shrink-0 text-[13px] font-medium text-primary-700 dark:text-primary-300">
              Add a title
            </span>
          </span>
          <span class="block truncate text-sm text-gray-600 dark:text-[#a7afbd]">{{ detailsOf(sermon) }}</span>
          <span v-if="sermon.verses.length" class="block truncate text-sm text-gray-600 dark:text-[#a7afbd]">
            {{ versesOf(sermon) }}
          </span>
        </span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { readLocalPassage } from "~/composables/useScripture"

const props = defineProps<{ scroller: () => HTMLElement | null }>()
const emit = defineEmits<{ opened: [title: string | undefined] }>()

const MAX_LIST_VERSES = 3
const MAX_SCRIPTURES = 5
const { sermons, preachers, failed, loadSermons, fetchSermon, saveSermonTags } = useCloud()
const toast = useToast()

const openId = ref<string | null>(null)
const openSermon = computed(() => sermons.value?.find((row) => row.id === openId.value) ?? null)
const detail = shallowRef<CloudSermonDetail | null>(null)
const detailFailed = ref(false)
const lit = ref<number | null>(null)
const reading = ref(false)
const allScriptures = ref(false)
// Verse text by label, for the ones this device's Bible has.
const passages = shallowRef<Record<string, string>>({})

const detailsOf = (sermon: CloudSermon) =>
  [
    sermon.preacher,
    new Date(sermon.startedAt).toLocaleDateString("en-GB", { weekday: "long" }),
    formatSermonLength(sermon.durationSeconds),
  ]
    .filter(Boolean)
    .join(", ")

const monthOf = (sermon: CloudSermon) =>
  new Date(sermon.startedAt).toLocaleDateString("en-GB", { month: "short" })

const versesOf = ({ verses }: CloudSermon) => {
  const rest = verses.length - MAX_LIST_VERSES
  return verses.slice(0, MAX_LIST_VERSES).join(", ") + (rest > 0 ? ` and ${rest} more` : "")
}

const transcript = computed(() => sermonParagraphs(detail.value?.segments ?? []))

// Each scripture, at the first moment it comes up.
const scriptures = computed(() => {
  const stops = new Map<string, { verse: string; index: number; time: string }>()
  detail.value?.segments.forEach((segment, index) =>
    segment.verses.forEach((verse) => {
      if (!stops.has(verse)) stops.set(verse, { verse, index, time: formatOffset(segment.offsetSeconds) })
    })
  )
  return [...stops.values()]
})
// Never "Show 1 more": that row may as well be the scripture itself.
const shownScriptures = computed(() =>
  allScriptures.value || scriptures.value.length <= MAX_SCRIPTURES + 1
    ? scriptures.value
    : scriptures.value.slice(0, MAX_SCRIPTURES)
)

watch(scriptures, async (stops) => {
  passages.value = {}
  const found = await Promise.all(
    stops.map(async ({ verse }) => {
      const key = verseLookupKey(verse)
      const passage = key ? await readLocalPassage(key) : null
      return [verse, passage?.verses.map(({ text }) => text).join(" ") ?? ""] as const
    })
  )
  if (scriptures.value === stops) passages.value = Object.fromEntries(found)
})

const open = async (id: string) => {
  openId.value = id
  detail.value = null
  detailFailed.value = false
  lit.value = null
  reading.value = false
  allScriptures.value = false
  const sermon = openSermon.value
  if (!sermon) return
  props.scroller()?.scrollTo({ top: 0 })
  usePosthogCapture("SERMON_OPENED", { hasTitle: !!sermon.title, hasPreacher: !!sermon.preacher })
  try {
    const loaded = await fetchSermon(id)
    if (openId.value === id) detail.value = loaded
  } catch {
    if (openId.value === id) detailFailed.value = true
  }
}

// One at a time, so the last thing typed is the last thing saved.
let lastSave: Promise<unknown> = Promise.resolve()
const saveTags = (change: { title?: string; preacher?: string }): Promise<boolean> => {
  const id = openId.value
  const run = async () => {
    const sermon = sermons.value?.find((row) => row.id === id)
    if (!sermon) return false
    try {
      const saved = await saveSermonTags(sermon.id, change)
      usePosthogCapture("SERMON_TAGS_CHANGED", {
        hasTitle: !!saved.title,
        hasPreacher: !!saved.preacher,
        location: "cloud",
      })
      toast.add({ title: "Saved for the whole church", icon: "i-bx-check", color: "green" })
      return true
    } catch {
      toast.add({ title: "Couldn't save that. Try again.", icon: "i-bx-error", color: "red" })
      return false
    }
  }
  const save = lastSave.then(run)
  lastSave = save
  return save
}

const read = (from: "button" | "scripture") => {
  if (reading.value) return
  reading.value = true
  usePosthogCapture("SERMON_TRANSCRIPT_OPENED", { from })
}

/** Opens the transcript where a scripture was first mentioned. */
const readFrom = async (segment: number) => {
  read("scripture")
  const index = transcript.value.at[segment] ?? 0
  lit.value = index
  await nextTick()
  const scroller = props.scroller()
  const row = scroller?.querySelector<HTMLElement>(`[data-paragraph="${index}"]`)
  if (!scroller || !row) return
  const top = scroller.scrollTop + row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12
  scroller.scrollTo({ top, behavior: motionReduced() ? "auto" : "smooth" })
}

/** Back to the list, at the sermon that was open. */
const back = () => {
  const id = openId.value
  if (!id) return
  openId.value = null
  detail.value = null
  nextTick(() => {
    const card = props.scroller()?.querySelector<HTMLElement>(`[data-sermon="${id}"]`)
    card?.scrollIntoView({ block: "nearest" })
    card?.focus({ preventScroll: true })
  })
}
// The date, since the title is already the heading right below.
watch(openSermon, (sermon) => emit("opened", sermon ? formatCloudDay(sermon.startedAt) : undefined))
defineExpose({ back })
</script>

<style scoped>
.cloud-sermon {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  width: calc(100% + 1rem);
  margin: 0 -0.5rem 0.25rem;
  padding: 0.625rem 0.5rem;
  border-radius: 1rem;
  text-align: left;
  transition: background-color 0.15s;
}
.cloud-sermon:hover {
  background: #f1f3f6;
}
.cloud-sermon__day {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 56px;
  height: 56px;
  border-radius: 0.875rem;
  color: var(--ds-purple-800);
  background: var(--ds-lilac-100);
}
.cloud-sermon__label {
  margin-bottom: 0.625rem;
  font-size: 0.9375rem;
  font-weight: 600;
}
.cloud-scripture {
  display: block;
  width: 100%;
  padding: 0.875rem 1rem;
  text-align: left;
  transition: background-color 0.15s;
}
.cloud-scripture:hover {
  background: var(--ds-lilac-100);
}
/* The group clips its corners, so the ring sits inside the row. */
.cloud-scripture:focus-visible {
  outline-offset: -3px !important;
}
.cloud-paragraph {
  margin: 0 -0.75rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.875rem;
  font-size: 1rem;
  line-height: 1.625;
  contain: layout paint;
}
.cloud-paragraph.is-lit {
  background: var(--ds-lilac-100);
}
/* The heading settles onto the sheet as a sermon opens. */
.cloud-settle {
  animation: cloud-settle 0.32s cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
}
@keyframes cloud-settle {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
}
</style>

<style>
html.dark .cloud-sermon:hover {
  background: #222938;
}
html.dark .cloud-sermon__day {
  color: var(--ds-purple-200);
}
html.dark .cloud-sermon__day,
html.dark .cloud-scripture:hover,
html.dark .cloud-paragraph.is-lit {
  background: var(--ds-purple-950);
}
</style>
