<template>
  <div
    class="mobile-first-run rounded-2xl border border-white/80 bg-white p-4 shadow-[0_8px_30px_rgba(15,23,42,0.12)] dark:border-[#202838] dark:bg-[#171d2b]"
    role="dialog"
    aria-labelledby="mobile-first-run-title"
  >
    <!-- Progress: three dots for the three setup steps. -->
    <div class="mb-3 flex items-center justify-between">
      <div v-if="step !== 'done'" class="flex items-center gap-1.5" aria-hidden="true">
        <span
          v-for="(s, i) in SETUP_STEPS"
          :key="s"
          class="h-1.5 rounded-full transition-all"
          :class="
            i <= stepIndex
              ? 'w-5 bg-primary-500'
              : 'w-1.5 bg-gray-200 dark:bg-[#2a3242]'
          "
        />
      </div>
      <span v-else />
      <button
        type="button"
        class="text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-[#8b94a5] dark:hover:text-white"
        @click="close"
      >
        {{ step === "done" ? "Close" : "Not now" }}
      </button>
    </div>

    <!-- 1. NAME THE SCHEDULE -->
    <template v-if="step === 'schedule'">
      <h2 id="mobile-first-run-title" class="text-lg font-semibold leading-tight">
        Let's get Sunday ready
      </h2>
      <p class="mt-1 text-sm text-gray-500 dark:text-[#9aa3b2]">
        Three quick steps. Your slides will be waiting on the church laptop.
      </p>
      <form class="mt-3 flex flex-col gap-3" @submit.prevent="saveScheduleName">
        <CowInput v-model="scheduleName" label="Name this service" />
        <CowButton type="submit" block :loading="isSaving" :disabled="!scheduleName.trim()">
          Next
        </CowButton>
      </form>
    </template>

    <!-- 2. ADD A SONG / 3. ADD A SCRIPTURE -->
    <template v-else-if="step === 'song' || step === 'scripture'">
      <h2 id="mobile-first-run-title" class="text-lg font-semibold leading-tight">
        {{ step === "song" ? "Add a worship song" : "Add a scripture" }}
      </h2>
      <p class="mt-1 text-sm text-gray-500 dark:text-[#9aa3b2]">
        {{
          step === "song"
            ? "Search by title or a line you remember. We'll split it into slides."
            : "Type a reference like John 3:16. It becomes slides, verse by verse."
        }}
      </p>
      <div class="mt-3 flex flex-col gap-2">
        <CowButton block @click="startAdding">
          <template #leading>
            <IconWrapper
              :name="step === 'song' ? 'i-bx-music' : 'i-bx-bible'"
              size="4"
            />
          </template>
          {{ step === "song" ? "Find a song" : "Pick a passage" }}
        </CowButton>
        <button
          type="button"
          class="min-h-[40px] text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-[#8b94a5] dark:hover:text-white"
          @click="skip"
        >
          Skip for now
        </button>
      </div>
    </template>

    <!-- 4. HAND OFF TO THE LAPTOP -->
    <template v-else>
      <h2 id="mobile-first-run-title" class="text-lg font-semibold leading-tight">
        {{ unsyncedSlides ? "Almost ready" : "Sunday's ready" }}
      </h2>
      <p class="mt-1 text-sm text-gray-500 dark:text-[#9aa3b2]">
        <template v-if="unsyncedSlides && !online">
          Your slides are on this phone for now. They'll head to the laptop as
          soon as you're back online.
        </template>
        <template v-else-if="unsyncedSlides">
          Saving your slides so the laptop gets them. One moment.
        </template>
        <template v-else-if="emailRateLimited">
          We've already emailed you the link today, so it's in your inbox. Or
          copy it below.
        </template>
        <template v-else-if="emailSent">
          Sent to <span class="font-medium text-gray-900 dark:text-white">{{ userEmail }}</span>.
          Open it on the church laptop and your slides are right there.
        </template>
        <template v-else>
          Open it on the church laptop and present from there. We'll send you the
          link.
        </template>
      </p>
      <div class="mt-3 flex flex-col gap-2">
        <CowButton
          block
          :loading="isEmailing"
          :disabled="emailSent || emailRateLimited || !schedule || !!unsyncedSlides"
          @click="schedule && emailLink(schedule)"
        >
          <template #leading>
            <IconWrapper :name="emailSent ? 'i-bx-check' : 'i-bx-envelope'" size="4" />
          </template>
          {{ emailSent ? "Check your inbox" : "Email me the link" }}
        </CowButton>
        <CowButton
          variant="secondary"
          block
          :disabled="!schedule || !!unsyncedSlides"
          @click="schedule && copyLink(schedule)"
        >
          <template #leading>
            <IconWrapper :name="isCopied ? 'i-bx-check' : 'i-bx-link'" size="4" />
          </template>
          {{ isCopied ? "Copied" : "Copy link" }}
        </CowButton>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * First run on a phone: name the service, add a song, add a scripture, then
 * send it to the church laptop. Shown on /mobile to a new signup, over the
 * slide grid and only while no tab is open, so the song and Bible panels it
 * opens are the real ones and nothing is a demo.
 *
 * Progress lives in localStorage so a reload, or a detour into the library,
 * resumes at the same step. Closing it, or reaching the end and closing, marks
 * it done for this device.
 */
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { useOnline } from "@vueuse/core"
import { appWideActions, slideTypes } from "~/utils/constants"

type Step = "schedule" | "song" | "scripture" | "done"
const SETUP_STEPS: Step[] = ["schedule", "song", "scripture"]

