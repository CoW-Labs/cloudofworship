<template>
  <UButton
    :color="color"
    variant="solid"
    :block="block"
    :loading="loading"
    :disabled="disabled"
    :type="type"
    :size="size"
    :ui="buttonUi"
    class="cow-button"
    :class="[`cow-button--${variant}`, { 'cow-button--flat': flat }]"
    v-bind="$attrs"
  >
    <template v-if="$slots.leading" #leading>
      <slot name="leading" />
    </template>
    <slot />
    <template v-if="$slots.trailing" #trailing>
      <slot name="trailing" />
    </template>
  </UButton>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    variant?: "primary" | "secondary" | "dark" | "danger"
    block?: boolean
    loading?: boolean
    disabled?: boolean
    type?: "button" | "submit" | "reset"
    size?: "2xs" | "xs" | "sm" | "md" | "lg" | "xl"
    // Solid fill, no ledge or drop shadow: for buttons inside a card that is
    // already raised. A secondary one takes its own ledge colour as its fill.
    flat?: boolean
  }>(),
  {
    variant: "primary",
    type: "button",
    size: "lg",
  }
)

const color = computed(() => (props.variant === "primary" ? "primary" : "gray"))

const buttonUi = {
  rounded: "rounded-full",
  font: "font-semibold",
  base: "justify-center gap-2.5 disabled:cursor-not-allowed",
  size: {
    lg: "text-[15px]",
  },
  padding: {
    lg: "px-5 py-3.5",
  },
}
</script>

<style scoped>
/* Every variant shares one motion, the same as the design system's pill
   button: hover lifts the button 4px while its ledge grows by 4px, so the
   ledge's bottom edge stays put; press sinks it onto a 1px ledge. A variant
   only sets its colours and ledge through the --cb-* variables. */
.cow-button {
  --cb-ledge-h: 4px;
  --cb-shadow: 10px 16px -10px;
  --cb-shadow-hover: 14px 20px -10px;
  position: relative;
  box-shadow: var(--cb-inset), 0 var(--cb-ledge-h) 0 0 var(--cb-ledge),
    0 var(--cb-shadow) var(--cb-glow);
  transition: transform 0.08s ease, box-shadow 0.08s ease,
    background-color 0.2s ease;
  will-change: transform;
}

.cow-button:hover:not(:disabled) {
  transform: translateY(-4px);
  box-shadow: var(--cb-inset),
    0 calc(var(--cb-ledge-h) + 4px) 0 0 var(--cb-ledge),
    0 var(--cb-shadow-hover) var(--cb-glow);
}

.cow-button:active:not(:disabled) {
  transform: translateY(calc(var(--cb-ledge-h) - 1px));
  box-shadow: var(--cb-inset), 0 1px 0 0 var(--cb-ledge);
}

/* Primary — purple with a darker bottom ledge */
.cow-button--primary {
  --cb-ledge-h: 5px;
  --cb-shadow: 12px 18px -8px;
  --cb-shadow-hover: 16px 22px -8px;
  --cb-inset: inset 0 1px 0 rgba(255, 255, 255, 0.28);
  --cb-ledge: #7e22ce;
  --cb-glow: rgba(126, 34, 206, 0.45);
  color: #fff !important;
  background-color: #a855f7 !important;
}

.cow-button--primary:hover {
  background-color: #9f4ff5 !important;
}

/* Secondary — neutral surface with a subtle ledge, light + dark */
.cow-button--secondary {
  --cb-inset: inset 0 0 0 1px rgba(15, 23, 42, 0.12);
  --cb-ledge: #cbd5e1;
  --cb-glow: rgba(15, 23, 42, 0.35);
  color: #0f172a !important;
  background-color: #ffffff !important;
}

.cow-button--secondary:hover {
  background-color: #f8fafc !important;
}

.cow-button--dark {
  --cb-inset: inset 0 1px 0 rgba(255, 255, 255, 0.18);
  --cb-ledge: #030712;
  --cb-glow: rgba(3, 7, 18, 0.45);
  color: #fff !important;
  background-color: #111827 !important;
}

.cow-button--dark:hover {
  background-color: #1f2937 !important;
}

.cow-button--danger {
  --cb-inset: inset 0 1px 0 rgba(255, 255, 255, 0.18);
  --cb-ledge: #7f1d1d;
  --cb-glow: rgba(127, 29, 29, 0.6);
  color: #fff !important;
  background-color: #dc2626 !important;
}

.cow-button--danger:hover {
  background-color: #e23c3c !important;
}

.cow-button:disabled {
  transform: none !important;
}

/* Flat — a solid fill and nothing to lift or press down into. */
.cow-button--flat,
.cow-button--flat:hover:not(:disabled),
.cow-button--flat:active:not(:disabled) {
  transform: none;
  box-shadow: none;
}

.cow-button--flat.cow-button--secondary {
  background-color: #e2e8f0 !important;
}

.cow-button--flat.cow-button--secondary:hover {
  background-color: #d8e0ea !important;
}

@media (prefers-reduced-motion: reduce) {
  .cow-button:hover:not(:disabled) {
    transform: none;
  }
}
</style>

<style>
/* .cow-dark-surface: a panel that stays dark in light mode (mobile editor). */
:is(html.dark, .cow-dark-surface) .cow-button--secondary {
  --cb-inset: inset 0 0 0 1px rgba(148, 163, 184, 0.2);
  --cb-ledge: #0d1320;
  --cb-glow: rgba(0, 0, 0, 0.6);
  color: #f8fafc !important;
  background-color: #1c2433 !important;
}

:is(html.dark, .cow-dark-surface) .cow-button--secondary:hover {
  background-color: #232c3d !important;
}

:is(html.dark, .cow-dark-surface) .cow-button--flat.cow-button--secondary {
  background-color: #0d1320 !important;
}

:is(html.dark, .cow-dark-surface) .cow-button--flat.cow-button--secondary:hover {
  background-color: #111a2b !important;
}
</style>
