<template>
  <Transition name="cloud-nudge">
    <div
      v-if="nudge"
      class="cloud-nudge absolute right-0 top-full z-50 mt-3 w-72 rounded-xl border border-gray-200 bg-white p-4 text-left text-gray-900 shadow-lg dark:border-[#2b3344] dark:bg-[#171d2b] dark:text-white"
      role="status"
    >
      <p class="text-sm font-semibold">{{ nudge.title }}</p>
      <p class="mt-1 text-xs text-gray-600 dark:text-[#a7afbd]">
        {{ nudge.body }}
      </p>
      <div class="mt-3 flex items-center gap-2">
        <CowButton variant="primary" size="xs" @click="accept">
          {{ nudge.action }}
        </CowButton>
        <UButton size="xs" variant="ghost" color="gray" @click="dismiss">
          Later
        </UButton>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { useLiveProjectionRepository } from "~/composables/useLiveProjectionRepository"
import type { CloudSection } from "~/utils/cloudStorage"
import type { CloudNudgeKind } from "~/utils/cloudNudge"

/**
 * The small card under the Cloud button. One at a time, and it keeps out of
 * the way of a service: never on a Sunday, and not once a slide has gone live.
 */
const props = defineProps<{ used: number; limit: number }>()
const emit = defineEmits<{
  open: [section: CloudSection | null, kind: CloudNudgeKind]
}>()

const appStore = useAppStore()
const authStore = useAuthStore()
const { sermons, loadSermons } = useCloud()

// Long enough for the app to settle, and for anything it opens to be up.
const SETTLE_MS = 6000

interface Nudge {
  kind: CloudNudgeKind
  title: string
  body: string
  action: string
  section: CloudSection | null
}

const nudge = ref<Nudge | null>(null)
// Stays true for the rest of the session: a service is on, or was.
let hasGoneLive = false

// A slide can stay "live" for days after a service, so only a recent one counts.
const SERVICE_MS = 6 * 60 * 60 * 1000
/** Picks a service back up after a reload, which forgets `hasGoneLive`. */
const checkForService = async () => {
  try {
    const live = await useLiveProjectionRepository().getCurrent()
    if (live?.slideId && Date.now() - live.updatedAt < SERVICE_MS) hasGoneLive = true
  } catch {
    // Can't tell, so don't risk covering a service.
    hasGoneLive = true
  }
}

const canShow = () =>
  !nudge.value &&
  !hasGoneLive &&
  !useGuestMode().isGuest.value &&
  !isQuietCloudDay() &&
  // Never over, or behind, a dialog someone is busy with.
  !document.querySelector('[role="dialog"]')

const show = (next: Nudge) => {
  if (!canShow()) return
  nudge.value = next
  markCloudNudgeShown(next.kind)
  usePosthogCapture("CLOUD_NUDGE_SHOWN", { nudge: next.kind })
}

const storageNudge = (): Nudge | null => {
  if (props.limit <= 0 || props.used / props.limit <= CLOUD_ALMOST_FULL) return null
  if (!wantsCloudNudge("storage")) return null
  const over = props.used > props.limit
  return {
    kind: "storage",
    title: over ? "Your cloud is full" : "Your cloud is almost full",
    body: over
      ? "Clear some space so new uploads can be saved."
      : `${formatCloudSize(props.limit - props.used)} left. Clear some space before Sunday.`,
    action: "Manage",
    section: "storage",
  }
}

const introNudge = (): Nudge | null =>
  wantsCloudNudge("intro")
    ? {
        kind: "intro",
        title: "Meet your church's cloud",
        body: "Your uploads, sermons and storage in one place. Invite your team from here too.",
        action: "Open Cloud",
        section: null,
      }
    : null

const sermonNudge = async (): Promise<Nudge | null> => {
  if (!wantsCloudNudge("sermon")) return null
  await loadSermons()
  const newest = [...(sermons.value ?? [])].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt)
  )[0]
  if (!newest) return null
  const started = new Date(newest.startedAt)
  // Older than a week and the weekday would point at the wrong service.
  if (Date.now() - started.getTime() > 6 * 86_400_000) return null
  const day = started.toLocaleDateString("en-GB", { weekday: "long" })
  return {
    kind: "sermon",
    title: `${day}'s sermon is in your cloud`,
    body: "Read it back any time.",
    action: "Read it",
    section: "sermons",
  }
}

const checkOnOpen = async () => {
  if (!canShow()) return
  const next = storageNudge() ?? introNudge() ?? (await sermonNudge())
  if (next) show(next)
}

watch(cloudUploadCount, () => {
  if (!wantsCloudNudge("upload")) return
  show({
    kind: "upload",
    title: "Saved to your cloud",
    body: "Find your uploads there any time.",
    action: "View",
    section: "uploads",
  })
})

watch(
  () => appStore.currentState.liveSlideId,
  (slideId) => {
    if (!slideId) return
    hasGoneLive = true
    nudge.value = null
  }
)

const accept = () => {
  if (!nudge.value) return
  const { section, kind } = nudge.value
  nudge.value = null
  emit("open", section, kind)
}

const dismiss = () => {
  if (!nudge.value) return
  usePosthogCapture("CLOUD_NUDGE_DISMISSED", { nudge: nudge.value.kind })
  nudge.value = null
}

defineExpose({ close: () => (nudge.value = null) })

let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (!authStore.user?.churchId) return
  void checkForService()
  timer = setTimeout(checkOnOpen, SETTLE_MS)
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
/* On a phone the button is mid-bar, so hang from the screen's edge instead.
   (Tailwind's max-md: makes no CSS here, because of the custom screens.) */
@media (max-width: 767px) {
  .cloud-nudge {
    position: fixed;
    right: 0.75rem;
    top: 54px;
    margin-top: 0;
  }
}
.cloud-nudge-enter-active,
.cloud-nudge-leave-active {
  transition:
    opacity 0.2s,
    transform 0.2s;
}
.cloud-nudge-enter-from,
.cloud-nudge-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
@media (prefers-reduced-motion: reduce) {
  .cloud-nudge-enter-active,
  .cloud-nudge-leave-active {
    transition: none;
  }
}
</style>
