<template>
  <!-- The overlays on screen right now, under the live preview. Each
       chip's × takes its overlay down; + opens the overlay panel. -->
  <div
    v-if="liveOverlays.length"
    class="on-screen-tray flex shrink-0 items-center gap-1.5 overflow-x-auto rounded-xl bg-white px-2 py-1.5 dark:bg-[#171d2b]"
    aria-label="Overlays on screen"
  >
    <span class="shrink-0 pl-1 pr-1 text-[11px] font-medium text-gray-500 dark:text-[#7d8695]">
      On screen
    </span>

    <div
      v-for="overlay in liveOverlays"
      :key="overlay.id"
      class="tray-chip flex shrink-0 items-center gap-1.5 rounded-full bg-[#f1f3f6] py-1 pl-2.5 pr-1 text-xs font-medium dark:bg-[#222938]"
      :title="overlayTitle(overlay)"
    >
      <UIcon :name="typeIcon(overlay.type)" class="h-3.5 w-3.5 text-gray-500 dark:text-[#a7afbd]" />
      <span class="max-w-[9rem] truncate">{{ overlayTitle(overlay) }}</span>
      <UIcon
        v-if="!overlay.outputs.includes('projector')"
        name="i-ph-eye-slash"
        class="h-3 w-3 text-gray-400 dark:text-[#7d8695]"
        title="Not on the projector"
        aria-label="Not on the projector"
      />
      <button
        type="button"
        class="flex h-5 w-5 items-center justify-center rounded-full text-gray-500 hover:bg-gray-200 dark:text-[#a7afbd] dark:hover:bg-[#2a3244]"
        :aria-label="`Hide ${overlayTitle(overlay)}`"
        @click="hide(overlay.id, 'manual')"
      >
        <UIcon name="i-ph-x" class="h-3 w-3" />
      </button>
    </div>

    <UButton
      v-if="liveOverlays.length > 1"
      variant="ghost"
          color="gray"
      size="xs"
      class="ml-auto shrink-0 whitespace-nowrap !px-2 text-xs"
      @click="clearAll()"
    >
      Clear all
    </UButton>
    <UButton
      variant="ghost"
          color="gray"
      size="xs"
      class="shrink-0 !px-2"
      :class="{ 'ml-auto': liveOverlays.length <= 1 }"
      aria-label="Open overlays"
      @click="openPanel"
    >
      <UIcon name="i-ph-plus" class="h-3.5 w-3.5" />
    </UButton>
  </div>
</template>

<script setup lang="ts">
import type { OverlayType } from "~/types"
import { OVERLAY_TYPES, overlayTitle } from "~/utils/overlays"

const { liveOverlays, hide, clearAll } = useLiveOverlays()

const typeIcon = (type: OverlayType) => OVERLAY_TYPES.find((t) => t.type === type)?.icon ?? "i-ph-square"

const openPanel = () => useGlobalEmit(appWideActions.newOverlay, { source: "tray" })
</script>


