<template>
  <CowModal
    v-model="isOpen"
    :ui="{
      width: 'sm:max-w-[560px]',
      background: '',
      ring: '',
      shadow: '',
      rounded: 'rounded-3xl',
      padding: 'p-0',
      overlay: { background: 'bg-gray-950/70 backdrop-blur-sm' },
    }"
    prevent-close
    @escape="dismiss"
  >
    <div class="success-modal">
      <div class="success-glow" aria-hidden="true" />

      <!-- Header: title, sparkles, team avatars -->
      <div class="success-header">
        <svg
          class="sparkles sparkles-gold"
          viewBox="46 46 80 76"
          aria-hidden="true"
        >
          <path
            class="star star-big"
            d="M80.1455 50.4623C80.4154 48.8939 82.5668 48.6511 83.1795 50.1199L92.9833 73.6222C93.1994 74.1403 93.6727 74.506 94.2285 74.5844L120.414 78.2777C122.04 78.507 122.294 80.7509 120.759 81.337L96.0559 90.7743C95.5316 90.9746 95.1517 91.4366 95.0565 91.9898L90.7382 117.086C90.4684 118.655 88.3169 118.897 87.7042 117.429L77.9004 93.9263C77.6843 93.4082 77.211 93.0425 76.6552 92.9641L50.4696 89.2708C48.8435 89.0415 48.5902 86.7976 50.1243 86.2116L74.8278 76.7742C75.3522 76.5739 75.732 76.1119 75.8272 75.5587L80.1455 50.4623Z"
          />
          <path
            class="star star-small"
            d="M102.362 49.8652C102.43 49.4705 102.972 49.4093 103.126 49.779L105.594 55.6946C105.648 55.825 105.767 55.917 105.907 55.9368L112.498 56.8664C112.907 56.9241 112.971 57.4889 112.585 57.6364L106.367 60.0118C106.235 60.0622 106.14 60.1785 106.116 60.3177L105.029 66.6345C104.961 67.0293 104.419 67.0904 104.265 66.7207L101.797 60.8051C101.743 60.6747 101.624 60.5827 101.484 60.563L94.893 59.6334C94.4837 59.5756 94.42 59.0108 94.8061 58.8633L101.024 56.488C101.156 56.4375 101.252 56.3213 101.276 56.182L102.362 49.8652Z"
          />
          <circle
            class="star star-dot"
            cx="67.5514"
            cy="109.544"
            r="4.23939"
          />
        </svg>

        <h2 class="success-title">
          {{ planName || "Teams" }} activated
          <svg
            class="sparkles sparkles-lilac"
            viewBox="406 126 32 32"
            aria-hidden="true"
          >
            <path
              class="star star-lilac"
              d="M422.752 128.365C422.978 127.792 423.813 127.869 423.929 128.474L425.792 138.154C425.833 138.367 425.984 138.543 426.188 138.617L435.821 142.08C436.419 142.296 436.338 143.166 435.711 143.267L425.605 144.896C425.39 144.931 425.21 145.076 425.13 145.278L421.516 154.449C421.29 155.022 420.455 154.945 420.339 154.34L418.476 144.66C418.435 144.447 418.284 144.271 418.08 144.197L408.447 140.734C407.849 140.518 407.93 139.648 408.557 139.547L418.663 137.917C418.878 137.883 419.058 137.738 419.138 137.536L422.752 128.365Z"
            />
            <circle
              class="star star-lilac-dot"
              cx="413.322"
              cy="149.756"
              r="1.64103"
            />
          </svg>
        </h2>

        <p class="success-subtitle">
          Thank you for subscribing to the {{ planName || "Teams" }} plan.
          <br />
          Enjoy our premium features
        </p>
      </div>

      <div class="avatars" aria-hidden="true">
        <span
          v-for="avatar in avatars"
          :key="avatar.initials"
          class="avatar-pop"
        >
          <span class="avatar" :class="avatar.tone">{{ avatar.initials }}</span>
        </span>
        <span class="cursor-in">
          <svg class="cursor" viewBox="346 258 24 24">
            <path
              d="M347.775 260.498L355.05 279.898C355.122 280.088 355.251 280.253 355.419 280.368C355.588 280.484 355.787 280.545 355.991 280.543C356.196 280.542 356.394 280.478 356.561 280.36C356.728 280.243 356.855 280.077 356.925 279.885L359.837 271.873C359.888 271.735 359.968 271.61 360.071 271.507C360.175 271.403 360.3 271.323 360.437 271.273L368.45 268.36C368.641 268.29 368.807 268.163 368.925 267.997C369.043 267.83 369.107 267.631 369.108 267.427C369.109 267.223 369.048 267.023 368.933 266.855C368.817 266.686 368.653 266.557 368.462 266.485L349.062 259.21C348.882 259.143 348.687 259.128 348.499 259.169C348.312 259.21 348.14 259.303 348.004 259.439C347.868 259.575 347.774 259.747 347.734 259.935C347.693 260.122 347.707 260.318 347.775 260.498V260.498Z"
            />
          </svg>
        </span>
      </div>

      <!-- What's unlocked -->
      <ul class="features">
        <li v-for="feature in features" :key="feature">
          <IconWrapper name="i-ph-seal-check" size="5" class="shrink-0" />
          <span>{{ feature }}</span>
        </li>
        <li>
          <IconWrapper name="i-ph-seal-check" size="5" class="shrink-0" />
          <a
            href="https://cloudofworship.com/pricing"
            target="_blank"
            rel="noopener"
            class="hover:underline"
            >and many more…</a
          >
        </li>
      </ul>

      <div class="actions">
        <button
          type="button"
          class="ds-pill-btn dark action-btn action-btn-dark"
          @click="handleInvite"
        >
          Add your team members
        </button>
        <button
          type="button"
          class="ds-pill-btn action-btn"
          @click="handleContinue"
        >
          Got it, continue
        </button>
      </div>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