const emit = defineEmits<{
  /** Open a Quick Actions panel (the route owns the tabs). */
  (e: "open-action", action: string, payload?: unknown): void
  (e: "finish"): void
}>()

const appStore = useAppStore()
const authStore = useAuthStore()
const schedule = computed(() => appStore.currentState.activeSchedule || null)
const slideCount = computed(() => appStore.currentState.activeSlides?.length || 0)

const progress = useMobileFirstRunProgress()
const step = computed(() => progress.value.step)
const stepIndex = computed(() => SETUP_STEPS.indexOf(step.value))

const {
  copyLink,
  emailLink,
  isEmailing,
  emailSent,
  emailRateLimited,
  isCopied,
  userEmail,
} = useLaptopHandoff()

if (!progress.value.shown) {
  progress.value = { ...progress.value, shown: true }
  usePosthogCapture("MOBILE_FIRST_RUN_SHOWN", {})
}

const goTo = (next: Step) => {
  progress.value = { ...progress.value, step: next, startedAdding: false }
  if (next === "done") {
    usePosthogCapture("MOBILE_FIRST_RUN_COMPLETED", {
      slideCount: slideCount.value,
    })
  }
}
const nextStep = (): Step =>
  SETUP_STEPS[stepIndex.value + 1] || "done"

// 1. Name the service. Renames the schedule they already have, or makes one.
const scheduleName = ref(
  schedule.value?.name && schedule.value.name !== "Untitled schedule"
    ? schedule.value.name
    : "This Sunday"
)
const isSaving = ref(false)
const saveScheduleName = async () => {
  const name = scheduleName.value.trim()
  if (!name || isSaving.value) return
  isSaving.value = true
  try {
    const { createSchedule, updateSchedule } = useSchedules()
    const current = schedule.value
    if (!current) {
      const created = await createSchedule({
        _id: useObjectID(),
        name,
        authorId: authStore.user?._id as string,
        editorIds: [],
        churchId: authStore.user?.churchId as string,
        createdAt: new Date().toISOString(),
      })
      if (!created) return
      useGlobalEmit(appWideActions.selectedSchedule, created)
    } else if (current.name !== name) {
      appStore.setActiveSchedule({
        ...current,
        name,
        updatedAt: new Date().toISOString(),
      })
      const result = await updateSchedule(current._id, { name })
      if (result.status === "failed") {
        // updateSchedule has already said why. Put the old name back, unless a
        // newer rename has landed meanwhile, and stay on this step so the
        // laptop and the email never get a name the phone only pretended to save.
        if (
          appStore.currentState.activeSchedule?._id === current._id &&
          appStore.currentState.activeSchedule?.name === name
        ) {
          appStore.setActiveSchedule(current)
        }
        return
      }
    }
    usePosthogCapture("MOBILE_FIRST_RUN_STEP_COMPLETED", { step: "schedule" })
    goTo(nextStep())
  } finally {
    isSaving.value = false
  }
}

// 2 and 3. Open the real panel, then move on once the slide it made is saved.
// "Saved" means it has its server `_id`: a library song only gets one after
// its claim succeeds (a refused claim drops the preview slide again), and a
// slide still uploading is not done yet. It also has to be new since they
// left, on the schedule they were setting up, made by this user, and of the
// step's type, so a teammate's slide arriving meanwhile doesn't count.
const STEP_TYPES: Partial<Record<Step, string[]>> = {
  song: [slideTypes.song, slideTypes.songSetlist],
  scripture: [slideTypes.bible],
}

const startAdding = () => {
  progress.value = {
    ...progress.value,
    startedAdding: true,
    scheduleId: schedule.value?._id || "",
    slideIdsBefore: (appStore.currentState.activeSlides || []).map((s) => s.id),
  }
  if (step.value === "song") {
    emit("open-action", appWideActions.newSongSearch, "")
  } else {
    emit("open-action", appWideActions.newBible, "")
  }
}

const confirmedStepSlide = computed(() => {
  const { startedAdding, scheduleId, slideIdsBefore } = progress.value
  const types = STEP_TYPES[step.value]
  if (!startedAdding || !types || !scheduleId) return null
  const before = new Set(slideIdsBefore)
  return (
    (appStore.currentState.activeSlides || []).find(
      (slide) =>
        !before.has(slide.id) &&
        slide.scheduleId === scheduleId &&
        types.includes(slide.type) &&
        !!slide._id &&
        !slide.pendingUpload &&
        (!slide.userId || slide.userId === authStore.user?._id)
    ) || null
  )
})

watch(
  confirmedStepSlide,
  (slide) => {
    if (!slide) return
    usePosthogCapture("MOBILE_FIRST_RUN_STEP_COMPLETED", { step: step.value })
    goTo(nextStep())
  },
  { immediate: true }
)

// The handoff promises the slides are on the laptop, so it waits until every
// slide on this schedule has reached the server. Until then the buttons say
// so instead of sending a link to an empty schedule.
const unsyncedSlides = computed(
  () =>
    (appStore.currentState.activeSlides || []).filter(
      (slide) =>
        slide.scheduleId === schedule.value?._id &&
        (!slide._id || slide.pendingUpload?.state === "uploading")
    ).length
)
const online = useOnline()

const skip = () => {
  usePosthogCapture("MOBILE_FIRST_RUN_SKIPPED", { step: step.value })
  goTo(nextStep())
}

const close = () => {
  if (step.value !== "done") {
    usePosthogCapture("MOBILE_FIRST_RUN_SKIPPED", { step: step.value, closed: true })
  }
  progress.value = { ...progress.value, finished: true }
  emit("finish")
}
</script>

<style scoped>
.mobile-first-run {
  cursor: default;
}
</style>
