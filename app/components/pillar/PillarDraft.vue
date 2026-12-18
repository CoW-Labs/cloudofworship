<template>
  <section class="pillar-draft overflow-hidden rounded-[var(--ds-radius-card)] bg-[var(--ds-brand-soft)] dark:bg-[var(--ds-night-card)]" :class="{ 'is-applied': applied }">
    <div class="flex items-center gap-2 px-3.5 py-3">
      <UIcon
        :key="applied ? 'applied' : 'draft'"
        :name="applied ? 'i-ph-check-circle' : 'i-ph-calendar-blank'"
        class="pillar-draft-icon size-[18px] shrink-0 text-[var(--ds-brand-text)]"
        aria-hidden="true"
      />
      <h3 class="min-w-0 flex-1 truncate text-sm font-semibold">{{ applied ? "Added to schedule" : disabled ? "Adding to schedule" : "Not added yet" }}</h3>
      <span class="shrink-0 rounded-full bg-[var(--ds-surface)] px-2 py-0.5 text-xs font-medium text-[var(--ds-ink-muted)]">
        {{ preview.items.length }} {{ preview.items.length === 1 ? "change" : "changes" }}
      </span>
    </div>

    <div v-if="(active || applied) && preview.items.length" class="space-y-2 px-3 pb-3">
      <div
        v-for="(item, itemIndex) in preview.items"
        :key="item.opId"
        class="pillar-draft-item min-w-0 overflow-hidden rounded-[var(--ds-radius-tile)] bg-[var(--ds-surface)] [overflow-wrap:anywhere]"
        :style="{ '--i': Math.min(itemIndex, 8) }"
      >
        <ActionCard
          :action="songAction(item)"
          :icon-override="iconFor(item)"
          :expanded="!collapsed.includes(item.opId)"
          compact
          show-subtext
          @select="toggleItem(item.opId)"
        >
          <template #actions>
            <UIcon name="i-ph-caret-down" class="pillar-caret size-4 text-gray-500" :class="{ 'rotate-180': !collapsed.includes(item.opId) }" aria-hidden="true" />
          </template>
        </ActionCard>
        <div v-if="!collapsed.includes(item.opId)" class="pillar-draft-body px-3 pb-3 pt-2">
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
          <ol v-else-if="item.kind === 'setlist'" class="list-decimal space-y-0.5 pl-5 text-sm [overflow-wrap:anywhere]">
            <li v-for="(song, index) in item.songs" :key="index">
              {{ song.title }}
              <span class="text-xs text-[var(--ds-ink-muted)]">
                · {{ song.artist || "Unknown artist" }}<template v-if="song.isNew"> · new</template>
              </span>
            </li>
          </ol>
          <template v-else-if="item.kind === 'showAlert'">
            <p class="text-sm [overflow-wrap:anywhere]">“{{ item.text }}”</p>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">
              {{ item.live ? `Goes on the congregation's screen now, at the ${item.position}.` : "Saved in Alerts, ready for you to send." }}
            </p>
          </template>
          <template v-else-if="item.kind === 'stageCountdown'">
            <p v-if="item.clear" class="text-sm">Goes off the stage display.</p>
            <template v-else>
              <p class="text-sm">{{ item.seconds ? lengthName(item) : `${item.minutes} minutes` }}<template v-if="item.text"> · {{ item.text }}</template></p>
              <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">Counts down on the stage display only. The congregation's screen stays as it is.</p>
            </template>
          </template>
          <template v-else-if="item.kind === 'newSchedule'">
            <p class="text-sm [overflow-wrap:anywhere]">{{ item.name }}</p>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">An empty schedule that opens in place of this one.</p>
          </template>
          <template v-else-if="item.kind === 'editSetlist'">
            <ol class="list-decimal space-y-0.5 pl-5 text-sm [overflow-wrap:anywhere]">
              <li v-for="(song, index) in item.songs" :key="index">
                {{ song.title }}
                <span v-if="!song.kept" class="text-xs text-[var(--ds-ink-muted)]">· {{ song.artist || "Unknown artist" }}<template v-if="song.isNew"> · new</template> · added</span>
              </li>
            </ol>
            <p v-if="item.removed.length" class="mt-1 text-xs text-[var(--ds-ink-muted)]">
              Taken out: <span v-for="(song, index) in item.removed" :key="index" class="line-through">{{ song.title }}<template v-if="index < item.removed.length - 1">, </template></span>
            </p>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">The setlist keeps its place in the schedule.</p>
          </template>
          <template v-else-if="item.kind === 'replaceSong'">
            <p class="text-sm">
              <span class="text-[var(--ds-ink-muted)] line-through">{{ item.from.title }}</span>
              <UIcon name="i-ph-arrow-right" class="mx-1 size-3.5 align-middle" aria-hidden="true" />
              {{ item.song.title }}
              <span class="text-xs text-[var(--ds-ink-muted)]">· {{ item.song.artist || "Unknown artist" }}</span>
            </p>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">The slide keeps its place in the schedule.</p>
          </template>
          <template v-else-if="item.kind === 'editSlide'">
            <template v-for="change in [normalizePillarEdit(item.slide)]" :key="item.opId">
              <template v-if="change.content">
                <p v-if="'heading' in change.content && change.content.heading" class="text-sm font-semibold">{{ change.content.heading }}</p>
                <p v-if="change.content.kind === 'text' && change.content.body" class="whitespace-pre-wrap text-xs">{{ change.content.body }}</p>
                <p v-if="change.content.kind === 'interlude' && change.content.subtitle" class="text-xs text-[var(--ds-ink-muted)]">{{ change.content.subtitle }}</p>
                <p v-if="change.content.kind === 'scripture'" class="text-sm">{{ change.content.label ?? "Same passage" }}<span v-if="change.content.version" class="text-xs text-[var(--ds-ink-muted)]"> · {{ change.content.version }}</span></p>
                <p v-if="change.content.kind === 'hymn'" class="text-sm">Hymn {{ change.content.number }}, “{{ change.content.title }}”</p>
                <p v-if="change.content.kind === 'countdown'" class="text-sm">{{ [(change.content.minutes || change.content.seconds) && lengthName(change.content), change.content.label].filter(Boolean).join(" · ") }}</p>
                <p v-if="change.content.kind === 'time'" class="text-sm">{{ change.content.label }}</p>
              </template>
              <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">{{ editSummary(change) }}</p>
            </template>
          </template>
          <template v-else-if="item.kind === 'restyleSlide'">
            <p class="text-sm">Now in the “{{ item.templateName }}” look. Its words stay the same.</p>
          </template>
          <template v-else-if="item.kind === 'moveSlide'">
            <p class="text-sm">{{ item.position.label }}</p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'scripture'">
            <div v-if="localPassages[passageKey(item.slide)]" class="space-y-1 text-xs">
              <p v-for="verse in localPassages[passageKey(item.slide)]!.verses.slice(0, OPENING_VERSES)" :key="verse.verse">
                <sup class="mr-0.5 text-[var(--ds-ink-muted)]">{{ verse.verse }}</sup>{{ verse.text }}
              </p>
              <p class="text-[var(--ds-ink-muted)]">
                <template v-if="localPassages[passageKey(item.slide)]!.verses.length > OPENING_VERSES">
                  and {{ localPassages[passageKey(item.slide)]!.verses.length - OPENING_VERSES }} more.
                </template>
                {{ localPassages[passageKey(item.slide)]!.version }}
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
          <PillarSlides v-else-if="item.kind === 'slide' && item.slide.kind === 'text'" :item="item">
            <p v-if="item.slide.heading" class="text-sm font-semibold">{{ item.slide.heading }}</p>
            <p v-if="item.slide.body" class="whitespace-pre-wrap text-xs">
              <template v-for="(part, index) in unclearParts(item.slide.body)" :key="index">
                <mark v-if="part.unclear" class="rounded bg-amber-100 px-0.5 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" title="Pillar couldn't read this word. Fix it in the schedule.">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
          </PillarSlides>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'hymn'">
            <p class="text-sm">Hymn {{ item.slide.number }} from your hymnal</p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'video'">
            <p class="truncate text-sm text-[var(--ds-ink-muted)]">{{ item.slide.url }}</p>
          </template>
          <template v-else-if="item.kind === 'slide' && item.slide.kind === 'time'">
            <p class="text-sm">Shows the current time<span v-if="item.slide.label"> · {{ item.slide.label }}</span></p>
          </template>
          <PillarSlides v-else-if="item.kind === 'slide' && item.slide.kind === 'countdown'" :item="item">
            <p class="text-sm">{{ item.slide.label }} <span class="font-mono">{{ countdownTime(item.slide.minutes, item.slide.seconds).slice(3) }}</span></p>
          </PillarSlides>
          <PillarSlides v-else-if="item.kind === 'slide' && item.slide.kind === 'interlude'" :item="item">
            <p class="text-sm font-semibold">{{ item.slide.heading }}</p>
            <p v-if="item.slide.subtitle" class="text-xs text-[var(--ds-ink-muted)]">{{ item.slide.subtitle }}</p>
          </PillarSlides>
          <template v-else-if="item.kind === 'addSong'">
            <PillarSlides :item="item">
              <p v-if="item.song.lyrics" class="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-[var(--ds-ink-muted)]">{{ item.song.lyrics }}</p>
              <p v-if="item.song.partial" class="text-xs text-[var(--ds-ink-muted)]">The full song goes into the schedule.</p>
            </PillarSlides>
          </template>
        </div>
      </div>
    </div>
    <!-- Changes go in on their own; this only shows when adding them failed. -->
    <div v-if="active && !applied && !disabled && preview.items.length" class="flex justify-end px-3 pb-4">
      <CowButton size="md" icon="i-ph-arrow-clockwise" label="Try again" @click="$emit('apply')" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from "vue"
