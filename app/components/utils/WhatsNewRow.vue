<template>
  <!-- Built like a Quick Actions row, with a picture where the icon goes. -->
  <button
    type="button"
    class="whats-new-row flex w-full items-center gap-3 border-t border-white/80 p-3 text-left transition-colors first:border-t-0 hover:bg-white/55 dark:border-[#1b2233] dark:hover:bg-[#2b3242]/60"
    @click="$emit('open')"
  >
    <!-- Inline ratio: Tailwind's aspect utilities emit no CSS in this project. -->
    <img
      :src="item.image"
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      class="block w-[68px] shrink-0 select-none rounded-lg object-cover"
      style="aspect-ratio: 4 / 3"
    />
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1.5 text-sm font-medium text-gray-800 dark:text-[#e8ebf2]">
        <span class="truncate">{{ item.title }}</span>
        <WhatsNewBadge v-if="unseen" />
      </span>
      <span class="mt-0.5 block text-xs leading-[17px] text-gray-500 dark:text-[#9aa3b2]">
        {{ item.description }}
      </span>
    </span>
    <UIcon
      :name="item.link.type === 'external' ? 'i-ph-arrow-up-right' : 'i-ph-caret-right'"
      class="h-4 w-4 shrink-0 text-gray-400 dark:text-[#7d8695]"
    />
  </button>
</template>

<script setup lang="ts">
import WhatsNewBadge from "~/components/utils/WhatsNewBadge.vue"
import type { WhatsNewItem } from "~/utils/whatsNew"

defineProps<{ item: WhatsNewItem; unseen?: boolean }>()
defineEmits<{ open: [] }>()
</script>

<style scoped>
.whats-new-row:focus-visible {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: -2px;
}
</style>
