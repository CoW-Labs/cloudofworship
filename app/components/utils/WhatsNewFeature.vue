<template>
  <!-- The top item: its picture, what it does, and the panel's one button. -->
  <article class="overflow-hidden rounded-[14px] bg-[#f1f3f6] dark:bg-[#232b3d]">
    <!-- Inline ratio: Tailwind's aspect utilities emit no CSS in this project. -->
    <div class="overflow-hidden" style="aspect-ratio: 2 / 1">
      <img
        :src="item.image"
        alt=""
        decoding="async"
        draggable="false"
        class="whats-new-feature__image block h-full w-full select-none object-cover"
      />
    </div>
    <div class="p-4">
      <p class="flex items-center gap-1.5 text-xs text-gray-500 dark:text-[#9aa3b2]">
        <WhatsNewBadge v-if="unseen" />
        {{ pinned ? "Pinned" : whatsNewAge(item.date) }}
      </p>
      <h3 class="mt-1 text-lg font-bold leading-tight text-slate-900 dark:text-white">
        {{ item.title }}
      </h3>
      <p class="mt-1 text-sm leading-5 text-gray-600 dark:text-[#cfd5e1]">
        {{ item.description }}
      </p>
      <CowButton size="sm" class="mb-1 mt-3" @click="$emit('open')">{{ item.ctaLabel }}</CowButton>
    </div>
  </article>
</template>

<script setup lang="ts">
import WhatsNewBadge from "~/components/utils/WhatsNewBadge.vue"
import { whatsNewAge, type WhatsNewItem } from "~/utils/whatsNew"

defineProps<{ item: WhatsNewItem; pinned?: boolean; unseen?: boolean }>()
defineEmits<{ open: [] }>()
</script>

<style scoped>
/* Settles into its frame as the card lands. */
.whats-new-feature__image {
  animation: whats-new-settle 0.7s cubic-bezier(0.2, 0.7, 0.2, 1) 60ms both;
}
@keyframes whats-new-settle {
  from { transform: scale(1.12); }
}
</style>
