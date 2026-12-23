<template>
  <!-- The class sits on a plain element: scoped styles don't reach UTabs' root. -->
  <div
    class="editor-tabs min-w-0 shrink-0"
    :class="{ 'editor-tabs--secondary': secondary }"
    :data-count="items.length"
  >
    <CowTabs
      :aria-label="label"
      :items="items"
      :model-value="modelValue"
      :content="false"
      :ui="{
        list: {
          marker: {
            wrapper: 'editor-tabs-marker',
            background: 'bg-[#7e22ce] dark:bg-[#7e22ce]',
            rounded: 'rounded-full',
            shadow: 'shadow-none',
          },
        },
      }"
      @update:model-value="$emit('update:modelValue', $event)"
    />
  </div>
</template>

<script setup lang="ts">
defineProps<{
  items: { label: string }[]
  label: string
  modelValue: number
  secondary?: boolean
}>()

defineEmits<{ 'update:modelValue': [index: number] }>()
</script>

<style scoped>
.editor-tabs :deep([role="tablist"]) {
  display: grid;
  height: auto;
  padding: 4px;
  gap: 4px;
  background: var(--cow-m-track);
  border-radius: 26px;
}
.editor-tabs :deep([role="tab"]) {
  height: 44px;
  padding-inline: 4px;
  border-radius: 9999px;
  color: var(--cow-m-muted);
  font-weight: 600;
}
.editor-tabs :deep([role="tab"][aria-selected="true"]) {
  background: transparent;
  color: white;
}
.editor-tabs--secondary :deep([role="tab"][aria-selected="true"]) {
  color: var(--cow-m-ink);
}
/* The pill glides to the tab, across rows too. */
.editor-tabs :deep(.editor-tabs-marker) {
  transition: top 0.28s cubic-bezier(0.2, 0.7, 0.2, 1),
    left 0.28s cubic-bezier(0.2, 0.7, 0.2, 1),
    width 0.28s cubic-bezier(0.2, 0.7, 0.2, 1);
}
@media (prefers-reduced-motion: reduce) {
  .editor-tabs :deep(.editor-tabs-marker) {
    transition: none;
  }
}
.editor-tabs--secondary :deep([role="tablist"]) {
  background: transparent;
  padding: 0;
}
.editor-tabs--secondary :deep([role="tab"]) {
  font-size: 13px;
}
.editor-tabs--secondary :deep(.editor-tabs-marker > div) {
  background: var(--cow-m-raised);
}
.editor-tabs[data-count="4"] :deep([role="tablist"]) {
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
}
.editor-tabs[data-count="5"] :deep([role="tablist"]) {
  grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
}
.editor-tabs[data-count="6"] :deep([role="tablist"]) {
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
}
/* Five words don't fit across the narrowest phones. */
@media (max-width: 340px) {
  .editor-tabs[data-count="5"] :deep([role="tablist"]) {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  }
}
</style>
