<template>
  <section class="overflow-hidden rounded-[var(--ds-radius-card)] border border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900">
    <div class="flex items-center gap-2.5 px-3.5 py-3">
      <span class="grid size-8 shrink-0 place-items-center rounded-full bg-neutral-100 text-[var(--ds-ink-muted)] dark:bg-neutral-800">
        <UIcon :name="applied ? 'i-ph-check' : 'i-ph-list-checks'" class="size-[18px]" aria-hidden="true" />
      </span>
      <div>
        <h3 class="text-sm font-semibold">{{ applied ? "Added to schedule" : "Schedule preview" }}</h3>
        <p class="text-xs text-[var(--ds-ink-muted)]">
          {{ preview.items.length }} {{ preview.items.length === 1 ? "change" : "changes" }}
          <template v-if="active && preview.items.length"> to review</template>
          <template v-else-if="!active && !applied"> in this earlier draft</template>
        </p>
      </div>
    </div>

    <div v-if="active && preview.items.length" class="space-y-2 px-3 pb-3">
      <div
        v-for="item in preview.items"
        :key="item.opId"
        class="min-w-0 overflow-hidden rounded-[var(--ds-radius-tile)] border border-neutral-200 bg-[var(--ds-surface)] [overflow-wrap:anywhere] dark:border-neutral-700"
      >
        <ActionCard
          :action="songAction(item)"
          :icon-override="isSongItem(item) ? SongsIcon : undefined"
          :expanded="!collapsed.includes(item.opId)"
          compact
          show-subtext
          @select="toggleItem(item.opId)"
        >
          <template #actions>
            <UIcon name="i-ph-caret-down" class="size-4 text-gray-500" :class="{ 'rotate-180': !collapsed.includes(item.opId) }" aria-hidden="true" />
          </template>
        </ActionCard>
        <div v-if="!collapsed.includes(item.opId)" class="border-t border-neutral-100 px-3 py-2.5 dark:border-neutral-800">
          <template v-if="item.kind === 'newSong'">
            <p class="text-xs text-[var(--ds-ink-muted)]">
              {{ item.visibility === "global" ? "Shared globally" : "Only your church" }}
            </p>
            <PillarSlides :item="item">
              <details class="mt-2">
                <summary class="cursor-pointer text-xs text-[var(--ds-ink-muted)]">Show lyrics</summary>
                <p class="mt-1 whitespace-pre-wrap text-xs">{{ item.lyrics }}</p>
              </details>
            </PillarSlides>
          </template>
          <ol v-else-if="item.kind === 'setlist'" class="list-decimal space-y-0.5 pl-5 text-sm">
            <li v-for="(song, index) in item.songs" :key="index">
              {{ song.title }}
              <span class="text-xs text-[var(--ds-ink-muted)]">
                · {{ song.artist || "Unknown artist" }}<template v-if="song.isNew"> · new</template>
              </span>
            </li>
          </ol>
          <template v-else-if="item.kind === 'replaceSong'">
            <p class="text-sm">
              <span class="text-[var(--ds-ink-muted)] line-through">{{ item.from.title }}</span>
              <UIcon name="i-ph-arrow-right" class="mx-1 size-3.5 align-middle" aria-hidden="true" />
              {{ item.song.title }}
              <span class="text-xs text-[var(--ds-ink-muted)]">· {{ item.song.artist || "Unknown artist" }}</span>
            </p>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">The slide keeps its place in the schedule.</p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'scripture'">
            <div v-if="localPassages[item.slide.ref]" class="space-y-1 text-xs">
              <p v-for="verse in localPassages[item.slide.ref]!.verses.slice(0, OPENING_VERSES)" :key="verse.verse">
                <sup class="mr-0.5 text-[var(--ds-ink-muted)]">{{ verse.verse }}</sup>{{ verse.text }}
              </p>
              <p class="text-[var(--ds-ink-muted)]">
                <template v-if="localPassages[item.slide.ref]!.verses.length > OPENING_VERSES">
                  and {{ localPassages[item.slide.ref]!.verses.length - OPENING_VERSES }} more.
                </template>
                {{ localPassages[item.slide.ref]!.version }}
              </p>
            </div>
            <div v-else-if="item.slide.passage" class="space-y-1 text-xs">
              <p v-for="verse in item.slide.passage.verses" :key="verse.verse">
                <sup class="mr-0.5 text-[var(--ds-ink-muted)]">{{ verse.verse }}</sup>{{ verse.text }}
              </p>
              <p class="text-[var(--ds-ink-muted)]">
                <template v-if="item.slide.passage.more">and {{ item.slide.passage.more }} more {{ item.slide.passage.more === 1 ? "verse" : "verses" }}. </template>
                Shown here in {{ item.slide.passage.version }}; the slide uses your Bible version.
              </p>
            </div>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'text'">
            <p v-if="item.slide.heading" class="text-sm font-semibold">{{ item.slide.heading }}</p>
            <p v-if="item.slide.body" class="whitespace-pre-wrap text-xs">
              <template v-for="(part, index) in unclearParts(item.slide.body)" :key="index">
                <mark v-if="part.unclear" class="rounded bg-amber-100 px-0.5 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" title="Pillar couldn't read this word. Fix it after Apply.">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'countdown'">
            <p class="text-sm">{{ item.slide.label }} <span class="font-mono">{{ countdownTime(item.slide.minutes).slice(3) }}</span></p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'interlude'">
            <p class="text-sm font-semibold">{{ item.slide.heading }}</p>
            <p v-if="item.slide.subtitle" class="text-xs text-[var(--ds-ink-muted)]">{{ item.slide.subtitle }}</p>
          </template>
          <template v-else-if="item.kind === 'addSong'">
            <PillarSlides :item="item">
              <p v-if="item.song.lyrics" class="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-[var(--ds-ink-muted)]">{{ item.song.lyrics }}</p>
              <p v-if="item.song.partial" class="text-xs text-[var(--ds-ink-muted)]">The full song is added when you apply.</p>
            </PillarSlides>
          </template>
        </div>
      </div>
    </div>
    <div v-if="active && preview.items.length" class="flex justify-end px-3 pb-4">
      <CowButton size="md" icon="i-ph-check" label="Apply now" :disabled="disabled" @click="$emit('apply')" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from "vue"