import "~~/design-system/tokens.css"
import "~~/design-system/components.css"
import { PLAN_LIMITS, type PaidTier } from "~/utils/planTier"

const props = defineProps<{
  modelValue: boolean
  planName: string
  tier?: PaidTier
}>()

const emit = defineEmits<{
  "update:modelValue": [value: boolean]
  close: []
}>()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit("update:modelValue", value),
})

// Decorative team, drawn with the presence-cursor colours.
const avatars = [
  { initials: "FF", tone: "tone-violet" },
  { initials: "LO", tone: "tone-blue" },
  { initials: "IA", tone: "tone-gold" },
]

const features = computed(() => {
  const limits = PLAN_LIMITS[props.tier ?? "teams"]
  return [
    ...(props.tier === "teams_plus"
      ? ["Go live on YouTube straight from the desktop app"]
      : ["Unlimited presentations & slides"]),
    "Access over 15,000+ songs in our global library",
    `Room for ${limits.people} people in your workspace`,
    `${limits.storage} of cloud storage for your fellow stewards`,
    "Priority support",
  ]
})

// Escape dismisses it even though `prevent-close` ignores overlay clicks.
const dismiss = () => {
  isOpen.value = false
  emit("close")
}

// Confetti animation
const triggerConfetti = () => {
  if (process.client) {
    // Load canvas-confetti dynamically
    import("canvas-confetti").then((confetti) => {
      const count = 200
      const defaults = {
        origin: { y: 0.7 },
        zIndex: 9999,
      }

      function fire(particleRatio: number, opts: any) {
        confetti.default({
          ...defaults,
          ...opts,
          particleCount: Math.floor(count * particleRatio),
        })
      }

      // Fire multiple confetti bursts
      fire(0.25, {
        spread: 26,
        startVelocity: 55,
      })

      fire(0.2, {
        spread: 60,
      })

      fire(0.35, {
        spread: 100,
        decay: 0.91,
        scalar: 0.8,
      })

      fire(0.1, {
        spread: 120,
        startVelocity: 25,
        decay: 0.92,
        scalar: 1.2,
      })

      fire(0.1, {
        spread: 120,
        startVelocity: 45,
      })
    })
  }
}

const close = (action: "invite" | "continue") => {
  usePosthogCapture("PAYMENT_SUCCESS_ACTION_SELECTED", {
    action,
    plan: props.planName,
  })
  isOpen.value = false
  emit("close")
}

const handleInvite = () => {
  close("invite")
  navigateTo("/")
  setTimeout(() => {
    useGlobalEmit("open-invite-modal")
  }, 300)
}

// Just close: this modal also mounts on /mobile and /stage-upgrade,
// where jumping to the operator window would lose the page they're on.
const handleContinue = () => {
  close("continue")
}

// Watch for modal opening to trigger confetti
watch(
  () => props.modelValue,
  (newVal) => {
    if (newVal) {
      // Delay confetti slightly to let modal animate in
      setTimeout(() => {
        triggerConfetti()
      }, 300)
    }
  }
)
</script>