import { readLocalPassage } from "~/composables/useScripture"
import type { QuickAction } from "~/types"
import { countdownTime, describePreviewItem, lengthName, normalizePillarEdit, type PillarPreview, type PillarPreviewItem, type PillarSlideChange } from "~/utils/pillar"
import { getIconBySlideType } from "~/utils/slideTypeIcon"
import ActionCard from "~/components/utils/ActionCard.vue"
import PillarSlides from "./PillarSlides.vue"

const props = defineProps<{ preview: PillarPreview; active: boolean; applied?: boolean; disabled: boolean }>()
defineEmits<{ apply: [] }>()

const collapsed = ref<string[]>([])

// Scripture is previewed in the church's own Bible version when this device
// has it downloaded, so the preview matches the slide Apply makes. Otherwise
// it falls back to the server's KJV opening verses.
const OPENING_VERSES = 2
// The same passage can be on the card in two versions.
const passageKey = (slide: { ref: string; version?: string }) => `${slide.ref}|${slide.version ?? ""}`
const localPassages = ref<Record<string, { version: string; verses: { verse: number; text: string }[] }>>({})
watch(
  () => props.preview.items,
  async (items) => {
    for (const item of items) {
      if (item.kind !== "slide" || item.slide.kind !== "scripture" || passageKey(item.slide) in localPassages.value) continue
      const passage = await readLocalPassage(item.slide.ref, item.slide.version)
      if (passage) localPassages.value = { ...localPassages.value, [passageKey(item.slide)]: passage }
    }
  },
  { immediate: true }
)
const toggleItem = (id: string) => {
  collapsed.value = collapsed.value.includes(id)
    ? collapsed.value.filter((item) => item !== id)
    : [...collapsed.value, id]
}
// The same line icons the slide chip shows, so a card matches the slide it makes.
const SLIDE_KIND_TYPES: Record<string, string> = { text: slideTypes.text, interlude: slideTypes.interlude, countdown: slideTypes.countdown, scripture: slideTypes.bible, hymn: slideTypes.hymn, video: slideTypes.media, time: slideTypes.time }
const libraryType = (item: PillarPreviewItem) => (item.kind === "slide" && item.slide.kind === "library" ? item.slide.type : undefined)
const iconFor = (item: PillarPreviewItem) => {
  if (item.kind === "restyleSlide" || item.kind === "moveSlide") return undefined
  if (item.kind === "showAlert") return undefined
  if (item.kind === "stageCountdown" || item.kind === "newSchedule") return undefined
  if (item.kind === "setlist" || item.kind === "editSetlist") return getIconBySlideType(slideTypes.songSetlist) ?? undefined
  if (item.kind === "editSlide") return getIconBySlideType(normalizePillarEdit(item.slide).type) ?? undefined
  if (item.kind !== "slide") return getIconBySlideType(slideTypes.song) ?? undefined
  return getIconBySlideType(libraryType(item) ?? SLIDE_KIND_TYPES[item.slide.kind] ?? slideTypes.text) ?? undefined
}
const SLIDE_ICONS = { text: "i-ph-text-aa", scripture: "i-ph-book-open", hymn: "i-ph-music-notes", video: "i-ph-video", time: "i-ph-clock", library: "i-ph-bookmark-simple", countdown: "i-ph-timer", interlude: "i-ph-flag-banner" } as const
const songAction = (item: PillarPreviewItem): QuickAction => ({
  icon:
    item.kind === "editSlide"
      ? "i-ph-pencil-simple"
      : item.kind === "slide"
      ? SLIDE_ICONS[item.slide.kind]
      : item.kind === "restyleSlide"
        ? "i-ph-paint-brush"
        : item.kind === "moveSlide"
          ? "i-ph-arrows-down-up"
          : item.kind === "showAlert"
            ? "i-bx-bell"
            : item.kind === "stageCountdown"
              ? "i-ph-timer"
              : item.kind === "newSchedule"
                ? "i-bx-calendar-plus"
          : "i-bx-music",
  action: "",
  ...describePreviewItem(item),
})

