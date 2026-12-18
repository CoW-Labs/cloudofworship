<template>
  <!-- A live camera slide of someone speaking; a name, a clock and a logo
       land on top of it one by one, and the picture underneath never changes. -->
  <div
    class="relative w-full overflow-hidden"
    style="aspect-ratio: 16 / 9; container-type: inline-size"
    aria-hidden="true"
  >
    <IntroCameraFeed />

    <!-- The real overlays, drawn and animated by the same component and
         transition the live screen uses, so the intro shows the true motion.
         The loop's reset takes them all down with the real exit. -->
    <div
      v-for="item in ITEMS"
      :key="item.overlay.id"
      class="absolute"
      :style="item.place"
    >
      <Transition name="live-overlay" :duration="OVERLAY_TRANSITION_MS">
        <OverlayItem v-if="step >= item.from" :overlay="item.overlay" />
      </Transition>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LiveOverlay } from "~/types"
import OverlayItem from "~/components/live/OverlayItem.vue"
import { OVERLAY_TRANSITION_MS } from "~/utils/overlays"

const overlay = (
  o: Pick<LiveOverlay, "id" | "type" | "zone" | "style" | "content"> & {
    scale?: number
  }
): LiveOverlay => ({
  name: "",
  scale: 100,
  outputs: ["projector"],
  autoHideSec: 0,
  shownAt: 0,
  ...o,
})

// Same order as before: the name, then the clock, then the logo.
const ITEMS = [
  {
    from: 1,
    place: { left: "4cqw", bottom: "5cqw" },
    overlay: overlay({
      id: "intro-name",
      type: "text",
      zone: "bottom-left",
      style: "card",
      content: { text: "Tabitha Emmanuel\nLead pastor" },
    }),
  },
  {
    from: 2,
    place: { right: "4cqw", bottom: "5cqw" },
    overlay: overlay({
      id: "intro-clock",
      type: "clock",
      zone: "bottom-right",
      style: "card",
      content: {},
    }),
  },
  {
    from: 3,
    place: { right: "3cqw", top: "3cqw" },
    overlay: overlay({
      id: "intro-logo",
      type: "logo",
      zone: "top-right",
      style: "plain",
      scale: 70,
      content: { imageUrl: "/intros/cow-mark-white.svg" },
    }),
  },
]

// Beats: bare slide, + name, + clock, + logo (rest: everything on).
const { step } = useIntroLoop([1400, 1600, 1600, 2800], 3)
</script>
