<template>
  <svg class="cloud-mini" viewBox="0 0 24 17" aria-hidden="true">
    <clipPath :id="id"><path :d="MINI_PATH" /></clipPath>
    <path :d="MINI_PATH" fill="currentColor" opacity="0.35" />
    <rect
      :clip-path="`url(#${id})`"
      :y="16.5 - level * 16"
      width="24"
      height="17"
      :fill="fill"
    />
  </svg>
</template>

<script setup lang="ts">
/**
 * The cloud at icon size, filled to the storage used. A still drawing: it
 * sits in the navbar through the whole service, so it never animates.
 *
 * It has its own rounder outline: the big cloud is so wide that it looks
 * stretched at this size.
 */
const MINI_PATH =
  "M5.5 16.5A4.9 4.9 0 0 1 4.6 6.8A5.95 5.95 0 0 1 16.3 5.2A5.7 5.7 0 0 1 17.5 16.5Z"
const props = withDefaults(
  defineProps<{ used: number; limit: number; fill?: string }>(),
  { fill: "currentColor" }
)
const id = useId()
// Any use at all shows a sliver; a sliver of 6% is the least you can see here.
const level = computed(() => {
  if (props.used <= 0 || props.limit <= 0) return 0
  return Math.min(1, Math.max(0.06, props.used / props.limit))
})
</script>

<style scoped>
.cloud-mini {
  width: 1.5rem;
  height: 1.0625rem;
  flex: none;
}
</style>
