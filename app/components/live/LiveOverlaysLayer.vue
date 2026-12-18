<template>
  <!-- Always mounted, with every zone and both alert edges, so an overlay's
       exit plays out even when it is the last one on screen. Empty zones are
       a few bare divs: nothing paints and nothing runs. -->
  <div
    class="live-overlays absolute inset-0 pointer-events-none"
    :class="{
      'has-top-alert': topAlerts.length,
      'has-bottom-alert': bottomAlerts.length,
    }"
  >
    <div
      v-for="zone in OVERLAY_ZONES"
      :key="zone"
      class="live-overlays__zone"
      :class="`live-overlays__zone--${zone}`"
    >
      <TransitionGroup
        name="live-overlay"
        :duration="{ enter: ENTER_MS, leave: LEAVE_MS }"
        @before-leave="rememberZone"
        @after-leave="releaseZone"
        @leave-cancelled="releaseZone"
      >
        <OverlayItem
          v-for="overlay in byZone[zone]"
          :key="overlay.id"
          :overlay="overlay"
        />
      </TransitionGroup>
    </div>

    <div
      v-for="edge in alertEdges"
      :key="edge.name"
      class="live-overlays__alerts"
      :class="`live-overlays__alerts--${edge.name}`"
    >
      <TransitionGroup
        name="live-overlay-alert"
        :duration="{ enter: ALERT_ENTER_MS, leave: ALERT_LEAVE_MS }"
        @before-leave="rememberZone"
        @after-leave="releaseZone"
        @leave-cancelled="releaseZone"
      >
        <div
          v-for="alert in edge.alerts"
          :key="alert.id"
          class="live-overlays__alert"
          :style="{ color: alertTextColor(alert.content.background) }"
        >
          <div
            class="live-overlays__alert-band"
            :style="{ background: alert.content.background || 'var(--ds-purple-500)' }"
          />
          <span class="live-overlays__alert-mask">
            <span
              class="live-overlays__alert-text"
              :style="{ animationDuration: alertDuration(alert) }"
            >
              {{ alert.content.text }}
            </span>
          </span>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LiveOverlay, OverlayOutput, OverlayZone } from "~/types"
import { useAppStore } from "~/store/app"
import {
  OVERLAY_TRANSITION_MS,
  OVERLAY_ZONES,
  trackOverlayExpiry,
  overlaysForOutput,
  unexpiredOverlays,
} from "~/utils/overlays"

/**
 * Every overlay on screen, drawn over the live slide. Each output page says
 * which output it is (`provide("overlayOutput", …)`); the operator's own
 * preview provides nothing and shows them all.
 */
const output = inject<OverlayOutput | "preview">("overlayOutput", "preview")
const appStore = useAppStore()

// The operator's tab takes an auto-hiding overlay down, but an output must not
// keep one up if that tab has gone quiet, so each output also hides it on time.
// One timer, only while something is due to hide.
const now = ref(Date.now())
watch(
  () => appStore.currentState.liveOverlays,
  (overlays, _, onCleanup) => {
    onCleanup(trackOverlayExpiry(overlays ?? [], time => { now.value = time }))
  },
  { immediate: true }
)

const visible = computed<LiveOverlay[]>(() =>
  overlaysForOutput(unexpiredOverlays(appStore.currentState.liveOverlays ?? [], now.value), output)
)

const boxed = computed(() => visible.value.filter((o) => o.type !== "alert"))
const byZone = computed(() => {
  const groups = {} as Record<OverlayZone, LiveOverlay[]>
  for (const overlay of boxed.value) (groups[overlay.zone] ??= []).push(overlay)
  return groups
})

// Kept in step with the keyframes in OverlayItem.vue and below.
const { enter: ENTER_MS, leave: LEAVE_MS } = OVERLAY_TRANSITION_MS
const ALERT_ENTER_MS = 700
const ALERT_LEAVE_MS = 480

// A leaving overlay is taken out of the stack where it stands, so the ones
// still up glide into its place (the move transition) while it plays its exit,
// instead of everything jumping when it is finally removed.
//
// Its zone is held at its size until the exit ends: a bottom or right zone is
// pinned by that edge, so letting it shrink would carry the leaving overlay
// down and to the right. Sizes are exact (not rounded), so its text keeps
// the same line breaks.
const leaving = new WeakMap<HTMLElement, number>()

