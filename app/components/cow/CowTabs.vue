<template>
  <UTabs v-bind="$attrs">
    <!-- Forward every consumer slot untouched (default label, item panel,
         per-item named slots). -->
    <template v-for="name in slotNames" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </UTabs>
</template>

<script setup lang="ts">
// Thin wrapper around Nuxt UI's UTabs (per the Cow* component convention), so
// tabbed settings share one component. Props, events (v-model, change) and
// slots all pass through to UTabs.
defineOptions({ inheritAttrs: false })

const slots = useSlots()
const slotNames = computed(() => Object.keys(slots))
</script>