/** What else an edit changes besides the words shown above it, in one line. */
const editSummary = (change: PillarSlideChange) => {
  const parts: string[] = []
  if (change.template) parts.push(`the “${change.templateName ?? "chosen"}” look`)
  if (change.style) parts.push("a new text style")
  if (change.background) parts.push(change.background.kind === "solid" ? "a solid background" : "a gradient background")
  if (change.boxes) parts.push(`a new layout of ${change.boxes.length} text box${change.boxes.length === 1 ? "" : "es"}`)
  if (change.addBoxes) parts.push(`${change.addBoxes.length} new text box${change.addBoxes.length === 1 ? "" : "es"}`)
  if (change.autoLayout) parts.push("the automatic layout")
  if (!parts.length) return "Only its words change."
  return `Gets ${parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`}.`
}

/** Splits text so each [unclear] word from a photo of notes can be highlighted. */
const unclearParts = (text: string) =>
  text.split(/(\[unclear\])/).filter(Boolean).map((part) => ({ text: part, unclear: part === "[unclear]" }))
</script>

<style scoped>
/* Motion: opacity and transform only, on the design system's quick-out ease,
   and none of it under reduced motion. Each card plays once, when it mounts. */
@media (prefers-reduced-motion: no-preference) {
  .pillar-draft-item { animation: pillar-draft-rise 260ms cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(60ms + var(--i) * 45ms); }
  .pillar-draft-body { animation: pillar-draft-fade 200ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-caret { transition: transform 200ms cubic-bezier(.2, .7, .2, 1); }

  /* Applied: the check pops in and a brand ring glows once around the card. */
  .is-applied .pillar-draft-icon { animation: pillar-draft-pop 320ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-draft.is-applied::after { animation: pillar-draft-glow 900ms cubic-bezier(.2, .7, .2, 1) both; }
}

.pillar-draft { position: relative; }
.pillar-draft::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 2px var(--ds-brand);
  opacity: 0;
  pointer-events: none;
}

@keyframes pillar-draft-rise {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes pillar-draft-fade {
  from { opacity: 0; transform: translateY(-3px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes pillar-draft-pop {
  0% { opacity: 0; transform: scale(0.4) rotate(-12deg); }
  70% { opacity: 1; transform: scale(1.15) rotate(0); }
  100% { transform: scale(1); }
}

@keyframes pillar-draft-glow {
  0%, 100% { opacity: 0; }
  30% { opacity: 0.8; }
}
</style>
