<template>
  <section class="overflow-hidden rounded-[var(--ds-radius-card)] bg-[var(--ds-brand-soft)] dark:bg-[var(--ds-night-card)]">
    <div class="flex items-center gap-2 px-3.5 py-3">
      <UIcon
        :name="applied ? 'i-ph-check-circle' : 'i-ph-calendar-blank'"
        class="size-[18px] shrink-0 text-[var(--ds-brand-text)]"
        aria-hidden="true"
      />
      <h3 class="min-w-0 flex-1 truncate text-sm font-semibold">{{ applied ? "Added to schedule" : "Schedule preview" }}</h3>
      <span class="shrink-0 rounded-full bg-[var(--ds-surface)] px-2 py-0.5 text-xs font-medium text-[var(--ds-ink-muted)]">
        {{ preview.items.length }} {{ preview.items.length === 1 ? "change" : "changes" }}
      </span>
    </div>

    <div v-if="active && preview.items.length" class="space-y-2 px-3 pb-3">
      <div
        v-for="item in preview.items"
        :key="item.opId"
        class="min-w-0 overflow-hidden rounded-[var(--ds-radius-tile)] bg-[var(--ds-surface)] [overflow-wrap:anywhere]"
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
            <UIcon name="i-ph-caret-down" class="size-4 text-gray-500" :class="{ 'rotate-180': !collapsed.includes(item.opId) }" aria-hidden="true" />
          </template>
        </ActionCard>
        <div v-if="!collapsed.includes(item.opId)" class="px-3 pb-3 pt-2">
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
          <template v-else-if="item.kind === 'slide'">
            <p v-if="item.slide?.heading" class="text-sm font-medium [overflow-wrap:anywhere]">{{ item.slide.heading }}</p>
            <p v-if="item.slide?.kind === 'text' && typeof item.slide.body === 'string' && item.slide.body.trim()" class="whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{{ item.slide.body.trim() }}</p>
            <p v-else-if="typeof item.slide?.subtitle === 'string' && item.slide.subtitle" class="text-xs [overflow-wrap:anywhere]">{{ item.slide.subtitle }}</p>
            <p v-if="item.slide?.kind === 'countdown' && typeof item.slide.label === 'string' && item.slide.label" class="text-sm font-medium [overflow-wrap:anywhere]">{{ item.slide.label }}</p>
            <p class="text-xs text-[var(--ds-ink-muted)]">{{ item.position?.label }}</p>
          </template>
          <template v-else-if="item.kind === 'setlist'">
            <ol class="list-decimal space-y-0.5 pl-5 text-sm [overflow-wrap:anywhere]">
              <li v-for="(song, index) in item.songs" :key="index">
                {{ song.title }}<span v-if="song.artist" class="text-xs text-[var(--ds-ink-muted)]"> · {{ song.artist }}</span>
              </li>
            </ol>
            <p class="mt-1 text-xs text-[var(--ds-ink-muted)]">{{ item.position?.label }}</p>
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
import { ref } from "vue"
import type { QuickAction } from "~/types"
import type { PillarPreview, PillarPreviewItem, PillarSlideItem } from "~/utils/pillar"
import { getIconBySlideType } from "~/utils/slideTypeIcon"
import ActionCard from "~/components/utils/ActionCard.vue"
import PillarSlides from "./PillarSlides.vue"

defineProps<{ preview: PillarPreview; active: boolean; applied?: boolean; disabled: boolean }>()
defineEmits<{ apply: [] }>()

const collapsed = ref<string[]>([])
const toggleItem = (id: string) => {
  collapsed.value = collapsed.value.includes(id)
    ? collapsed.value.filter((item) => item !== id)
    : [...collapsed.value, id]
}
// The same line icons the slide chip shows, so a card matches the slide it makes.
const SLIDE_KIND_TYPES: Record<string, string> = { text: slideTypes.text, interlude: slideTypes.interlude, countdown: slideTypes.countdown, scripture: slideTypes.bible }
const iconFor = (item: PillarPreviewItem) => {
  if (item.kind === "newSong" || item.kind === "addSong") return getIconBySlideType(slideTypes.song) ?? undefined
  if (item.kind === "setlist") return getIconBySlideType(slideTypes.songSetlist) ?? undefined
  const kind = (item as Partial<PillarSlideItem>).slide?.kind
  return getIconBySlideType(SLIDE_KIND_TYPES[kind ?? ""] ?? slideTypes.text) ?? undefined
}

// Any item the panel doesn't recognise still gets a plain row, so one new
// kind from the server can't blank the whole card (and with it, Apply).
const songAction = (item: PillarPreviewItem): QuickAction => {
  if (item.kind === "newSong") {
    return { icon: "i-bx-music", action: "", name: item.title, desc: `Create song · ${item.artist || "Unknown artist"}` }
  }
  if (item.kind === "addSong") {
    return { icon: "i-bx-music", action: "", name: item.song.title, desc: `Add to schedule · ${item.position.label}` }
  }
  if (item.kind === "setlist") {
    const titles = (item.songs ?? []).map((song) => song.title)
    return { icon: "i-bx-music", action: "", name: `Setlist · ${titles.length} songs`, desc: `Add to schedule · ${item.position?.label ?? "In the schedule"}` }
  }
  const slide = item as Partial<PillarSlideItem>
  const kind = slide.slide?.kind
  const label = kind === "text" ? "Text slide" : kind === "interlude" ? "Interlude" : kind === "countdown" ? "Countdown" : "Slide"
  const countdownName = kind === "countdown" && Number(slide.slide?.minutes) > 0 ? `${slide.slide!.minutes} min countdown` : ""
  return {
    icon: kind === "countdown" ? "i-bx-time" : "i-ph-text-aa",
    action: "",
    name: slide.slide?.heading || countdownName || label,
    desc: `Add ${label.toLowerCase()} · ${slide.position?.label ?? "In the schedule"}`,
  }
}
</script>
