<template>
  <nav
    class="grid shrink-0 gap-1 border-t border-gray-200 bg-white px-2 pt-1.5 dark:border-gray-800 dark:bg-[#171d2b]"
    :class="showPillar ? 'grid-cols-4' : 'grid-cols-3'"
    :style="{ paddingBottom: 'calc(0.375rem + env(safe-area-inset-bottom))' }"
    aria-label="Mobile actions"
  >
    <button type="button" class="bar-action" :aria-expanded="activeTab === 'schedules'" @click="$emit('open-schedules')">
      <span class="bar-icon"><SchedulesIcon class="size-5" aria-hidden="true" /></span>
      <span class="bar-label">Schedules</span>
    </button>

    <button type="button" class="bar-action bar-add" aria-label="Add slides and quick actions" :aria-expanded="activeTab === 'quick-actions'" @click="$emit('open-quick-actions')">
      <span class="bar-icon"><PlusIcon class="size-5" aria-hidden="true" /></span>
      <span class="bar-label">Add</span>
    </button>

    <button v-if="showPillar" type="button" class="bar-action" aria-haspopup="dialog" @click="openPillar">
      <span class="bar-icon"><img src="/images/pillar-mascot.svg" width="24" height="24" alt="" /></span>
      <span class="bar-label">Pillar</span>
    </button>

    <button type="button" class="bar-action" :aria-expanded="activeTab === 'live'" @click="$emit('open-live')">
      <span class="bar-icon">
        <span class="relative grid size-5 place-items-center">
          <GoLiveIcon class="size-5" aria-hidden="true" />
          <span v-if="isLive" class="absolute -right-1 -top-0.5 size-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#171d2b]" aria-hidden="true" />
        </span>
      </span>
      <span class="bar-label">Live<span v-if="isLive" class="sr-only">, on air</span></span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"

// Which tab the content area is showing, so the bar says where you are — the
// tabs themselves dropped their headers, and this is what replaced them.
defineProps<{
  activeTab?: "quick-actions" | "schedules" | "live" | "transcribe" | null
}>()

defineEmits<{
  (e: "open-quick-actions"): void
  (e: "open-schedules"): void
  (e: "open-live"): void
}>()

// Show an on-air indicator while a slide is being projected.
const appStore = useAppStore()
const isLive = computed(() => !!appStore.currentState.liveSlideId)

// Same rule as the panel: the flag decides discovery, and Pillar works on a
// schedule, so one has to be open.
const { isEnabled: pillarEnabled } = useFeatureFlags("pillar")
const showPillar = computed(() => pillarEnabled.value && !!appStore.currentState.activeSchedule?._id)
const openPillar = () => useGlobalEmit(appWideActions.openPillar, "mobile-bar")
</script>

<style scoped>
.bar-action {
  @apply grid min-h-[52px] min-w-0 grid-rows-[28px_16px] content-center justify-items-center gap-1 rounded-xl px-1 py-0.5 text-gray-700 active:bg-gray-100 dark:text-gray-300 dark:active:bg-gray-800;
}

.bar-icon {
  @apply grid h-7 w-12 place-items-center rounded-full;
}

.bar-label {
  @apply block text-center text-xs font-medium leading-4;
}

.bar-action[aria-expanded="true"] {
  @apply text-primary-700 dark:text-primary-300;
}

.bar-action[aria-expanded="true"] .bar-icon {
  @apply bg-primary-100 dark:bg-primary-900;
}

.bar-add .bar-icon,
.bar-add[aria-expanded="true"] .bar-icon {
  @apply bg-primary-700 text-white;
}

.bar-add[aria-expanded="true"] .bar-icon {
  @apply bg-primary-800;
}

.bar-action:focus-visible {
  @apply outline outline-2 outline-offset-1 outline-primary-500;
}
</style>
