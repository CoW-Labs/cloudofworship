<template>
  <!-- Shown on the live window while nothing is on air: a slide is clicked and
       the screen goes live. Sizes are cqw of the stage, so it scales from a
       laptop to a projector. -->
  <div class="live-idle" aria-hidden="true">
    <div class="live-idle__stage">
      <p class="live-idle__eyebrow">Live Output</p>

      <div class="live-idle__demo">
        <!-- The slide that gets clicked. -->
        <div class="live-idle__card" :class="{ 'is-picked': step >= 1 }">
          <span class="live-idle__line is-ref" />
          <span class="live-idle__line is-title" />
          <span class="live-idle__line" style="width: 80%" />
          <span class="live-idle__line" style="width: 55%" />
          <IntroPointer
            class="live-idle__pointer"
            :state="
              step === 2 || step === 4 ? 'press' : step === 1 || step === 3 ? 'over' : 'hidden'
            "
          />
        </div>

        <!-- The screen it lands on. -->
        <div class="live-idle__screen" :class="{ 'is-live': step >= 3 }">
          <span class="live-idle__line is-ref" />
          <span class="live-idle__line is-title" />
          <span class="live-idle__line" style="width: 80%" />
          <span class="live-idle__line" style="width: 55%" />
          <span class="live-idle__pill"><span class="live-idle__dot" />LIVE</span>
        </div>
      </div>

      <p class="live-idle__headline">
        Double click a slide to go <span class="live-idle__thin">live.</span>
      </p>
      <p class="live-idle__sub">Pick one from your schedule. It shows here.</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import IntroPointer from "~/components/intros/IntroPointer.vue"

// Beats: waiting, pointer reaches the slide, click, release, click, live.
const { step } = useIntroLoop([1400, 900, 180, 140, 180, 3000], 5)
</script>

<style>
@import "../../../design-system/tokens.css";
</style>

<style scoped>
.live-idle {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  user-select: none;
  container-type: size;
}
.live-idle__stage {
  width: min(62cqw, 130cqh);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  container-type: inline-size;
  color: var(--ds-snow);
}
.live-idle__eyebrow {
  font-family: var(--ds-font-sans);
  font-size: 2.2cqw;
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ds-purple-300);
}
.live-idle__demo {
  display: flex;
  align-items: center;
  gap: 5cqw;
  width: 100%;
  margin: 4cqw 0 5cqw;
}
.live-idle__card,
.live-idle__screen {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1.6cqw;
  padding: 0 3cqw;
  aspect-ratio: 16 / 9;
  border-radius: 1.6cqw;
}
.live-idle__card {
  flex: 0 0 34%;
  background: var(--ds-night-card);
  box-shadow: 0 0 0 0.5cqw transparent;
  transition: box-shadow 0.3s ease;
}
.live-idle__card.is-picked {
  box-shadow: 0 0 0 0.5cqw var(--ds-purple-400);
}
.live-idle__screen {
  flex: 1;
  background: var(--ds-night);
  box-shadow: inset 0 0 0 1px var(--ds-night-card);
  transition: box-shadow 0.5s ease;
}
.live-idle__screen.is-live {
  box-shadow: 0 0 0 0.5cqw #f04438;
}
.live-idle__line {
  display: block;
  height: 1.2cqw;
  border-radius: 999px;
  background: var(--ds-slate-500);
  transition:
    background-color 0.5s ease,
    height 0.5s ease;
}
/* The screen stays blank until the double click lands. */
.live-idle__screen .live-idle__line {
  background: var(--ds-snow);
  height: 1.6cqw;
  opacity: 0;
  transition: opacity 0.5s ease;
}
.live-idle__screen.is-live .live-idle__line {
  opacity: 1;
}
.live-idle__line.is-ref {
  width: 28%;
  height: 0.9cqw;
  background: var(--ds-purple-400);
}
.live-idle__line.is-title {
  width: 62%;
  height: 1.9cqw;
  margin-bottom: 0.4cqw;
  background: var(--ds-slate-400);
}
.live-idle__screen .live-idle__line.is-ref {
  background: var(--ds-purple-400);
}
.live-idle__screen .live-idle__line.is-title {
  height: 2.4cqw;
}
.live-idle__pill {
  position: absolute;
  top: 1.6cqw;
  right: 1.6cqw;
  display: inline-flex;
  align-items: center;
  gap: 0.8cqw;
  padding: 0.5cqw 1.4cqw;
  border-radius: 999px;
  font-family: var(--ds-font-sans);
  font-size: 1.6cqw;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #f04438;
  background: rgb(255 255 255 / 0.12);
  /* Faded until the double click lands. */
  opacity: 0.3;
  transition: opacity 0.5s ease;
}
.is-live .live-idle__pill {
  opacity: 1;
}
.live-idle__dot {
  width: 1cqw;
  height: 1cqw;
  border-radius: 999px;
  background: currentColor;
}
.live-idle__pointer {
  left: 52%;
  top: 50%;
  width: 5cqw !important;
  height: 5cqw !important;
  /* Quick press and release, so two clicks read as a double click. */
  transition-duration: 0.3s, 0.12s !important;
}
.live-idle__headline {
  font-family: var(--ds-font-display);
  font-size: 8cqw;
  font-weight: 800;
  line-height: 0.95;
  letter-spacing: -0.02em;
}
.live-idle__thin {
  font-weight: 200;
}
.live-idle__sub {
  margin-top: 2cqw;
  font-family: var(--ds-font-sans);
  font-size: 2.6cqw;
  color: var(--ds-slate-400);
}
</style>
