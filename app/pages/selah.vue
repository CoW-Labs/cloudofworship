<script setup lang="ts">
import useOpenSelah, { clearPendingSelah, rememberSelah } from "~/composables/useOpenSelah"

// Full-bleed loader: no app chrome while we trade the sign-in for a Selah link.
definePageMeta({ layout: false })
useHead({ title: "Selah · Cloud of Worship" })

const { open } = useOpenSelah()
const failure = ref<"missing" | "failed" | "signin" | null>(null)
const imageReady = ref(false)

// Sixteen blocks, same as the still.
const SEGMENTS = 16

async function openRecap() {
  failure.value = null
  const result = await open("selah_signin", { sameTab: true })
  if (result?.ok) return
  failure.value = result?.missing ? "missing" : result?.signIn ? "signin" : "failed"
}

onMounted(() => {
  clearPendingSelah()
  void openRecap()
})
</script>

<template>
  <main class="selah-stage" :class="{ 'selah-stage--failed': failure }">
    <div class="selah-art" :class="{ 'selah-art--ready': imageReady }" aria-hidden="true">
      <img
        class="selah-art__img"
        src="/images/selah-loader.webp"
        alt=""
        draggable="false"
        @load="imageReady = true"
      />

      <!-- Drawn in the image's own coordinates, so it stays glued to the screen at any size. -->
      <svg class="selah-art__overlay" viewBox="0 0 1952 1115" preserveAspectRatio="none" focusable="false">
        <defs>
          <clipPath id="selah-screen">
            <path d="M482 173 L1264 297 Q1312 307 1322 358 L1477 906 Q1483 955 1428 958 L680 958 Q624 955 610 912 L471 213 Q466 182 482 173 Z" />
          </clipPath>
          <radialGradient id="selah-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0" stop-color="#a99bff" stop-opacity="0.9" />
            <stop offset="1" stop-color="#a99bff" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="selah-sweep" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#c9c0ff" stop-opacity="0" />
            <stop offset="0.5" stop-color="#c9c0ff" stop-opacity="0.12" />
            <stop offset="1" stop-color="#c9c0ff" stop-opacity="0" />
          </linearGradient>
          <pattern id="selah-lines" width="4" height="4" patternUnits="userSpaceOnUse">
            <rect width="4" height="4" fill="#e3ddff" />
            <rect y="2.6" width="4" height="1.4" fill="#8576e8" />
          </pattern>
        </defs>

        <g clip-path="url(#selah-screen)">
          <ellipse class="selah-glow" cx="972" cy="520" rx="430" ry="210" fill="url(#selah-glow)" />

          <!-- The bar: skewed to sit on the screen like the original frame. -->
          <g transform="matrix(1.0014 0.0843 0.15 1 633 580)">
            <rect x="1.5" y="1.5" width="697" height="57" fill="none" stroke="#a99bff" stroke-opacity="0.22" stroke-width="10" />
            <rect x="1.5" y="1.5" width="697" height="57" fill="none" stroke="#ece8ff" stroke-width="3" />
            <rect x="6.5" y="6.5" width="687" height="47" fill="none" stroke="#ece8ff" stroke-opacity="0.85" stroke-width="1.5" />
            <rect
              v-for="i in SEGMENTS"
              :key="i"
              class="selah-seg"
              :class="{ 'selah-seg--on': i <= 10 }"
              :style="{ '--i': i - 1 }"
              :x="10 + (i - 1) * 42.9"
              y="10"
              width="37"
              height="40"
              fill="url(#selah-lines)"
            />
          </g>

          <rect class="selah-sweep" x="0" y="0" width="1952" height="110" fill="url(#selah-sweep)" />
        </g>
      </svg>
    </div>

    <p class="sr-only" role="status">
      <template v-if="!failure">Opening your year in review…</template>
      <template v-else-if="failure === 'missing'">Your church’s recap isn’t ready yet.</template>
      <template v-else-if="failure === 'signin'">Your session expired. Sign in again to see your recap.</template>
      <template v-else>We couldn’t open your recap. Check your connection and try again.</template>
    </p>

    <section v-if="failure" class="selah-note">
      <p v-if="failure === 'missing'">Your church’s recap isn’t ready yet.</p>
      <p v-else-if="failure === 'signin'">Your session expired. Sign in again to see your recap.</p>
      <p v-else>We couldn’t open your recap. Check your connection and try again.</p>
      <div class="selah-note__actions">
        <UButton v-if="failure === 'failed'" @click="openRecap">Try again</UButton>
        <UButton v-if="failure === 'signin'" to="/logout" @click="rememberSelah">Sign in again</UButton>
        <NuxtLink to="/" class="underline">Go to Cloud of Worship</NuxtLink>
      </div>
    </section>
  </main>
</template>

<style scoped>
.selah-stage {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #2a1d7a;
  cursor: default;
  user-select: none;
  -webkit-user-select: none;
}

/* Cover the viewport on landscape. */
.selah-art {
  position: absolute;
  left: 50%;
  top: 50%;
  width: max(100vw, calc(100dvh * 1952 / 1115));
  aspect-ratio: 1952 / 1115;
  transform: translate(-50%, -50%);
  opacity: 0;
  transition: opacity 0.5s ease;
  pointer-events: none;
}
.selah-art--ready {
  opacity: 1;
}

/* On a phone held upright, show the whole screen instead of cropping it. */
@media (max-aspect-ratio: 1 / 1) {
  .selah-art {
    width: 165vw;
    -webkit-mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent);
    mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent);
  }
}

.selah-art__img,
.selah-art__overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  -webkit-user-drag: none;
}

/* Blocks light up one after another, hold full, then drain. Loops until we leave. */
.selah-seg {
  opacity: 0.1;
  animation: selah-seg 3s linear infinite;
  animation-delay: calc(var(--i) * 0.09s);
}
@keyframes selah-seg {
  0% { opacity: 0.1; }
  4%, 78% { opacity: 1; }
  86%, 100% { opacity: 0.1; }
}

.selah-glow {
  animation: selah-glow 3.2s ease-in-out infinite;
}
@keyframes selah-glow {
  0%, 100% { opacity: 0.1; }
  50% { opacity: 0.35; }
}

.selah-sweep {
  animation: selah-sweep 4.8s linear infinite;
}
@keyframes selah-sweep {
  from { transform: translateY(100px); }
  to { transform: translateY(1000px); }
}

/* Nothing is loading once it has failed: freeze the bar. */
.selah-stage--failed .selah-seg,
.selah-stage--failed .selah-glow,
.selah-stage--failed .selah-sweep {
  animation-play-state: paused;
}
.selah-stage--failed .selah-seg {
  opacity: 0.1;
}

.selah-note {
  position: absolute;
  left: 50%;
  bottom: max(6dvh, 24px);
  transform: translateX(-50%);
  width: min(92vw, 420px);
  padding: 16px 20px;
  border-radius: 14px;
  background: rgba(20, 12, 62, 0.88);
  border: 1px solid rgba(169, 155, 255, 0.4);
  color: #fff;
  text-align: center;
  user-select: text;
  -webkit-user-select: text;
}
.selah-note__actions {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

@media (prefers-reduced-motion: reduce) {
  .selah-seg {
    animation: none;
    opacity: 0.1;
  }
  .selah-seg--on {
    opacity: 1;
  }
  .selah-glow {
    animation: none;
    opacity: 0.2;
  }
  .selah-sweep {
    display: none;
  }
}
</style>
