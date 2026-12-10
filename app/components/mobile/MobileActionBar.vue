<template>
  <!-- A floating bar in the Google Chat style: a compact icon-only pill for
       where you are, and a separate round-cornered button for the one thing you
       do most (add). Both sit over the page, lifted off the screen edges by a
       margin and a soft shadow; the page runs underneath (see
       `--mobile-bar-space` on the mobile route). The wrapper lets taps through
       the gap between them. Labels stay in the markup for screen readers. -->
  <div class="mobile-bar pointer-events-none absolute inset-x-4 z-40 flex items-center justify-center gap-2">
    <nav
      class="pointer-events-auto flex h-[var(--mobile-bar-height)] items-center gap-2 rounded-full border border-gray-200 bg-white px-1.5 shadow-lg shadow-gray-900/10 dark:border-gray-800 dark:bg-[#171d2b] dark:shadow-black/40"
      aria-label="Mobile actions"
    >
      <button type="button" class="bar-action" :aria-expanded="activeTab === 'schedules'" @click="$emit('open-schedules')">
        <SchedulesIcon class="size-6" aria-hidden="true" />
        <span class="sr-only">Schedules</span>
      </button>

      <button v-if="showPillar" type="button" class="bar-action" aria-haspopup="dialog" @click="openPillar">
        <PillarAvatar class="size-8" />
        <span class="sr-only">Pillar</span>
      </button>

      <button type="button" class="bar-action" :aria-expanded="activeTab === 'live'" @click="$emit('open-live')">
        <span class="relative grid size-6 place-items-center">
          <GoLiveIcon class="size-6" aria-hidden="true" />
          <span v-if="isLive" class="absolute -right-1 -top-0.5 size-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#171d2b]" aria-hidden="true" />
        </span>
        <span class="sr-only">Live<template v-if="isLive">, on air</template></span>
      </button>
    </nav>

    <button
      type="button"
      class="bar-add pointer-events-auto grid size-[var(--mobile-bar-height)] shrink-0 place-items-center rounded-full bg-primary-700 text-white shadow-lg shadow-gray-900/20 active:bg-primary-800 aria-expanded:bg-primary-800 dark:shadow-black/40"
      :aria-label="activeTab === 'quick-actions' ? 'Close quick actions' : 'Add slides and quick actions'"
      :aria-expanded="activeTab === 'quick-actions'"
      @click="$emit('open-quick-actions')"
    >
      <!-- A plus that turns into a cross while Quick Actions is open, so it is
           plain that the same button closes it. -->
      <PlusIcon
        class="size-7 transition-transform duration-200 ease-out motion-reduce:transition-none"
        :class="{ 'rotate-45': activeTab === 'quick-actions' }"
        aria-hidden="true"
      />
    </button>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import PillarAvatar from "~/components/pillar/PillarAvatar.vue"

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
.mobile-bar {
  bottom: var(--mobile-bar-bottom);
}

/* Icon-only, 48px-tall targets, 8px apart. The tab you are on is the one with a filled,
   rounded highlight behind its icon. */
.bar-action {
  @apply grid h-12 w-14 place-items-center rounded-full text-gray-700 active:bg-gray-100 dark:text-gray-300 dark:active:bg-gray-800;
}

.bar-action[aria-expanded="true"] {
  @apply bg-primary-100 text-primary-700 dark:bg-primary-900 dark:text-primary-300;
}

.bar-action:focus-visible,
.bar-add:focus-visible {
  @apply outline outline-2 outline-offset-2 outline-primary-500;
}
</style>
