<template>
  <footer
    class="mobile-editor-footer grid shrink-0 items-center gap-2.5 px-4 pt-3"
    :class="navigation ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-1'"
  >
    <CowButton
      v-if="navigation"
      variant="secondary"
      class="size-14 !p-0 disabled:!opacity-40"
      :aria-label="`Previous ${navigation}`"
      :disabled="previousDisabled"
      @click="onStep($event, -1)"
    >
      <UIcon name="i-tabler-chevron-left" class="step-icon size-[22px]" aria-hidden="true" />
    </CowButton>
    <div class="relative min-w-0">
      <!-- Sent out once from behind the button as the slide reaches the screen. -->
      <span v-if="arrivals" :key="arrivals" class="live-ring" aria-hidden="true" />
      <CowButton
        block
        :variant="onScreen ? 'secondary' : 'primary'"
        class="min-h-14 !px-3 !text-[17px]"
        data-tour="editor-go-live"
        :disabled="liveDisabled"
        :loading="takingLive"
        @click="onTakeLive"
      >
        <span :key="liveLabel" class="live-label flex min-w-0 items-center justify-center gap-2.5">
          <span v-if="onScreen" class="relative flex size-2.5 shrink-0" aria-hidden="true">
            <span v-if="arrivals" :key="arrivals" class="live-ping absolute inset-0 rounded-full bg-red-500" />
            <span class="relative size-2.5 rounded-full bg-red-500" />
          </span>
          <UIcon v-else-if="!takingLive" name="i-tabler-device-desktop" class="size-5 shrink-0" aria-hidden="true" />
          {{ liveLabel }}
        </span>
      </CowButton>
    </div>
    <CowButton
      v-if="navigation"
      variant="secondary"
      class="size-14 !p-0 disabled:!opacity-40"
      :aria-label="`Next ${navigation}`"
      :disabled="nextDisabled"
      @click="onStep($event, 1)"
    >
      <UIcon name="i-tabler-chevron-right" class="step-icon size-[22px]" aria-hidden="true" />
    </CowButton>
  </footer>
</template>

<script setup lang="ts">
import { EASE_OUT, haptic, motionReduced } from "~/utils/motion"

const props = defineProps<{
  navigation?: "page" | "verse"
  previousDisabled: boolean
  nextDisabled: boolean
  liveLabel: string
  liveDisabled: boolean
  onScreen: boolean
  takingLive?: boolean
}>()

const emit = defineEmits<{
  previous: []
  next: []
  "take-live": []
}>()

const onStep = (event: MouseEvent, direction: 1 | -1) => {
  haptic()
  const icon = (event.currentTarget as HTMLElement | null)?.querySelector(".step-icon")
  if (icon && !motionReduced()) {
    icon.animate(
      [
        { transform: "none" },
        { transform: `translateX(${direction * 6}px)`, offset: 0.35 },
        { transform: "none" },
      ],
      { duration: 260, easing: EASE_OUT }
    )
  }
  if (direction === 1) emit("next")
  else emit("previous")
}

// Only a slide this button sent up is celebrated, not one a teammate took live
// or one that was already on screen when the editor opened.
const arrivals = ref(0)
let awaitingScreen = false
const onTakeLive = () => {
  awaitingScreen = !props.onScreen
  haptic()
  emit("take-live")
}
watch(
  () => props.onScreen,
  (onScreen) => {
    if (onScreen && awaitingScreen) {
      arrivals.value++
      haptic([12, 50, 20])
    }
    awaitingScreen = false
  }
)
</script>

<style scoped>
.mobile-editor-footer {
  padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
}
.live-label {
  animation: live-label-in 0.24s cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
}
.live-ring {
  position: absolute;
  inset: 0;
  border-radius: 9999px;
  border: 2px solid #ef4444;
  opacity: 0;
  pointer-events: none;
  animation: live-ring-out 0.7s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.live-ping {
  opacity: 0;
  animation: live-ping 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) 2;
}
@keyframes live-label-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
@keyframes live-ring-out {
  from {
    opacity: 0.9;
    transform: none;
  }
  to {
    opacity: 0;
    transform: scale(1.06, 1.45);
  }
}
@keyframes live-ping {
  from {
    opacity: 0.8;
    transform: none;
  }
  to {
    opacity: 0;
    transform: scale(3);
  }
}
@media (prefers-reduced-motion: reduce) {
  .live-label,
  .live-ring,
  .live-ping {
    animation: none;
  }
}
</style>
