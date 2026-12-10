<template>
  <div class="text-xs text-[var(--ds-ink-muted)]">
    <button
      type="button"
      class="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full bg-neutral-100 dark:bg-[var(--ds-surface-raised)] py-1.5 pl-3 pr-3 hover:bg-neutral-200 dark:hover:bg-[var(--ds-brand-soft)]"
      :aria-expanded="open"
      :aria-controls="listId"
      @click="open = !open"
    >
      <span class="pillar-step-tile" :class="{ 'is-running': running }" aria-hidden="true">
        <UIcon :key="stepInfo.icon" :name="stepInfo.icon" class="pillar-step-icon size-4" />
      </span>
      <span :key="latest" class="pillar-step" :role="running ? 'status' : undefined">{{ latest }}</span>
      <UIcon name="i-ph-caret-down" class="pillar-step-caret size-3 shrink-0" :class="{ 'rotate-180': open }" aria-hidden="true" />
    </button>
    <!-- The list opens by growing its row from 0fr to 1fr: the height eases
         open, the line draws down beside it, then each step settles in. -->
    <div :id="listId" class="pillar-reveal" :class="{ 'is-open': open }" :inert="!open || undefined">
      <div class="min-h-0 overflow-hidden">
        <ul aria-label="Pillar activity" class="pillar-steps relative ml-4 mt-2 space-y-3 py-1 pl-3">
          <li v-for="(step, index) in steps" :key="index" class="pillar-step-item flex items-start gap-2" :style="{ '--i': Math.min(index, 8) }">
            <span class="pillar-step-tile mt-px" aria-hidden="true">
              <UIcon :name="infoFor(step).icon" class="size-4" />
            </span>
            <div>
              <p class="font-medium text-[var(--ds-ink)]">{{ infoFor(step).label }}</p>
              <p>{{ step }}</p>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId } from "vue"

const props = defineProps<{ steps: string[]; running: boolean }>()

const open = ref(false)
const listId = useId()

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
  "Adding to your schedule": { icon: "i-ph-list-checks", label: "Schedule" },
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
  width: 1.125rem;
  height: 1.125rem;
  /* No circle behind the icon: it lowered the contrast of the glyph. */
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

  /* Opening: the row grows, the line draws down, then the steps cascade in.
     Closing runs the same easing back, without the cascade delay. */
  .pillar-reveal { transition: grid-template-rows 320ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-steps::before { transition: transform 320ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-step-item { transition: opacity 200ms cubic-bezier(.2, .7, .2, 1), transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-reveal.is-open .pillar-step-item { transition-duration: 280ms; transition-delay: calc(90ms + var(--i) * 45ms); }
}

.pillar-reveal { display: grid; grid-template-rows: 0fr; }
.pillar-reveal.is-open { grid-template-rows: 1fr; }

/* The guide line is a pseudo-element so it can scale down from the top. */
.pillar-steps::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 1px;
  background: var(--ds-line);
  transform: scaleY(0);
  transform-origin: top;
}
.pillar-reveal.is-open .pillar-steps::before { transform: scaleY(1); }

.pillar-step-item { opacity: 0; transform: translateY(4px); }
.pillar-reveal.is-open .pillar-step-item { opacity: 1; transform: translateY(0); }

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
