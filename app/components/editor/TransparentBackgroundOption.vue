<template>
  <button
    type="button"
    aria-label="Transparent background"
    title="Transparent background"
    :aria-pressed="selected"
    class="transparent-background-option relative overflow-hidden rounded-[4px] transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#E8D1F8]"
    :class="thumbnail ? 'h-[68.125px] w-full' : 'h-[25px] w-[25px]'"
    @click="$emit('select')"
  >
    <span
      v-if="thumbnail"
      class="absolute inset-x-0 bottom-0 bg-black/70 py-1 text-[10px] font-medium text-white"
    >Transparent</span>
    <span
      v-if="selected"
      class="pointer-events-none absolute inset-0 rounded-[4px] border-2 border-[#E8D1F8]"
    ></span>
  </button>
</template>

<script setup lang="ts">
defineProps<{
  selected: boolean
  thumbnail?: boolean
}>()

defineEmits<{
  select: []
}>()
</script>

<style scoped>
.transparent-background-option {
  background: conic-gradient(#c3c9d4 25%, #eef0f4 0 50%, #c3c9d4 0 75%, #eef0f4 0)
    0 0 / 12px 12px;
}
</style>
