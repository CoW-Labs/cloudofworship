<template>
  <div>
    <CloudAmount :used="used" :limit="limit" />

    <template v-if="summary">
      <div
        class="mb-3 mt-5 flex h-[22px] gap-0.5 overflow-hidden rounded-full bg-[#f1f3f6] dark:bg-[#222938]"
        role="img"
        :aria-label="`${formatCloudSize(used)} of ${formatCloudSize(limit)} used`"
      >
        <span
          v-for="kind in CLOUD_KINDS"
          :key="kind.id"
          :style="{ background: kind.color, width: `${(summary.byType[kind.id] / scale) * 100}%` }"
        />
      </div>
      <div
        v-for="kind in CLOUD_KINDS"
        :key="kind.id"
        class="flex min-h-[40px] items-center gap-2.5 text-[15px]"
      >
        <span class="h-3 w-3 shrink-0 rounded-full" :style="{ background: kind.color }" />
        {{ kind.label }}
        <span class="ml-auto font-semibold tabular-nums">
          {{ formatCloudSize(summary.byType[kind.id]) }}
        </span>
      </div>
    </template>
    <CloudProblem v-else-if="failed.storage" class="mt-5" @retry="loadSummary" />
    <CowSkeleton v-else variant="block" :count="2" :height="44" />

    <div class="mt-6 flex flex-wrap gap-3">
      <CowButton :variant="used > limit ? 'primary' : 'secondary'" size="md" @click="emit('go', 'uploads')">
        Clear some space
      </CowButton>
      <CowButton v-if="canGrow" :variant="used > limit ? 'secondary' : 'primary'" size="md" @click="upgrade">
        Get more room
      </CowButton>
    </div>
  </div>
</template>

<script setup lang="ts">
const emit = defineEmits<{ go: [section: CloudSection] }>()

const { summary, usedBytes: used, limitBytes: limit, failed, loadSummary } = useCloud()
const { currentTier, isPaywallEnabled } = useSubscription()

// Over the limit, the bar shows what is stored rather than running off its end.
const scale = computed(() => Math.max(limit.value, used.value, 1))
const canGrow = computed(() => isPaywallEnabled.value && currentTier.value !== "teams_plus")

const upgrade = () => {
  const tier = currentTier.value === "free" ? "teams" : "teams_plus"
  useGlobalEmit(appWideActions.showUpgradeModal, { feature: "cloud-storage", tier })
  usePosthogCapture("UPGRADE_PROMPT_SHOWN", { feature: "cloud-storage", location: "cloud" })
}
</script>
