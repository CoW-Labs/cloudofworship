<template>
  <div
    class="top-banner-band flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-sm sm:gap-4 sm:px-4"
    :class="quiet ? 'top-banner-band--quiet' : 'top-banner-band--poster'"
  >
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <Icon v-if="daysLeft != null" name="i-bx-time-five" class="size-4 shrink-0" aria-hidden="true" />
      <p class="w-full break-words text-center font-medium">
        <template v-if="daysLeft != null">
          Your <strong class="font-semibold">Teams</strong> plan
          <strong class="font-semibold">{{ expiryLabel }}</strong>. Renew before Sunday notices.
        </template>
        <template v-else>{{ message }}</template>
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-1 sm:gap-2">
      <!-- A message-only promo has no label, so no button. -->
      <button
        v-if="daysLeft != null || ctaLabel"
        type="button"
        class="top-banner-pill min-h-7 max-w-[28vw] break-words rounded-full px-3 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current sm:px-4"
        @click="$emit('action')"
      >
        {{ daysLeft != null ? "Renew" : ctaLabel }}
      </button>
      <button
        type="button"
        :aria-label="daysLeft != null ? 'Dismiss renewal reminder' : 'Dismiss promotion'"
        class="top-banner-close grid size-7 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        @click="$emit('dismiss')"
      >
        <Icon name="i-mdi-close" class="size-4" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  daysLeft?: number
  message?: string
  ctaLabel?: string
  quiet?: boolean
}>()
defineEmits<{ action: []; dismiss: [] }>()

const expiryLabel = computed(() => {
  if (props.daysLeft === 0) return "expires today"
  if (props.daysLeft === 1) return "expires tomorrow"
  return `expires in ${props.daysLeft} days`
})
</script>

<style scoped>
/* Colours come from design-system/tokens.json. The poster band is purple in
   both themes; the quiet band follows the theme. */
.top-banner-band--poster {
  background: var(--ds-surface-poster);
  color: var(--ds-ink-on-poster);
}
.top-banner-band--poster .top-banner-pill {
  background: var(--ds-graphite);
  color: var(--ds-ink-on-brand);
  box-shadow: 0 3px 0 0 var(--ds-graphite-ledge);
}
.top-banner-band--poster .top-banner-pill:hover {
  background: var(--ds-graphite-hover);
}
.top-banner-band--quiet {
  background: var(--ds-brand-soft);
  color: var(--ds-ink);
}
.top-banner-band--quiet .top-banner-pill {
  background: var(--ds-brand);
  color: var(--ds-ink-on-brand);
  box-shadow: 0 3px 0 0 var(--ds-brand-ledge);
}
.top-banner-band--quiet .top-banner-pill:hover {
  background: var(--ds-brand-hover);
}
.top-banner-close:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
</style>
