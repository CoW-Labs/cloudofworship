<template>
  <div>
    <p
      class="ds-display-hero cloud-amount whitespace-nowrap"
      :class="isOver ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-white'"
    >
      <span class="sr-only">{{ formatCloudSize(Math.abs(limit - used)) }} {{ isOver ? "over" : "left" }}</span>
      <span aria-hidden="true"><span ref="number" /> {{ isOver ? "over" : "left" }}</span>
    </p>
    <p class="mt-2 text-[15px] text-gray-600 dark:text-[#a7afbd]">
      {{ formatCloudSize(used) }} of {{ formatCloudSize(limit) }} used
    </p>
  </div>
</template>

<script setup lang="ts">
/**
 * How much room is left, counting to its value.
 *
 * Writes straight to the text node: going through Vue would re-render the
 * modal on every frame of the count.
 */
const props = withDefaults(defineProps<{ used: number; limit: number; counting?: boolean }>(), {
  counting: true,
})
const COUNT_MS = 800
const isOver = computed(() => props.used > props.limit)
const number = ref<HTMLElement | null>(null)
let shown = 0
let frame = 0

const put = (used: number) => {
  shown = used
  if (!number.value) return
  const text = formatCloudSize(Math.abs(props.limit - used))
  if (number.value.textContent !== text) number.value.textContent = text
}

const countTo = (to: number) => {
  cancelAnimationFrame(frame)
  if (motionReduced() || shown === to) return put(to)
  const from = shown
  const start = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / COUNT_MS)
    put(from + (to - from) * (1 - (1 - progress) ** 3))
    if (progress < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

onMounted(() => (props.counting ? countTo(props.used) : put(0)))
watch(
  () => [props.used, props.limit, props.counting] as const,
  ([used, , counting]) => (counting ? countTo(used) : (cancelAnimationFrame(frame), put(0)))
)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<style scoped>
.cloud-amount {
  line-height: 0.86;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 767px) {
  .cloud-amount {
    font-size: 68px;
  }
}
</style>
