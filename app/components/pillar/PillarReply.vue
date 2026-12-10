<template>
  <div class="mt-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
    <p
      v-for="(line, lineIndex) in lines"
      :key="lineIndex"
      :class="line.parts.length ? (line.bullet ? 'pl-4 -indent-3' : '') : 'h-3'"
    >
      <template v-if="line.bullet">•&nbsp;</template>
      <template v-for="(part, partIndex) in line.parts" :key="partIndex">
        <a
          v-if="part.href"
          :href="part.href"
          target="_blank"
          rel="noopener noreferrer"
          class="pillar-link"
        >{{ part.text }}</a>
        <strong v-else-if="part.bold" class="font-semibold">{{ part.text }}</strong>
        <template v-else>{{ part.text }}</template>
      </template>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue"
import { replyLines } from "~/utils/pillar"

const props = defineProps<{ entry: { text: string } }>()

// Read the reactive text here so streaming chunks only update this reply.
const lines = computed(() => replyLines(props.entry.text))
</script>

<style scoped>
.pillar-link {
  color: var(--ds-brand-text);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--ds-brand-text) 40%, transparent);
  text-underline-offset: 3px;
}
.pillar-link:hover { text-decoration-color: currentColor; }
</style>