<style scoped>
/* Light is the default; html.dark swaps the palette below. */
.success-modal {
  --sm-ground: var(--ds-white);
  --sm-card: var(--ds-lavender-wash);
  --sm-ink: var(--ds-ink-900);
  --sm-ink-muted: var(--ds-slate-600);
  --sm-lilac-star: var(--ds-purple-400);
  --sm-glow: linear-gradient(
    to top,
    var(--ds-purple-400),
    var(--ds-lilac-300) 60%,
    var(--ds-white)
  );
  --sm-glow-opacity: 0.55;
  --sm-glow-blend: normal;
  --sm-shadow: 0 24px 48px -12px rgb(15 23 42 / 0.3);
  position: relative;
  overflow: hidden;
  border-radius: 24px;
  background: var(--sm-ground);
  color: var(--sm-ink);
  padding: 83px 24px 28px;
  box-shadow: var(--sm-shadow);
}

html.dark .success-modal {
  --sm-ground: var(--ds-night-raised);
  --sm-card: var(--ds-night-card);
  --sm-ink: var(--ds-white);
  --sm-ink-muted: var(--ds-white);
  --sm-lilac-star: var(--ds-purple-300);
  --sm-glow: linear-gradient(
    to top,
    var(--ds-violet-press),
    var(--ds-purple-500) 60%,
    var(--ds-white)
  );
  --sm-glow-opacity: 0.5;
  --sm-glow-blend: plus-lighter;
  --sm-shadow: 0 24px 48px -12px rgb(0 0 0 / 0.6);
}

@media (min-width: 640px) {
  .success-modal {
    padding-inline: 66px;
  }
}

.success-glow {
  position: absolute;
  left: 50%;
  top: 106px;
  width: 379px;
  height: 66px;
  translate: -50% 0;
  border-radius: 50%;
  background: var(--sm-glow);
  filter: blur(46px);
  opacity: var(--sm-glow-opacity);
  mix-blend-mode: var(--sm-glow-blend);
  pointer-events: none;
}

.success-header {
  position: relative;
  border-radius: 12px;
  background: var(--sm-ground);
  padding: 22px 16px 42px;
  text-align: center;
}

.success-title {
  position: relative;
  display: inline-block;
  margin: 0;
  font-family: var(--ds-font-display);
  font-size: 52px;
  line-height: 0.98;
  font-weight: 700;
  color: var(--sm-ink);
}

.success-subtitle {
  margin: 14px 0 0;
  font-size: 16px;
  line-height: 1.1;
  color: var(--sm-ink-muted);
}

/* ---------- Sparkles: every star path twinkles on its own ---------- */
.sparkles {
  position: absolute;
  overflow: visible;
  pointer-events: none;
}

.sparkles-gold {
  left: -21px;
  top: -37px;
  width: 80px;
  height: 76px;
}

.sparkles-lilac {
  left: 100%;
  top: 22px;
  margin-left: 4px;
  width: 32px;
  height: 32px;
}

.star {
  transform-box: fill-box;
  transform-origin: center;
  animation:
    star-pop 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) var(--pop-delay) both,
    star-twinkle var(--twinkle) ease-in-out
      calc(var(--pop-delay) + 0.6s) infinite;
}

.star-big,
.star-small,
.star-dot {
  fill: var(--ds-star-gold);
}

.star-lilac,
.star-lilac-dot {
  fill: var(--sm-lilac-star);
}

.star-big {
  --pop-delay: 0.15s;
  --twinkle: 2.8s;
}
.star-small {
  --pop-delay: 0.3s;
  --twinkle: 1.7s;
}
.star-dot {
  --pop-delay: 0.4s;
  --twinkle: 2.2s;
}
.star-lilac {
  --pop-delay: 0.5s;
  --twinkle: 2.1s;
}
.star-lilac-dot {
  --pop-delay: 0.6s;
  --twinkle: 1.5s;
}