import { readLocalPassage } from "~/composables/useScripture"
import type { QuickAction } from "~/types"
import { countdownTime, describePreviewItem, type PillarPreview, type PillarPreviewItem } from "~/utils/pillar"
import SongsIcon from "~/components/svgs/SongsIcon.vue"
import ActionCard from "~/components/utils/ActionCard.vue"
import PillarSlides from "./PillarSlides.vue"

const props = defineProps<{ preview: PillarPreview; active: boolean; applied?: boolean; disabled: boolean }>()
defineEmits<{ apply: [] }>()

const collapsed = ref<string[]>([])

// Scripture is previewed in the church's own Bible version when this device
// has it downloaded, so the preview matches the slide Apply makes. Otherwise
// it falls back to the server's KJV opening verses.
const OPENING_VERSES = 2
const localPassages = ref<Record<string, { version: string; verses: { verse: number; text: string }[] }>>({})
watch(
  () => props.preview.items,
  async (items) => {
    for (const item of items) {
      if (item.kind !== "slide" || item.slide.kind !== "scripture" || item.slide.ref in localPassages.value) continue
      const passage = await readLocalPassage(item.slide.ref)
      if (passage) localPassages.value = { ...localPassages.value, [item.slide.ref]: passage }
    }
  },
  { immediate: true }
)
const toggleItem = (id: string) => {
  collapsed.value = collapsed.value.includes(id)
    ? collapsed.value.filter((item) => item !== id)
    : [...collapsed.value, id]
}
const SLIDE_ICONS = { text: "i-ph-text-aa", scripture: "i-ph-book-open", countdown: "i-ph-timer", interlude: "i-ph-flag-banner" } as const
const isSongItem = (item: PillarPreviewItem) => item.kind !== "slide"
const songAction = (item: PillarPreviewItem): QuickAction => ({
  icon: item.kind === "slide" ? SLIDE_ICONS[item.slide.kind] : "i-bx-music",
  action: "",
  ...describePreviewItem(item),
})

/** Splits text so each [unclear] word from a photo of notes can be highlighted. */
const unclearParts = (text: string) =>
  text.split(/(\[unclear\])/).filter(Boolean).map((part) => ({ text: part, unclear: part === "[unclear]" }))
</script>
