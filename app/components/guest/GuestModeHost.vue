<template>
  <div>
    <GuestSignupModal />

    <!-- First visit: a checklist that ticks itself off as they go. -->
    <Transition name="fade-sm">
      <div
        v-if="checklistOpen"
        class="fixed bottom-4 left-4 z-40 w-[320px] overflow-hidden rounded-2xl bg-white dark:bg-[#1b2233] shadow-[0_24px_48px_-12px_rgba(15,23,42,0.35)] dark:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.6)]"
      >
        <div class="flex items-center gap-3 px-4 pt-4">
          <UAvatar :src="guestUser?.avatar" :alt="guestUser?.fullname" size="md" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-[12px] text-gray-500 dark:text-[#9BA3B2]">
              Hi, {{ guestUser?.fullname }}
            </p>
            <h3 class="text-[15px] font-bold leading-tight text-slate-900 dark:text-white">
              {{ allDone ? "That's a whole service" : "Your Sunday is set up" }}
            </h3>
          </div>
          <button
            class="self-start text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            aria-label="Close"
            @click="closeChecklist"
          >
            <IconWrapper name="i-bx-x" size="5" />
          </button>
        </div>

        <div class="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-primary-500/15">
          <div
            class="h-full rounded-full bg-primary-500 transition-all duration-500"
            :style="{ width: `${(doneCount / steps.length) * 100}%` }"
          />
        </div>

        <ul class="space-y-1 px-2 py-3">
          <li
            v-for="step in steps"
            :key="step.key"
            class="flex items-start gap-2.5 rounded-xl px-2 py-1.5"
          >
            <span
              class="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full transition-colors"
              :class="step.done ? 'bg-primary-500 text-white' : 'ring-1 ring-inset ring-gray-300 dark:ring-[#3b4151]'"
            >
              <IconWrapper v-if="step.done" name="i-bx-check" size="3.5" />
            </span>
            <span class="min-w-0">
              <span
                class="block text-[13px] font-medium"
                :class="step.done ? 'text-gray-400 line-through dark:text-[#6e7787]' : 'text-slate-900 dark:text-white'"
              >
                {{ step.title }}
              </span>
              <span v-if="!step.done" class="block text-[12px] text-gray-500 dark:text-[#9BA3B2]">
                {{ step.hint }}
              </span>
            </span>
          </li>
        </ul>

        <div
          v-if="allDone"
          class="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 dark:border-white/[0.06]"
        >
          <p class="text-[12px] text-gray-500 dark:text-[#9BA3B2]">Keep it for Sunday.</p>
          <CowButton size="xs" @click="checklistCta">Get started for free</CowButton>
        </div>
      </div>
    </Transition>

    <!-- Welcome back, and ten slides built. -->
    <Transition name="fade-sm">
      <div
        v-if="card && !checklistOpen"
        class="fixed bottom-4 left-4 z-40 w-[320px] rounded-2xl bg-white dark:bg-[#1b2233] p-4 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.35)] dark:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.6)]"
      >
        <div class="flex items-start gap-3">
          <UAvatar :src="guestUser?.avatar" :alt="guestUser?.fullname" size="md" />
          <div class="min-w-0 flex-1">
            <h3 class="text-[15px] font-bold text-slate-900 dark:text-white">
              {{ card.title }}
            </h3>
            <p class="mt-1 text-[13px] text-gray-600 dark:text-[#cfd5e1]">
              {{ card.line }}
            </p>
          </div>
          <button
            class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            aria-label="Close"
            @click="closeCard"
          >
            <IconWrapper name="i-bx-x" size="5" />
          </button>
        </div>
        <div v-if="card.cta" class="mt-3 flex justify-end">
          <CowButton size="xs" @click="cardCta">Get started for free</CowButton>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"

/**
 * Everything guest mode adds to the operator window. Mounted only while the
 * person is a guest, so a signed-in operator loads none of it.
 *
 * Invitations to sign up appear at most once each and never block:
 * the first slide that reaches the screen, the tenth slide, and coming back
 * on a later day. Gates (library songs, Teams features, more schedules) open
 * GuestSignupModal directly.
 */

type Card = {
  key: string
  title: string
  line?: string
  cta?: boolean
}

const appStore = useAppStore()
const toast = useToast()
const { record, updateRecord, claimNudge, guestUser } = useGuestMode()

const card = ref<Card | null>(null)

const today = () => new Date().toISOString().slice(0, 10)

const askToSignUp = () =>
  useGlobalEmit(appWideActions.showGuestSignup, { reason: "nudge" })

const showNudge = (nudge: string) => {
  if (!claimNudge(nudge)) return false
  usePosthogCapture("GUEST_NUDGE_SHOWN", { nudge })
  return true
}

const closeCard = () => {
  card.value = null
}

// ── First-visit checklist ──────────────────────────────────────────────
const checklist = computed(() => record.value?.checklist || {})
const checklistOpen = computed(
  () => checklist.value.starterSlides !== undefined && !checklist.value.closed
)
const starterSlideCount = computed(() => checklist.value.starterSlides ?? 0)
const projectorOpened = computed(() => !!checklist.value.projector)
const wentLive = computed(() => !!checklist.value.live)
const tick = (patch: NonNullable<typeof record.value>["checklist"]) =>
  updateRecord({ checklist: { ...checklist.value, ...patch } })

const steps = computed(() => [
  {
    key: "projector",
    title: "Open the projector",
    hint: "Go Live, then Open live window. A second screen is best.",
    done: projectorOpened.value,
  },
  {
    key: "live",
    title: "Put a slide on screen",
    hint: "Double-click any slide in your schedule. The interlude is a good start.",
    done: wentLive.value,
  },
  {
    key: "add",
    title: "Make it yours",
    hint: "Add a song or a verse from the left panel.",
    done: appStore.activeSlides.length > starterSlideCount.value,
  },
])
const doneCount = computed(() => steps.value.filter((s) => s.done).length)
const allDone = computed(() => doneCount.value === steps.value.length)

watch(allDone, (done) => {
  if (done && checklistOpen.value) usePosthogCapture("GUEST_NUDGE_SHOWN", { nudge: "checklist-done" })
})

const closeChecklist = () => tick({ closed: true })

const checklistCta = () => {
  closeChecklist()
  askToSignUp()
}

const onLiveWindowOpened = () => {
  if (!projectorOpened.value) tick({ projector: true })
}
const emitter = useNuxtApp().$emitter as any
emitter.on(appWideActions.liveWindowOpened, onLiveWindowOpened)
onBeforeUnmount(() => emitter.off(appWideActions.liveWindowOpened, onLiveWindowOpened))

const cardCta = () => {
  closeCard()
  askToSignUp()
}

onMounted(() => {
  const lastVisit = record.value?.lastVisitDay
  const startedDay = record.value?.startedAt?.slice(0, 10)
  updateRecord({ lastVisitDay: today() })

  // Coming back on a later day: their work is still here.
  if (lastVisit && lastVisit !== today() && startedDay !== today()) {
    if (showNudge("welcome-back")) {
      const daysSinceStart = Math.max(
        1,
        Math.round((Date.now() - Date.parse(record.value!.startedAt)) / 86_400_000)
      )
      usePosthogCapture("GUEST_RETURNED", { daysSinceStart })
      const name = appStore.currentState.activeSchedule?.name || "Your schedule"
      card.value = {
        key: "welcome-back",
        title: "Welcome back",
        line: `${name} is still here. Save it to your church.`,
        cta: true,
      }
      return
    }
  }

  // First visit: a checklist for getting a slide on the screen. The starter
  // schedule may still be loading, so count its slides a moment later.
  if (claimNudge("first-hint")) {
    setTimeout(() => tick({ starterSlides: appStore.activeSlides.length }), 1500)
  }
})

// The first slide that reaches the screen.
let sentLiveThisSession = false
watch(
  () => appStore.currentState.liveSlideId,
  (liveSlideId) => {
    if (!liveSlideId) return
    if (!wentLive.value) tick({ live: true })
    if (!sentLiveThisSession) {
      sentLiveThisSession = true
      const slide = appStore.activeSlides.find((s) => s.id === liveSlideId)
      usePosthogCapture("GUEST_SLIDE_WENT_LIVE", { slideType: slide?.type })
    }
    // The checklist already celebrates this; no toast on top of it.
    if (checklistOpen.value || !showNudge("first-live")) return
    toast.add({
      icon: "i-bx-check-circle",
      title: "That's on your screen",
      description: "Get started for free to keep it for Sunday.",
      color: "primary",
      timeout: 8000,
      actions: [{ label: "Get started for free", click: askToSignUp }],
    })
  }
)

// Ten slides built: worth keeping.
watch(
  () => appStore.activeSlides.length,
  (count) => {
    if (count < 10 || !showNudge("ten-slides")) return
    card.value = {
      key: "ten-slides",
      title: `You've built ${count} slides`,
      line: "Save them to your church so they're ready on Sunday.",
      cta: true,
    }
  }
)
</script>
