<template>
  <div class="flex">
    <CowModal
      v-model="visible"
      :prevent-close="true"
      :ui="{
        base: 'w-[94vw] max-w-[570px] sm:w-auto sm:min-w-[570px] max-h-[88dvh] flex flex-col',
        background: 'bg-transparent dark:bg-transparent',
        ring: '',
        rounded: 'rounded-2xl',
        shadow: 'shadow-none',
        overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
      }"
      @close="activeSchedule ? emit('close') : null"
      @escape="closeScheduleModal"
    >
      <AppSection
        heading="Create a schedule"
        heading-styles="text-lg font-semibold"
        class="min-h-0 flex-1"
      >
        <template #actions>
          <button
            class="grid h-8 w-8 place-items-center rounded-md leading-none hover:bg-gray-100 dark:hover:bg-[#222938] transition-colors"
            @click="closeScheduleModal"
          >
            <UIcon
              name="i-lucide-x"
              class="block h-5 w-5 -translate-y-px text-gray-600 dark:text-[#a7afbd]"
            />
          </button>
        </template>

        <div
          class="schedule-modal-body min-h-0 flex-1 overflow-y-auto rounded-2xl bg-gray-50 dark:bg-[#1b212e] p-3 sm:p-4"
        >
          <div class="starters-ctn">
            <div class="flex items-center justify-between mb-3">
              <p class="text-sm text-gray-400">Start with a template</p>
            </div>
            <div
              ref="startersRow"
              :class="{ 'fade-left': canScrollLeft, 'fade-right': canScrollRight }"
              class="starters-row -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0"
            >
              <div class="flex w-[124px] shrink-0 snap-start flex-col gap-1.5 sm:w-auto sm:gap-2.5">
                <button
                  class="relative h-[68px] sm:h-[80px] rounded-xl border-2 border-dashed border-gray-200 dark:border-[#2a3244] flex items-center justify-center transition-colors hover:border-primary-500 disabled:cursor-not-allowed"
                  :disabled="!!creatingKey"
                  @click="createBlankSchedule"
                >
                  <PlusIcon />
                  <USkeleton
                    v-if="creatingKey === 'blank'"
                    class="rounded-xl schedule-skeleton"
                    :ui="skeletonUi"
                  />
                </button>
                <span
                  class="truncate text-center text-xs text-gray-500 sm:text-sm dark:text-gray-400"
                >
                  Start from blank
                </span>
              </div>
              <div
                v-for="preset in starterPresets"
                :key="preset.key"
                class="flex w-[124px] shrink-0 snap-start flex-col gap-1.5 sm:w-auto sm:gap-2.5"
              >
                <button
                  class="starter-preset relative h-[68px] sm:h-[80px] rounded-xl bg-cover bg-center ring-2 ring-transparent hover:ring-primary-500 transition-all disabled:cursor-not-allowed"
                  :style="{ backgroundImage: `url(${preset.image})` }"
                  :disabled="!!creatingKey"
                  @click="createFromTemplate(preset)"
                >
                  <span
                    class="absolute left-1.5 top-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 whitespace-nowrap rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white"
                    :title="`${preset.slides.length} slides`"
                  >
                    <template v-if="preset.mood">
                      <span class="hidden truncate sm:inline">{{ preset.mood }}</span>
                      <span class="hidden sm:inline" aria-hidden="true">·</span>
                    </template>
                    <UIcon
                      name="i-lucide-layers"
                      class="h-3 w-3 shrink-0"
                      aria-hidden="true"
                    />
                    <span class="shrink-0">{{ preset.slides.length }}</span>
                  </span>
                  <USkeleton
                    v-if="creatingKey === preset.key"
                    class="rounded-xl schedule-skeleton"
                    :ui="skeletonUi"
                  />
                </button>
                <span
                  class="truncate text-center text-xs text-gray-500 sm:text-sm dark:text-gray-400"
                >
                  {{ preset.label }}
                </span>
              </div>
            </div>
          </div>

          <div
            v-if="recentSchedules.length > 0"
            class="recent-schedules-ctn mt-4 sm:mt-6"
          >
            <div class="flex items-center justify-between mb-1">
              <p class="text-sm text-gray-400">Recent Schedules</p>
              <span
                class="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer transition-colors"
                @click="openAllSchedules"
              >
                See all
              </span>
            </div>
            <div class="sm:max-h-[370px] sm:overflow-auto">
              <ScheduleCard
                v-for="schedule in recentSchedules.slice(0, scheduleListLimit)"
                :key="schedule?._id"
                :schedule="schedule"
                @select="(schedule: Schedule) => {
                  appStore.setActiveSchedule(schedule)
                  useGlobalEmit(appWideActions.selectedSchedule, schedule)
                  usePosthogCapture('SCHEDULE_SELECTED', {
                    scheduleName: schedule.name,
                    scheduleId: schedule._id,
                  })
                  $emit('close')
                }"
                @delete="deleteSchedule($event)"
                @duplicate="duplicateSchedule($event)"
                @copy-link="copyScheduleLink"
                @rename="renameSchedule"
              />
            </div>
          </div>

        </div>
      </AppSection>
    </CowModal>
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { Schedule, ScheduleTemplate } from "~/types"
import { appWideActions } from "~/utils/constants"
import { scheduleTemplates } from "~/utils/scheduleTemplates"

