<template>
  <svg class="cloud-mini" viewBox="0 0 404 230" aria-hidden="true">
    <clipPath :id="id"><path :d="CLOUD_PATH" /></clipPath>
    <path :d="CLOUD_PATH" fill="currentColor" opacity="0.35" />
    <rect
      :clip-path="`url(#${id})`"
      :y="228 - level * 216"
      width="404"
      height="230"
      :fill="fill"
    />
  </svg>
</template>

<script setup lang="ts">
/**
 * The cloud at icon size, filled to the storage used. A still drawing: it
 * sits in the navbar through the whole service, so it never animates.
 */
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
  width: 1.75rem;
  height: 1rem;
  flex: none;
}
</style>