const holdInPlace = (el: Element) => {
  const node = el as HTMLElement
  const zone = node.parentElement
  if (!zone) return
  const box = node.getBoundingClientRect()
  const frame = zone.getBoundingClientRect()
  if (!leaving.get(zone)) {
    zone.style.minWidth = `${frame.width}px`
    zone.style.minHeight = `${frame.height}px`
  }
  leaving.set(zone, (leaving.get(zone) ?? 0) + 1)
  // The zone may be scaled by the projection's fit, so map screen pixels back
  // to its own.
  const ratio = zone.offsetWidth ? frame.width / zone.offsetWidth : 1
  node.style.position = "absolute"
  node.style.margin = "0"
  node.style.top = `${(box.top - frame.top) / ratio}px`
  node.style.left = `${(box.left - frame.left) / ratio}px`
  node.style.width = `${box.width / ratio}px`
  node.style.height = `${box.height / ratio}px`
}

const releaseZone = (el: Element) => {
  const zone = (el as HTMLElement).parentElement ?? leftZones.get(el)
  leftZones.delete(el)
  if (!zone) return
  const count = (leaving.get(zone) ?? 1) - 1
  leaving.set(zone, count)
  if (count <= 0) {
    zone.style.minWidth = ""
    zone.style.minHeight = ""
  }
}
// The element is detached by the time after-leave runs, so remember its zone.
const leftZones = new WeakMap<Element, HTMLElement>()
const rememberZone = (el: Element) => {
  const zone = (el as HTMLElement).parentElement
  if (zone) leftZones.set(el, zone)
  holdInPlace(el)
}

const topAlerts = computed(() =>
  visible.value.filter((o) => o.type === "alert" && o.zone.startsWith("top"))
)
const bottomAlerts = computed(() =>
  visible.value.filter((o) => o.type === "alert" && !o.zone.startsWith("top"))
)
const alertEdges = computed(() => [
  { name: "top", alerts: topAlerts.value },
  { name: "bottom", alerts: bottomAlerts.value },
])

// Dark words on a light banner, white on a dark one, so any colour from the
// picker stays readable (relative luminance, WCAG weights).
const alertTextColor = (hex?: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "")
  if (!m) return undefined
  const n = parseInt(m[1]!, 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const lum = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return lum > 0.45 ? "var(--ds-ink-900)" : undefined
}

// Same pace as the old alert banner: a quarter second a character at speed 1.
const alertDuration = (alert: LiveOverlay) => {
  const length = alert.content.text?.length || 10
  return `${Math.max(4, (length * 0.25 + 6) / (alert.content.speed || 1))}s`
}
</script>

<style src="../../../design-system/tokens.css"></style>
<style scoped>
.live-overlays {
  container-type: size;
  z-index: 16;
  --overlay-safe: 4.5cqw;
  --overlay-alert-height: 5.5cqw;
  --overlay-top: var(--overlay-safe);
  --overlay-bottom: var(--overlay-safe);
}
.live-overlays.has-top-alert {
  --overlay-top: calc(var(--overlay-safe) + var(--overlay-alert-height));
}
.live-overlays.has-bottom-alert {
  --overlay-bottom: calc(var(--overlay-safe) + var(--overlay-alert-height));
}

/* Each zone stacks its overlays from the screen's edge inwards, oldest
   nearest the edge, so two in one corner never overlap. */
.live-overlays__zone {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 1.2cqw;
}
.live-overlays__zone[class*="--top-"] {
  top: var(--overlay-top);
}
.live-overlays__zone[class*="--bottom-"] {
  bottom: var(--overlay-bottom);
  flex-direction: column-reverse;
}
.live-overlays__zone--middle,
.live-overlays__zone--middle-left,
.live-overlays__zone--middle-right {
  top: 50%;
  translate: 0 -50%;
}
.live-overlays__zone[class*="-left"] {
  left: var(--overlay-safe);
  align-items: flex-start;
}
.live-overlays__zone[class*="-right"] {
  right: var(--overlay-safe);
  align-items: flex-end;
  text-align: right;
}
.live-overlays__zone[class*="-middle"]:not([class*="--middle-"]),
.live-overlays__zone--middle {
  left: 50%;
  translate: -50% 0;
  align-items: center;
  text-align: center;
}
.live-overlays__zone--middle {
  translate: -50% -50%;
}