@keyframes star-pop {
  from {
    opacity: 0;
    transform: scale(0) rotate(-90deg);
  }
  to {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
}

@keyframes star-twinkle {
  0%,
  100% {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
  45% {
    opacity: 0.45;
    transform: scale(0.62) rotate(14deg);
  }
  60% {
    opacity: 1;
    transform: scale(1.08) rotate(0deg);
  }
}

/* ---------- Avatars ---------- */
.avatars {
  position: relative;
  display: flex;
  justify-content: center;
  margin-top: -14px;
}

.avatar-pop {
  display: block;
  margin-left: -9px;
  animation: avatar-pop 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}
.avatar-pop:first-child {
  margin-left: 0;
}
.avatar-pop:nth-child(1) {
  animation-delay: 0.35s;
}
.avatar-pop:nth-child(2) {
  animation-delay: 0.5s;
}
.avatar-pop:nth-child(3) {
  animation-delay: 0.65s;
}

.avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 63px;
  height: 63px;
  border-radius: 9999px;
  border: 3px solid var(--ds-white);
  font-size: 19px;
  font-weight: 600;
  letter-spacing: 0.01em;
  animation: avatar-nudge 7s ease-in-out 1.9s infinite;
}
.avatar.tone-violet {
  background: var(--ds-cursor-violet);
  color: var(--ds-snow);
}
.avatar.tone-blue {
  background: var(--ds-cursor-blue);
  color: var(--ds-snow);
  animation-name: avatar-nudge-2;
}
.avatar.tone-gold {
  background: var(--ds-cursor-gold);
  color: var(--ds-ink-900);
  animation-name: avatar-nudge-3;
}

@keyframes avatar-pop {
  from {
    opacity: 0;
    transform: scale(0.2) translateY(12px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

/* Each avatar lifts when the wandering cursor clicks it (see cursor-wander). */
@keyframes avatar-nudge {
  0%,
  14%,
  24%,
  100% {
    transform: none;
  }
  18% {
    transform: translateY(-4px) scale(1.05);
  }
}
@keyframes avatar-nudge-2 {
  0%,
  39%,
  49%,
  100% {
    transform: none;
  }
  43% {
    transform: translateY(-4px) scale(1.05);
  }
}
@keyframes avatar-nudge-3 {
  0%,
  63%,
  73%,
  100% {
    transform: none;
  }
  67% {
    transform: translateY(-4px) scale(1.05);
  }
}

/* ---------- Cursor ---------- */
.cursor-in {
  position: absolute;
  left: calc(50% + 64px);
  top: 47px;
  z-index: 1;
  animation: cursor-in 0.6s ease-out 1.1s both;
}

.cursor {
  display: block;
  width: 24px;
  height: 24px;
  overflow: visible;
  transform-origin: 2px 2px;
  animation: cursor-wander 7s ease-in-out 1.9s infinite;
}
.cursor path {
  fill: var(--ds-ink-900);
  stroke: var(--ds-white);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@keyframes cursor-in {
  from {
    opacity: 0;
    transform: translate(28px, 22px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* Rest → FF (click) → LO (click) → IA (click) → rest. */
@keyframes cursor-wander {
  0%,
  100% {
    transform: translate(0, 0);
  }
  14% {
    transform: translate(-104px, -18px);
  }
  18% {
    transform: translate(-104px, -18px) scale(0.85);
  }
  22%,
  26% {
    transform: translate(-104px, -18px);
  }
  39% {
    transform: translate(-54px, -24px);
  }
  43% {
    transform: translate(-54px, -24px) scale(0.85);
  }
  47%,
  51% {
    transform: translate(-54px, -24px);
  }
  63% {
    transform: translate(-6px, -26px);
  }
  67% {
    transform: translate(-6px, -26px) scale(0.85);
  }
  71%,
  75% {
    transform: translate(-6px, -26px);
  }
  90% {
    transform: translate(0, 0);
  }
}

/* ---------- Features & actions ---------- */
.features {
  position: relative;
  margin: 40px 0 0;
  padding: 26px;
  list-style: none;
  border-radius: 12px;
  background: var(--sm-card);
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.features li {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 16px;
  line-height: 20px;
  color: var(--sm-ink);
}

.actions {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 48px;
}
@media (min-width: 640px) {
  .actions {
    flex-direction: row;
    gap: 8px;
  }
}

.action-btn {
  flex: 1;
  height: 52px;
  font-weight: 600;
}

/* In dark mode the stock graphite ledge disappears on the night ground, so draw
   it in graphite-rim. In light mode the stock ds-pill-btn ledge is kept.
   Same lift and press as the purple pill: the ledge grows as the button rises
   and flattens as it is pressed. */
html.dark .action-btn-dark {
  box-shadow:
    inset 0 1px 0 0 #ffffff29,
    0 5px 0 0 var(--ds-graphite-rim),
    0 12px 18px -8px #0f121a73;
}
html.dark .action-btn-dark:hover {
  box-shadow:
    inset 0 1px 0 0 #ffffff29,
    0 9px 0 0 var(--ds-graphite-rim),
    0 16px 22px -8px #0f121a73;
}
html.dark .action-btn-dark:active {
  box-shadow:
    inset 0 1px 0 0 #ffffff1f,
    0 1px 0 0 var(--ds-graphite-rim),
    0 4px 8px -6px #0f121a99;
}

@media (prefers-reduced-motion: reduce) {
  .star,
  .avatar-pop,
  .avatar,
  .cursor-in,
  .cursor {
    animation: none;
  }
}
</style>
