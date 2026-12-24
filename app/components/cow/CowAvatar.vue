<template>
  <!-- UAvatar drops styles on initials, and Tailwind can't build classes from
       a saved colour, so the colour sits on a wrapper. -->
  <span
    class="cow-avatar inline-flex shrink-0 rounded-full"
    :style="{ background: tint, '--cow-avatar-ink': ink }"
  >
    <UAvatar
      :src="person?.avatar"
      :text="initials"
      :size="size"
      :alt="person?.fullname"
      :ui="{ rounded: 'rounded-full', background: '', text: 'font-semibold leading-none truncate' }"
    />
  </span>
</template>

<script setup lang="ts">
// One person, in their own colour.
const props = withDefaults(
  defineProps<{
    person?: { fullname?: string; avatar?: string; theme?: string } | null
    size?: "2xs" | "sm" | "md" | "lg" | "xl"
  }>(),
  { person: undefined, size: "sm" }
)
const initials = computed(
  () => props.person?.fullname?.trim()?.[0]?.toUpperCase() ?? "?"
)
const ink = computed(() => props.person?.theme?.replace("##", "#"))
// Solid, not see-through: these faces overlap.
const tint = computed(
  () =>
    `color-mix(in srgb, ${ink.value ?? "#94a3b8"} 18%, var(--cow-avatar-base, #fff))`
)
</script>

<style>
.cow-avatar span span {
  color: var(--cow-avatar-ink, inherit);
}
/* Lighter, so a dark theme colour still reads on a dark surface. */
html.dark .cow-avatar span span {
  color: color-mix(in srgb, var(--cow-avatar-ink, #94a3b8) 60%, #fff);
}
html.dark {
  --cow-avatar-base: #171d2b;
}
</style>
