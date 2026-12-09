<template>
  <details class="group text-xs text-[var(--ds-ink-muted)]">
    <summary class="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-full bg-neutral-100 dark:bg-[var(--ds-surface-raised)] py-1.5 pl-1.5 pr-3 hover:bg-neutral-200 dark:hover:bg-[var(--ds-brand-soft)] [&::-webkit-details-marker]:hidden">
      <span class="pillar-step-tile" :class="{ 'is-running': running }" aria-hidden="true">
        <UIcon :key="stepInfo.icon" :name="stepInfo.icon" class="pillar-step-icon size-3.5" />
      </span>
      <span :key="latest" class="pillar-step" :role="running ? 'status' : undefined">{{ latest }}</span>
      <UIcon name="i-ph-caret-down" class="pillar-step-caret size-3 shrink-0 group-open:rotate-180" aria-hidden="true" />
    </summary>
    <ul aria-label="Pillar activity" class="ml-4 mt-2 space-y-3 border-l border-neutral-200 dark:border-[var(--ds-graphite)] py-1 pl-3">
      <li v-for="(step, index) in steps" :key="index" class="pillar-step-item flex items-start gap-2" :style="{ '--i': Math.min(index, 8) }">
        <span class="pillar-step-tile mt-px" aria-hidden="true">
          <UIcon :name="infoFor(step).icon" class="size-3.5" />
        </span>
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
// One icon and a short label per step the server reports (TOOL_PROGRESS and
// chatTurn in the API). A step this build doesn't know yet still gets a row.
const tools: Record<string, { icon: string; label: string }> = {
  "Reading your message": { icon: "i-ph-chat-text", label: "Your message" },
  "Reading your notes": { icon: "i-ph-note", label: "Your notes" },
  "Searching songs": { icon: "i-ph-magnifying-glass", label: "Song library" },
  "Checking for songs that already exist": { icon: "i-ph-copy", label: "Duplicate check" },
  "Checking which songs you sang recently": { icon: "i-ph-clock-counter-clockwise", label: "Recent songs" },
  "Reading the lyrics": { icon: "i-ph-music-notes", label: "Lyrics" },
  "Looking up the passage": { icon: "i-ph-book-open", label: "Scripture" },
  "Searching the help docs": { icon: "i-ph-lifebuoy", label: "Help docs" },
  "Getting a question ready": { icon: "i-ph-question", label: "Follow-up question" },
  "Updating the preview": { icon: "i-ph-list-checks", label: "Schedule draft" },
}

const infoFor = (step: string) => tools[step] ?? { icon: "i-ph-sparkle", label: "Pillar" }
const latest = computed(() => props.running ? props.steps.at(-1) : "View activity")
const stepInfo = computed(() => infoFor(props.steps.at(-1) ?? ""))
</script>

<style scoped>
.pillar-step-tile {
  display: grid;
  flex: none;
  place-items: center;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 9999px;
  background: var(--ds-brand-soft);
  color: var(--ds-brand-text);
}

/* Motion: opacity and transform only, and none of it under reduced motion. */
@media (prefers-reduced-motion: no-preference) {
  /* While Pillar works, the step's icon breathes; it stops when the turn ends. */
  .pillar-step-tile.is-running { animation: pillar-step-breathe 1.4s ease-in-out infinite; }
  .pillar-step-icon { animation: pillar-step-swap 240ms cubic-bezier(.2, .7, .2, 1) both; }
  /* Each new step fades up in place of the last. */
  .pillar-step { display: inline-block; animation: pillar-step-in 220ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-step-caret { transition: transform 200ms cubic-bezier(.2, .7, .2, 1); }
  /* Opening the list cascades its steps in. */
  details[open] .pillar-step-item { animation: pillar-step-in 220ms cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(var(--i) * 40ms); }
}

@keyframes pillar-step-breathe {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(0.88); opacity: 0.7; }
}

@keyframes pillar-step-swap {
  from { opacity: 0; transform: scale(0.6) rotate(-20deg); }
  to { opacity: 1; transform: scale(1) rotate(0); }
}

@keyframes pillar-step-in {
  from { opacity: 0; transform: translateY(3px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
