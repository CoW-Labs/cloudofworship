<template>
  <nav
    class="mobile-action-bar shrink-0 flex items-center justify-between px-3 pt-2 bg-white dark:bg-[#171d2b] border-t border-white/80 dark:border-[#202838]"
    :class="showPillar ? 'gap-1' : 'gap-2'"
    :style="{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }"
    aria-label="Mobile actions"
  >
    <!-- SCHEDULES — the service you are working on. Secondary because it is a
         once-per-session switch, not something touched mid-service. -->
    <button
      type="button"
      class="bar-btn flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] px-2 rounded-xl transition-colors"
      :class="
        activeTab === 'schedules'
          ? 'text-primary-600 dark:text-primary-300 bg-primary-500/10'
          : 'text-gray-600 dark:text-[#9aa3b2] hover:bg-gray-100 dark:hover:bg-[#222938]'
      "
      @click="$emit('open-schedules')"
    >
      <SchedulesIcon class="w-5 h-5" />
      <span class="text-[11px] font-medium leading-none">Schedules</span>
    </button>

    <!-- QUICK ACTIONS — the whole point of the phone: adding slides, so it
         stays the one filled control in the bar. Sized to its own content
         rather than stretched across the gap: at full width it read as a form
         submit rather than one of three destinations, and the 48px height is
         what actually makes it a thumb-sized target. -->
    <CowButton
      variant="primary"
      size="lg"
      class="shrink-0 !rounded-xl !min-h-[48px] font-semibold"
      :class="showPillar ? '!px-4' : '!px-5'"
      @click="$emit('open-quick-actions')"
    >
      <template #leading><PlusIcon class="w-5 h-5" /></template>
      <!-- With Pillar there are four slots, and "Quick Actions" no longer fits
           next to them on a phone narrower than 390px. -->
      <template v-if="showPillar">
        <span class="max-[389px]:hidden">Quick Actions</span>
        <span class="min-[390px]:hidden">Add</span>
      </template>
      <template v-else>Quick Actions</template>
    </CowButton>

    <!-- PILLAR — the assistant. On desktop it floats in the corner; on a phone
         that corner is this bar, so it takes a slot instead of covering it. -->
    <button
      v-if="showPillar"
      type="button"
      class="bar-btn flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] px-1 rounded-xl transition-colors text-gray-600 dark:text-[#9aa3b2] hover:bg-gray-100 dark:hover:bg-[#222938]"
      aria-haspopup="dialog"
      @click="openPillar"
    >
      <span class="grid size-5 place-items-center overflow-hidden rounded-full bg-white">
        <img src="/images/pillar-mascot.svg" width="18" height="18" alt="" />
      </span>
      <span class="text-[11px] font-medium leading-none">Pillar</span>
    </button>

    <!-- LIVE — the live preview and the slide schedule, i.e. what is on screen
         right now and what is queued behind it. This slot used to open
         Settings, which is already reachable from Quick Actions ("Open App
         Settings") and is not something anyone opens mid-service. -->
    <button
      type="button"
      class="bar-btn flex flex-col items-center justify-center gap-1 min-w-[56px] min-h-[48px] px-2 rounded-xl transition-colors"
      :class="[
        isLive
          ? 'text-red-600 dark:text-red-400 hover:bg-red-500/10'
          : 'text-gray-600 dark:text-[#9aa3b2] hover:bg-gray-100 dark:hover:bg-[#222938]',
        activeTab === 'live' ? 'bg-primary-500/10' : '',
      ]"
      @click="$emit('open-live')"
    >
      <GoLiveIcon class="w-5 h-5" />
      <span class="text-[11px] font-medium leading-none">Live</span>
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

// Tints the Live entry while something is actually on screen, so the bar says
// whether the congregation is looking at a slide without opening the sheet.
const appStore = useAppStore()
const isLive = computed(() => !!appStore.currentState.liveSlideId)

// Same rule as the panel: the flag decides discovery, and Pillar works on a
// schedule, so one has to be open.
const { isEnabled: pillarEnabled } = useFeatureFlags("pillar")
const showPillar = computed(() => pillarEnabled.value && !!appStore.currentState.activeSchedule?._id)
const openPillar = () => useGlobalEmit(appWideActions.openPillar, "mobile-bar")
</script>
