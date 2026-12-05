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
          :icon-override="SongsIcon"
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
          <template v-else>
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
import { describePreviewItem, type PillarPreview, type PillarPreviewItem } from "~/utils/pillar"
import SongsIcon from "~/components/svgs/SongsIcon.vue"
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
const songAction = (item: PillarPreviewItem): QuickAction => ({ icon: "i-bx-music", action: "", ...describePreviewItem(item) })
</script>
