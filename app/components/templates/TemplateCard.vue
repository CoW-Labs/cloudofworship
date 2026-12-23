<template>
  <div
    class="template-card group relative flex min-w-0 flex-col gap-1.5"
    :style="{ contentVisibility: 'auto', containIntrinsicSize: 'auto 180px' }"
  >
    <button
      type="button"
      class="relative block w-full overflow-hidden rounded-lg text-left shadow-sm ring-1 ring-gray-200/70 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:ring-white/10"
      :aria-label="`Use ${template.name}${isOriginal ? ', Cloud of Worship original' : ''}`"
      @click="$emit('use', template)"
    >
      <TemplatePreview :design="template.design" />
      <span
        v-if="isOriginal && !isThemed"
        aria-hidden="true"
        class="absolute bottom-0 z-10 bg-gray-950/90 px-1.5 text-[10px] font-medium leading-3 text-white"
        :class="badgeOnRight ? 'right-0 rounded-tl-md' : 'left-0 rounded-tr-md'"
        title="This template was created by Cloud of Worship."
      >
        Original
      </span>
    </button>

    <div class="min-w-0 px-0.5">
      <h4 class="flex items-center gap-1.5 text-sm font-semibold">
        <span class="truncate">{{ template.name }}</span>
        <span
          v-if="template.design.motion"
          class="shrink-0 rounded-full bg-primary-100 px-1.5 py-px text-[10px] font-medium text-primary-700 dark:bg-primary-950 dark:text-primary-300"
          title="Slow motion on the projector"
        >
          Motion
        </span>
      </h4>
    </div>

    <button
      v-if="canDelete"
      type="button"
      class="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100"
      :aria-label="`Delete ${template.name}`"
      @click.stop="$emit('delete', template)"
    >
      <CloseIcon class="h-3.5 w-3.5" />
    </button>
  </div>
</template>

<script setup lang="ts">
import type { Template } from "~/types"
import { themedArtOf } from "~/utils/templates/themes"

const props = defineProps<{
  template: Template
  canDelete?: boolean
}>()

const isOriginal = computed(() => props.template.source === "starter")
// "Original" would read as "original colours" on a recoloured card.
const isThemed = computed(() => !!themedArtOf(props.template.design.background)?.themeId)
// The name bar puts its speaker caption in the lower-left corner.
const badgeOnRight = computed(() => props.template._id === "starter:name-bar")

defineEmits<{ use: [Template]; delete: [Template] }>()
</script>
