<template>
  <div class="flex shrink-0 items-center gap-3">
    <span class="flex items-center gap-1.5 whitespace-nowrap font-semibold text-gray-900 dark:text-white" :title="status.error?.message || status.sourceName">
      <span class="h-2 w-2 shrink-0 rounded-full" :class="status.phase === 'error' ? 'bg-red-500' : status.phase === 'starting' ? 'bg-amber-500 animate-pulse' : 'bg-green-500'" />
      NDI {{ label }} · {{ phaseLabel }}
    </span>
    <span class="tabular-nums whitespace-nowrap text-gray-500 dark:text-[#9aa3b2]">{{ resolution }}</span>
    <span class="whitespace-nowrap tabular-nums text-gray-500 dark:text-[#9aa3b2]">
      {{ status.connectionCount }} receiver{{ status.connectionCount === 1 ? "" : "s" }}
    </span>
  </div>
</template>
<script setup lang="ts">
import type { NdiStatus } from "~/composables/useNdiBroadcast"
const props = defineProps<{ label: string; status: NdiStatus }>()
const phaseLabel = computed(() => ({ idle: "off", starting: "starting", broadcasting: "broadcasting", error: "needs attention", unsupported: "unsupported" })[props.status.phase])
const resolution = computed(() => props.status.width && props.status.height
  ? `${props.status.width} × ${props.status.height} · ${props.status.fps} fps` : "Waiting for display")
</script>