.live-overlays__alerts {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  /* The band slides in from beyond the screen's edge. */
  overflow: hidden;
}
.live-overlays__alerts--top {
  top: 0;
}
.live-overlays__alerts--bottom {
  bottom: 0;
  flex-direction: column-reverse;
}
.live-overlays__alert {
  position: relative;
  height: var(--overlay-alert-height);
  display: flex;
  align-items: center;
  white-space: nowrap;
  color: var(--ds-snow);
  font-family: var(--ds-font-sans);
  font-weight: 700;
  font-size: 2.6cqw;
}
/* The colour sits on its own layer so it can slide in from the screen's edge
   while the words follow a beat later. */
.live-overlays__alert-band {
  position: absolute;
  inset: 0;
  z-index: -1;
}
.live-overlays__alert-mask {
  display: block;
  width: 100%;
  overflow: hidden;
}
.live-overlays__alert-text {
  display: inline-block;
  padding-left: 100%;
  animation: live-overlay-marquee linear infinite;
}
@keyframes live-overlay-marquee {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-100%);
  }
}

/* Overlays already up glide to their new place when one above them goes.
   Compositor-only: transform. */
.live-overlay-move {
  transition: transform 560ms var(--overlay-ease-out);
}

/* ALERT BANNERS. In: the band unrolls from its edge of the screen, then the
   words fade up inside it. Out: the words go first, then the band tucks back
   behind the edge. Transform and opacity only. */
.live-overlays__alerts {
  --overlay-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --overlay-ease-in: cubic-bezier(0.55, 0, 0.75, 0.2);
  --alert-from: -100%;
}
.live-overlays__alerts--bottom {
  --alert-from: 100%;
}
.live-overlay-alert-enter-active .live-overlays__alert-band {
  animation: live-overlay-alert-band-in 560ms var(--overlay-ease-out) both;
  will-change: transform;
}
.live-overlay-alert-enter-active .live-overlays__alert-mask {
  animation: live-overlay-alert-words-in 420ms var(--overlay-ease-out) 260ms both;
}
.live-overlay-alert-leave-active .live-overlays__alert-mask {
  animation: live-overlay-alert-words-out 180ms ease-in both;
}
.live-overlay-alert-leave-active .live-overlays__alert-band {
  animation: live-overlay-alert-band-out 360ms var(--overlay-ease-in) 120ms both;
  will-change: transform;
}
@keyframes live-overlay-alert-band-in {
  from {
    transform: translateY(var(--alert-from));
  }
  to {
    transform: none;
  }
}
@keyframes live-overlay-alert-band-out {
  from {
    transform: none;
  }
  to {
    transform: translateY(var(--alert-from));
  }
}
@keyframes live-overlay-alert-words-in {
  from {
    opacity: 0;
    transform: translateY(calc(var(--alert-from) * -0.25));
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes live-overlay-alert-words-out {
  to {
    opacity: 0;
  }
}

.live-overlays {
  --overlay-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
}

@media (prefers-reduced-motion: reduce) {
  .live-overlay-move {
    transition: none;
  }
  .live-overlay-alert-enter-active .live-overlays__alert-band,
  .live-overlay-alert-enter-active .live-overlays__alert-mask {
    animation: live-overlay-fade-in 240ms ease-out both;
  }
  .live-overlay-alert-leave-active .live-overlays__alert-band,
  .live-overlay-alert-leave-active .live-overlays__alert-mask {
    animation: live-overlay-fade-out 200ms ease-in both;
  }
}
@keyframes live-overlay-fade-in {
  from {
    opacity: 0;
  }
}
@keyframes live-overlay-fade-out {
  to {
    opacity: 0;
  }
}
</style>