const appStore = useAppStore()
const authStore = useAuthStore()
const { currentState } = storeToRefs(appStore)
const emit = defineEmits(["close"])
const scheduleListLimit = ref<number>(5)

const props = defineProps<{
  visible: boolean
  activeSchedule: Schedule | null
}>()

const visible = ref<boolean>(props.visible)
const toast = useToast()
const copied = ref<boolean>(false)
const { copyScheduleLink } = useScheduleLink()

// Key of the template currently being created ('blank' or a preset key), used to
// show a per-tile loading state and block concurrent creations.
const creatingKey = ref<string>("")

// On mobile the templates scroll sideways. Fade an edge only while there is
// more to scroll that way, so people know the row keeps going.
const startersRow = ref<HTMLElement | null>(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
const updateStartersFade = () => {
  const el = startersRow.value
  if (!el) return
  const max = el.scrollWidth - el.clientWidth
  canScrollLeft.value = el.scrollLeft > 2
  canScrollRight.value = el.scrollLeft < max - 2
}
watch(startersRow, (el, _, onCleanup) => {
  if (!el) return
  updateStartersFade()
  el.addEventListener("scroll", updateStartersFade, { passive: true })
  const observer = new ResizeObserver(updateStartersFade)
  observer.observe(el)
  onCleanup(() => {
    el.removeEventListener("scroll", updateStartersFade)
    observer.disconnect()
  })
})
const starterPresets = scheduleTemplates

// Full-card skeleton overlay shown on the tile being created (matches CowSkeleton).
const skeletonUi = {
  base: "absolute inset-0 overflow-hidden animate-pulse",
  background: "bg-gray-300 dark:bg-gray-600/80",
  rounded: "rounded-xl",
}

watch(
  () => props.visible,
  async () => {
    visible.value = props.visible
    if (!visible.value) return

    // Push locally-created schedules first, then pull, so the refreshed list
    // reflects what was just uploaded. The pull used to run at setup instead,
    // which re-fetched a list the app layout had just fetched on every app
    // load, and left the list stale on every subsequent open.
    await uploadBatchSchedules()
    await retrieveSchedules()
  }
)

const closeScheduleModal = () => {
  if (props.activeSchedule) {
    visible.value = false
    emit("close")
  } else {
    toast.add({
      description: "Please select or create a schedule to continue.",
      icon: "i-bx-info-circle",
    })
  }
}

const openAllSchedules = () => {
  useGlobalEmit(appWideActions.newSchedulesList)
  emit("close")
}

const recentSchedules = computed(() => {
  return (
    currentState.value.schedules?.filter(
      (schedule) => schedule?.name?.trim().length > 0
    ) || []
  )
})

const createScheduleOnline = async (schedule: Schedule) => {
  const { createSchedule } = useSchedules()
  return createSchedule(schedule)
}

// Returns true (and surfaces the upgrade prompt) when the free-plan schedule
// limit has been reached, so callers should abort.
// Hoisted to setup scope: these read Nuxt state (the server-driven paywall
// switch), which must be resolved while the Nuxt context is guaranteed, not
// from inside a click handler.
const { isFreePlan, isPaywallEnabled } = useSubscription()
const { isGuest } = useGuestMode()

const isScheduleLimitReached = (): boolean => {
  // isPaywallEnabled is the app-wide kill switch, served by our own API and
  // defaulting to on — the schedule cap is not in ACTION_TIER_MAP, so unlike
  // the action gates it has to consult it directly.
  const scheduleCount = appStore.currentState.schedules.length

  // A guest keeps two services on the device; more is a reason to sign up.
  if (isGuest.value && scheduleCount >= GUEST_SCHEDULE_LIMIT) {
    useGlobalEmit(appWideActions.showGuestSignup, { reason: "more-schedules" })
    return true
  }

  if (isFreePlan.value && scheduleCount >= 5 && isPaywallEnabled.value) {
    useGlobalEmit("show-upgrade-modal")
    usePosthogCapture("UPGRADE_PROMPT_SHOWN", {
      feature: "Create Schedule",
      location: "schedule_modal",
      currentCount: scheduleCount,
      limit: 5,
    })
    useToast().add({
      icon: "i-heroicons-exclamation-triangle",
      title: "Schedule Limit Reached",
      description:
        "Free plan allows up to 5 schedules. Upgrade to create unlimited schedules.",
      color: "orange",
    })
    return true
  }
  return false
}

// Create an empty schedule and open it immediately.
const createBlankSchedule = async () => {
  if (creatingKey.value) return
  if (isScheduleLimitReached()) return

  creatingKey.value = "blank"
  try {
    const scheduleId = useObjectID()
    const schedule: Schedule = {
      _id: scheduleId,
      name: "Untitled schedule",
      authorId: authStore?.user?._id as string,
      editorIds: [],
      churchId: authStore?.user?.churchId as string,
      createdAt: new Date().toISOString(),
    }

    // Find all slides without a scheduleId and add the new scheduleId
    appStore.activeSlides.forEach((slide) => {
      if (!slide.scheduleId) {
        slide.scheduleId = scheduleId
      }
    })

    appStore.setActiveSchedule(schedule)
    useGlobalEmit(appWideActions.selectedSchedule, schedule)

    usePosthogCapture("SCHEDULE_CREATED", {
      scheduleName: schedule.name,
      hasSlides: appStore.activeSlides.length > 0,
    })
  } finally {
    creatingKey.value = ""
  }

  emit("close")
}

// Create a schedule from a starter template (with its themed slides) and open it.
const createFromTemplate = async (template: ScheduleTemplate) => {
  if (creatingKey.value) return
  if (isScheduleLimitReached()) return

  creatingKey.value = template.key
  try {
    const { createScheduleFromTemplate } = useScheduleTemplates()
    await createScheduleFromTemplate(template)
  } finally {
    creatingKey.value = ""
  }

  emit("close")
}

// Same rename path as the navbar's schedule switcher: update local state first,
// then persist (the API layer queues the request when offline).
const replaceScheduleLocally = (schedule: Schedule) => {
  if (schedule._id === appStore.currentState.activeSchedule?._id) {
    // Also refreshes the entry in currentState.schedules
    appStore.setActiveSchedule(schedule)
    return true
  }

  const updatedScheduleList = [...appStore.currentState.schedules]
  const index = updatedScheduleList.findIndex(
    (item) => item?._id === schedule._id
  )
  if (index === -1) return false

  updatedScheduleList.splice(index, 1, schedule)
  appStore.setSchedules(updatedScheduleList)
  return true
}

const renameSchedule = async (schedule: Schedule, name: string) => {
  const updatedSchedule: Schedule = {
    ...schedule,
    name,
    updatedAt: new Date().toISOString(),
  }

  if (!replaceScheduleLocally(updatedSchedule)) return

  const { updateSchedule } = useSchedules()
  const result = await updateSchedule(schedule._id, { name })
  if (result.status === "failed") {
    const currentSchedule = appStore.currentState.schedules.find(
      (item) => item?._id === schedule._id
    )
    // Do not overwrite a newer rename if this request resolves out of order.
    if (currentSchedule?.name === name) {
      replaceScheduleLocally(schedule)
    }
    return
  }

  usePosthogCapture("SCHEDULE_RENAMED", {
    scheduleId: schedule._id,
    scheduleName: name,
    persistence: result.status,
  })
}

const duplicateSchedule = async (schedule: Schedule) => {
  if (creatingKey.value) return
  if (isScheduleLimitReached()) return

  creatingKey.value = `duplicate-${schedule._id}`
  try {
    const { duplicateSchedule } = useScheduleTemplates()
    await duplicateSchedule(schedule)
  } finally {
    creatingKey.value = ""
  }

  emit("close")
}

const uploadBatchSchedules = async () => {
  const { batchUploadSchedules } = useSchedules()
  await batchUploadSchedules()
}

const retrieveSchedules = async () => {
  const { fetchSchedules } = useSchedules()
  await fetchSchedules()
}

const deleteScheduleOnline = async (scheduleId: string) => {
  const { deleteSchedule: deleteScheduleComposable } = useSchedules()
  await deleteScheduleComposable(scheduleId)
}

const deleteSchedule = (scheduleId: string) => {
  let updatedScheduleList: Schedule[] = [...appStore.currentState.schedules]
  updatedScheduleList = updatedScheduleList.filter(
    (sch) => sch?._id !== scheduleId
  )

  if (scheduleId === appStore.currentState.activeSchedule?._id) {
    appStore.setActiveSchedule(updatedScheduleList?.at(0)!!)
    useGlobalEmit(appWideActions.selectedSchedule, null)
  }
  appStore.setSchedules(updatedScheduleList)

  // TODO: network call to delete schedule on BE
  deleteScheduleOnline(scheduleId)
  useGlobalEmit(appWideActions.deleteScheduleSlides, scheduleId)

  emit("close")
}

</script>

<style scoped>
/* Mobile: templates sit in one swipeable row, so recent schedules stay in view. */
.starters-row {
  scrollbar-width: none;
}
.starters-row::-webkit-scrollbar {
  display: none;
}
.starters-row.fade-left,
.starters-row.fade-right {
  --fade-l: 0px;
  --fade-r: 0px;
  -webkit-mask-image: linear-gradient(
    to right,
    transparent,
    #000 var(--fade-l),
    #000 calc(100% - var(--fade-r)),
    transparent
  );
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 var(--fade-l),
    #000 calc(100% - var(--fade-r)),
    transparent
  );
}
.starters-row.fade-left {
  --fade-l: 40px;
}
.starters-row.fade-right {
  --fade-r: 40px;
}

.schedule-skeleton::after {
  content: "";
  position: absolute;
  inset: 0;
  transform: translateX(-100%);
  background: linear-gradient(
    90deg,
    transparent,
    rgba(255, 255, 255, 0.6),
    transparent
  );
  animation: schedule-skeleton-shimmer 1.3s ease-in-out infinite;
}

html.dark .schedule-skeleton::after {
  background: linear-gradient(
    90deg,
    transparent,
    rgba(255, 255, 255, 0.22),
    transparent
  );
}

@keyframes schedule-skeleton-shimmer {
  100% {
    transform: translateX(100%);
  }
}
</style>
