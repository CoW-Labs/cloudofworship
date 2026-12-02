<template>
  <details class="group text-xs text-[var(--ds-ink-muted)]">
    <summary class="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-full bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 hover:bg-neutral-200 dark:hover:bg-neutral-700 [&::-webkit-details-marker]:hidden">
      <UIcon
        :name="running ? 'i-ph-spinner-gap' : stepInfo.icon"
        class="size-4 shrink-0"
        :class="{ 'motion-safe:animate-spin': running }"
        aria-hidden="true"
      />
      <span :role="running ? 'status' : undefined">{{ latest }}</span>
      <UIcon name="i-ph-caret-down" class="size-3 shrink-0 group-open:rotate-180" aria-hidden="true" />
    </summary>
    <ul aria-label="Pillar activity" class="ml-4 mt-2 space-y-3 border-l border-neutral-200 dark:border-neutral-700 py-1 pl-3">
      <li v-for="(step, index) in steps" :key="index" class="flex items-start gap-2">
        <UIcon :name="infoFor(step).icon" class="mt-px size-4 shrink-0" aria-hidden="true" />
        <div>
          <p class="font-medium text-[var(--ds-ink)]">{{ infoFor(step).label }}</p>
          <p>{{ step }}</p>
        </div>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed } from "vue"

const props = defineProps<{ steps: string[]; running: boolean }>()

// The current SSE API describes tools with user-facing progress text.
const tools: Record<string, { icon: string; label: string }> = {
  "Searching songs": { icon: "i-ph-magnifying-glass", label: "Song library search" },
  "Checking for songs that already exist": { icon: "i-ph-files", label: "Duplicate check" },
  "Getting a question ready": { icon: "i-ph-question", label: "Follow-up question" },
  "Updating the preview": { icon: "i-ph-list-checks", label: "Schedule draft" },
}

const infoFor = (step: string) => tools[step] ?? { icon: "i-ph-chat-circle-dots-fill", label: "Pillar" }
const latest = computed(() => props.running ? props.steps.at(-1) : "View activity")
const stepInfo = computed(() => infoFor(props.steps.at(-1) ?? ""))
</script>
