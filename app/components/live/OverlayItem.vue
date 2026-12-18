<template>
  <div
    class="overlay-item"
    :class="[
      `overlay-item--${overlay.style}`,
      `overlay-item--${overlay.type}`,
      `overlay-item--from-${side}`,
    ]"
    :style="itemStyle"
  >
    <!-- The look sits on layers of its own, behind the words, so each part
         can move on its own beat: the accent edge, then the surface, then the
         lines. Text is never scaled, so it stays sharp throughout. -->
    <span v-if="overlay.style !== 'plain'" class="overlay-item__surface" aria-hidden="true" />
    <span v-if="overlay.style === 'bar'" class="overlay-item__accent" aria-hidden="true" />

    <!-- Text: the first line is the headline, later lines sit smaller under
         it, each rising in on its own beat. -->
    <template v-if="overlay.type === 'text'">
      <span class="overlay-item__mask" style="--line: 0">
        <span
          class="overlay-item__line"
          :class="textLines.sentence ? 'overlay-item__text' : 'overlay-item__title'"
        >{{ textLines.headline }}</span>
      </span>
      <span
        v-for="(line, index) in textLines.rest"
        :key="index"
        class="overlay-item__mask"
        :style="{ '--line': index + 1 }"
      >
        <span class="overlay-item__line overlay-item__subtitle">{{ line }}</span>
      </span>
    </template>

    <template v-else-if="overlay.type === 'clock' || overlay.type === 'countdown'">
      <span v-if="overlay.content.label" class="overlay-item__mask" style="--line: 0">
        <span class="overlay-item__line overlay-item__label">{{ overlay.content.label }}</span>
      </span>
      <span class="overlay-item__mask" :style="{ '--line': overlay.content.label ? 1 : 0 }">
        <span class="overlay-item__line overlay-item__time">
          <OverlayCountdownValue v-if="overlay.type === 'countdown'" :overlay="overlay" />
          <OverlayClockValue v-else />
        </span>
      </span>
    </template>

    <!-- A logo with its background removed: keyed live by a shader. -->
    <KeyedMedia
      v-else-if="overlay.type === 'logo' && overlay.content.removeBg && overlay.content.imageUrl"
      :key="`${overlay.content.imageUrl}-${still}`"
      :src="overlay.content.imageUrl"
      :is-video="isVideo"
      :mode="overlay.content.removeBg"
      :still="still"
      class="overlay-item__logo"
    />
    <!-- A video logo loops muted. `still` (the panel's style tiles) shows
         its first frame instead, so four tiles never decode four videos. -->
    <video
      v-else-if="overlay.type === 'logo' && isVideo"
      :src="still ? `${overlay.content.imageUrl}#t=0.1` : overlay.content.imageUrl"
      class="overlay-item__logo"
      :autoplay="!still"
      :loop="!still"
      muted
      playsinline
      disablepictureinpicture
      preload="auto"
      aria-hidden="true"
    />
    <img
      v-else-if="overlay.type === 'logo'"
      :src="overlay.content.imageUrl"
      alt=""
      class="overlay-item__logo"
      draggable="false"
    />

    <span v-else class="overlay-item__mask" style="--line: 0">
      <span class="overlay-item__line overlay-item__text">{{ overlay.content.text }}</span>
    </span>
  </div>
</template>

<script setup lang="ts">
import type { LiveOverlay } from "~/types"

import { overlayLogoIsVideo, overlayTextLines } from "~/utils/overlays"

const props = defineProps<{
  overlay: LiveOverlay
  /** Draw a video logo as its first frame (previews), not playing. */
  still?: boolean
}>()

const isVideo = computed(() => overlayLogoIsVideo(props.overlay.content))
const textLines = computed(() => overlayTextLines(props.overlay.content.text))

// Which way the overlay grows from: the edge of the screen it sits against,
// or its own centre in the middle column.
const side = computed(() => {
  const zone = props.overlay.zone
  if (zone.endsWith("left")) return "left"
  if (zone.endsWith("right")) return "right"
  return "center"
})

const itemStyle = computed(() => ({
  "--overlay-scale": String((props.overlay.scale || 100) / 100),
  ...(props.overlay.font ? { fontFamily: `"${props.overlay.font}", var(--ds-font-sans)` } : {}),
}))
</script>

<style src="../../../design-system/tokens.css"></style>
<style scoped>
/* Sizes are fractions of the output's width (cqw), so the operator's
   thumbnail, the projector and NDI all show the same proportions. */
.overlay-item {
  --overlay-unit: calc(1cqw * var(--overlay-scale, 1));
  --overlay-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --overlay-ease-in: cubic-bezier(0.55, 0, 0.75, 0.2);
  --overlay-origin: left center;
  position: relative;
  isolation: isolate;
  max-width: 44cqw;
  color: var(--ds-snow);
  font-family: var(--ds-font-sans);
  line-height: 1.15;
  pointer-events: none;
  user-select: none;
}
.overlay-item--from-right {
  --overlay-origin: right center;
}
.overlay-item--from-center {
  --overlay-origin: center;
}

.overlay-item__surface,
.overlay-item__accent {
  position: absolute;
  z-index: -1;
}
.overlay-item__surface {
  inset: 0;
}

/* Each line sits in a mask it rises into. The small padding keeps
   descenders and shadows inside the mask while it clips. */
.overlay-item__mask {
  display: block;
  padding-block: 0.14em;
  margin-block: -0.14em;
}
.overlay-item__line {
  display: block;
}

.overlay-item__title {
  font-family: inherit;
  font-size: calc(var(--overlay-unit) * 2.6);
  font-weight: 700;
  letter-spacing: -0.01em;
}
.overlay-item__subtitle {
  margin-top: calc(var(--overlay-unit) * 0.35);
  font-size: calc(var(--overlay-unit) * 1.45);
  opacity: 0.85;
}
.overlay-item__label {
  margin-bottom: calc(var(--overlay-unit) * 0.25);
  font-size: calc(var(--overlay-unit) * 1.2);
  opacity: 0.85;
}
.overlay-item__time {
  font-family: inherit;
  font-size: calc(var(--overlay-unit) * 3);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.overlay-item__text {
  font-size: calc(var(--overlay-unit) * 1.9);
  font-weight: 600;
}
.overlay-item__logo {
  display: block;
  pointer-events: none;
  max-width: calc(var(--overlay-unit) * 14);
  max-height: calc(var(--overlay-unit) * 8);
  object-fit: contain;
}

/* Bar: a dark band with a brand edge. The classic lower third. */
.overlay-item--bar {
  padding: calc(var(--overlay-unit) * 0.9) calc(var(--overlay-unit) * 1.6)
    calc(var(--overlay-unit) * 0.9) calc(var(--overlay-unit) * 2.05);
}
.overlay-item--bar .overlay-item__surface {
  background: rgb(12 15 25 / 0.88);
}
.overlay-item--bar .overlay-item__accent {
  top: 0;
  bottom: 0;
  left: 0;
  width: calc(var(--overlay-unit) * 0.45);
  background: var(--ds-purple-500);
}
.overlay-item--bar.overlay-item--from-right {
  padding: calc(var(--overlay-unit) * 0.9) calc(var(--overlay-unit) * 2.05)
    calc(var(--overlay-unit) * 0.9) calc(var(--overlay-unit) * 1.6);
}
.overlay-item--bar.overlay-item--from-right .overlay-item__accent {
  left: auto;
  right: 0;
}

/* Card: a light card, for text that should read like a note. */
.overlay-item--card {
  padding: calc(var(--overlay-unit) * 1.1) calc(var(--overlay-unit) * 1.6);
  color: var(--ds-ink-900);
}
.overlay-item--card .overlay-item__surface {
  background: var(--ds-snow);
  border-radius: calc(var(--overlay-unit) * 1.2);
  box-shadow: var(--ds-shadow-lift);
}

/* Pill: a rounded dark chip, for a clock or a countdown. */
.overlay-item--pill {
  padding: calc(var(--overlay-unit) * 0.7) calc(var(--overlay-unit) * 1.8);
  text-align: center;
}
.overlay-item--pill .overlay-item__surface {
  background: rgb(12 15 25 / 0.8);
  border-radius: var(--ds-radius-pill);
}

/* Plain: just the words, with a shadow so they hold up over any picture. */
.overlay-item--plain {
  text-shadow:
    0 0.08em 0.25em rgb(0 0 0 / 0.65),
    0 0 0.6em rgb(0 0 0 / 0.35);
}
.overlay-item--plain.overlay-item--logo {
  text-shadow: none;
  filter: drop-shadow(0 0.4cqw 0.8cqw rgb(0 0 0 / 0.35));
}

/* ─── MOTION ───────────────────────────────────────────────────────────
   Transform and opacity only, so it runs on the compositor and never
   repaints the slide under it. Every keyframe ends at `transform: none`,
   so once it settles the text is drawn at full sharpness. The live layer
   adds the enter/leave classes and sets the durations to match
   (LiveOverlaysLayer.vue: 950ms in, 620ms out).

   In: accent edge draws down → surface unrolls from the screen's edge →
   each line rises out of its mask, a beat apart.
   Out: lines sink away together → surface rolls back → edge retracts. */

.overlay-item.live-overlay-enter-active .overlay-item__mask,
.overlay-item.live-overlay-leave-active .overlay-item__mask {
  overflow: hidden;
}
.overlay-item.live-overlay-enter-active > *,
.overlay-item.live-overlay-leave-active > *,
.overlay-item.live-overlay-enter-active .overlay-item__line,
.overlay-item.live-overlay-leave-active .overlay-item__line {
  will-change: transform, opacity;
}

/* Lines: shared by every style. */
.overlay-item.live-overlay-enter-active .overlay-item__line {
  animation: overlay-line-in 620ms var(--overlay-ease-out) both;
  animation-delay: calc(300ms + var(--line, 0) * 90ms);
}
.overlay-item.live-overlay-leave-active .overlay-item__line {
  animation: overlay-line-out 240ms var(--overlay-ease-in) both;
}

/* Bar */
.overlay-item--bar.live-overlay-enter-active .overlay-item__accent {
  animation: overlay-accent-in 320ms var(--overlay-ease-out) both;
}
.overlay-item--bar.live-overlay-enter-active .overlay-item__surface {
  transform-origin: var(--overlay-origin);
  animation: overlay-wipe-in 560ms var(--overlay-ease-out) 110ms both;
}
.overlay-item--bar.live-overlay-leave-active .overlay-item__surface {
  transform-origin: var(--overlay-origin);
  animation: overlay-wipe-out 340ms var(--overlay-ease-in) 140ms both;
}
.overlay-item--bar.live-overlay-leave-active .overlay-item__accent {
  animation: overlay-accent-out 200ms var(--overlay-ease-in) 400ms both;
}

/* Card and pill: rounded corners would stretch under a wipe, so the surface
   settles in from a touch smaller and lower instead. */
.overlay-item--card.live-overlay-enter-active .overlay-item__surface,
.overlay-item--pill.live-overlay-enter-active .overlay-item__surface {
  transform-origin: var(--overlay-origin);
  animation: overlay-settle-in 640ms var(--overlay-ease-out) both;
}
.overlay-item--card.live-overlay-enter-active .overlay-item__line,
.overlay-item--pill.live-overlay-enter-active .overlay-item__line {
  animation-delay: calc(160ms + var(--line, 0) * 90ms);
}
.overlay-item--card.live-overlay-leave-active .overlay-item__surface,
.overlay-item--pill.live-overlay-leave-active .overlay-item__surface {
  transform-origin: var(--overlay-origin);
  animation: overlay-settle-out 360ms var(--overlay-ease-in) 140ms both;
}

/* Plain: only the lines move. */
.overlay-item--plain.live-overlay-enter-active .overlay-item__line {
  animation-delay: calc(var(--line, 0) * 110ms);
  animation-duration: 760ms;
}
.overlay-item--plain.live-overlay-leave-active .overlay-item__line {
  animation-duration: 320ms;
}

/* Logo: settles in like a card, without the mask. */
.overlay-item--logo.live-overlay-enter-active .overlay-item__logo {
  animation: overlay-settle-in 700ms var(--overlay-ease-out) 180ms both;
}
.overlay-item--logo.live-overlay-leave-active .overlay-item__logo {
  animation: overlay-settle-out 320ms var(--overlay-ease-in) both;
}

@keyframes overlay-line-in {
  from {
    opacity: 0;
    transform: translateY(105%);
  }
  40% {
    opacity: 1;
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes overlay-line-out {
  from {
    opacity: 1;
    transform: none;
  }
  to {
    opacity: 0;
    transform: translateY(-40%);
  }
}
@keyframes overlay-accent-in {
  from {
    transform: scaleY(0);
  }
  to {
    transform: none;
  }
}
@keyframes overlay-accent-out {
  from {
    transform: none;
  }
  to {
    transform: scaleY(0);
  }
}
@keyframes overlay-wipe-in {
  from {
    transform: scaleX(0);
  }
  to {
    transform: none;
  }
}
@keyframes overlay-wipe-out {
  from {
    transform: none;
  }
  to {
    transform: scaleX(0);
  }
}
@keyframes overlay-settle-in {
  from {
    opacity: 0;
    transform: translateY(calc(var(--overlay-unit) * 0.8)) scale(0.94);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes overlay-settle-out {
  from {
    opacity: 1;
    transform: none;
  }
  to {
    opacity: 0;
    transform: translateY(calc(var(--overlay-unit) * 0.4)) scale(0.97);
  }
}

/* Reduced motion: a plain crossfade, no movement. */
@media (prefers-reduced-motion: reduce) {
  .overlay-item.live-overlay-enter-active > *,
  .overlay-item.live-overlay-enter-active .overlay-item__line {
    animation: overlay-fade-in 260ms ease-out both !important;
  }
  .overlay-item.live-overlay-leave-active > *,
  .overlay-item.live-overlay-leave-active .overlay-item__line {
    animation: overlay-fade-out 220ms ease-in both !important;
  }
}
@keyframes overlay-fade-in {
  from {
    opacity: 0;
  }
}
@keyframes overlay-fade-out {
  to {
    opacity: 0;
  }
}
</style>
