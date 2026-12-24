<template>
  <div class="flex flex-wrap items-center gap-3 text-sm text-gray-600 dark:text-[#a7afbd]" role="status">
    <span>{{ online ? "Couldn't load this." : "You're offline. This part needs a connection." }}</span>
    <CowButton v-if="online" variant="secondary" size="xs" flat @click="emit('retry')">
      Try again
    </CowButton>
  </div>
</template>

<script setup lang="ts">
import { useOnline } from "@vueuse/core"

const emit = defineEmits<{ retry: [] }>()
const online = useOnline()
</script>
