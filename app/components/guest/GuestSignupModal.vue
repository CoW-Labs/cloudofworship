<template>
  <CowModal
    v-model="visible"
    :ui="{
      width: 'sm:max-w-[460px]',
      background: '',
      ring: '',
      shadow: '',
      rounded: 'rounded-2xl',
      padding: 'p-0',
      overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
    }"
    @close="answer('later')"
  >
    <div
      class="rounded-2xl bg-white dark:bg-[#1b2233] shadow-[0_24px_48px_-12px_rgba(15,23,42,0.35)] dark:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.6)]"
    >
      <div class="flex items-center gap-2 pt-3.5 pb-3 pl-5 pr-4">
        <IconWrapper name="i-bx-cloud-upload" size="4" class="text-primary-500" />
        <span class="text-[15px] font-medium text-gray-700 dark:text-[#e8ebf2]">
          Save it for Sunday
        </span>
      </div>

      <div class="mx-3 mb-3 p-5 rounded-[14px] bg-[#f1f3f6] dark:bg-[#232b3d]">
        <h2
          class="text-[20px] font-bold leading-[1.25] tracking-[-0.01em] text-slate-900 dark:text-white"
        >
          {{ copy.title }}
        </h2>
        <p class="mt-2 text-[14px] leading-[1.55] text-gray-600 dark:text-[#cfd5e1]">
          {{ copy.line }}
        </p>

        <div class="flex flex-nowrap items-center justify-end gap-2.5 mt-6">
          <CowButton variant="secondary" @click="answer('login')">
            I have an account
          </CowButton>
          <CowButton @click="answer('signup')">Get started for free</CowButton>
        </div>
      </div>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import type { Emitter } from "mitt"

/**
 * The one sign-up ask in guest mode. Every gate a guest reaches (the upgrade
 * modal, a library song, a feature that needs a church) opens this with a
 * reason, so the line can say what signing up gets them right now.
 */
export type GuestSignupReason =
  | "save"
  | "more-schedules"
  | "library-song"
  | "team"
  | "phone-remote"
  | "livestream"
  | "teams-feature"
  | "cloud-media"
  | "share"
  | "transcription"
  | "nudge"

export type GuestSignupRequest = {
  reason: GuestSignupReason
  /** A library song to add once they're signed in. */
  songId?: string
  /** The Teams action that was gated, for analytics. */
  feature?: string
}

const COPY: Record<GuestSignupReason, { title: string; line: string }> = {
  save: {
    title: "Don't leave it to chance",
    line: "This only lives on this computer for now. Sign up and it's safe by Sunday, wherever you open it.",
  },
  "more-schedules": {
    title: "Two services already? Busy church",
    line: "Sign up for as many schedules as your calendar can handle. These two come with you.",
  },
  "library-song": {
    title: "Good choice",
    line: "Sign up and this song drops straight into your schedule, lyrics and all.",
  },
  team: {
    title: "Many hands, light work",
    line: "Sign up to invite your media team onto the same schedule.",
  },
  "phone-remote": {
    title: "Your phone wants in",
    line: "Sign up to run this screen from your pocket, from anywhere in the room.",
  },
  livestream: {
    title: "Ready for the folks at home?",
    line: "Sign up to send your slides to your livestream.",
  },
  "teams-feature": {
    title: "Good eye",
    line: "This one needs an account. Sign up and try it with your church. Your work comes with you.",
  },
  "cloud-media": {
    title: "Keep your media close",
    line: "Sign up to back up your images and videos, so they're there on any computer.",
  },
  share: {
    title: "Pass it along",
    line: "Sign up to open this on another computer or send it to your team.",
  },
  transcription: {
    title: "We're all ears, just not yet",
    line: "Sign up and the mic listens to the sermon for you, and the Bible verses show up on screen as the pastor says them.",
  },
  nudge: {
    title: "Don't leave it to chance",
    line: "This only lives on this computer for now. Sign up and it's safe by Sunday, wherever you open it.",
  },
}

const emitter = useNuxtApp().$emitter as Emitter<any>
const { updateRecord } = useGuestMode()
const appStore = useAppStore()

const visible = ref(false)
const request = ref<GuestSignupRequest>({ reason: "save" })
const answered = ref(false)
const copy = computed(() => COPY[request.value.reason] || COPY.save)

const open = (data?: GuestSignupRequest) => {
  request.value = data?.reason ? data : { reason: "save" }
  answered.value = false
  visible.value = true
  usePosthogCapture("GUEST_SIGNUP_PROMPT_SHOWN", {
    reason: request.value.reason,
    feature: request.value.feature,
  })
}

const answer = (choice: "signup" | "login" | "later") => {
  if (answered.value) return
  answered.value = true
  usePosthogCapture("GUEST_SIGNUP_PROMPT_ANSWERED", {
    reason: request.value.reason,
    choice,
  })
  visible.value = false
  if (choice === "later") return
  if (request.value.songId) {
    updateRecord({
      heldSongId: request.value.songId,
      heldSongScheduleId: appStore.currentState.activeSchedule?._id,
      heldSongSlideId: useObjectID(),
    })
  }
  navigateTo(choice === "signup" ? "/signup?from=guest" : "/login?from=guest")
}

onMounted(() => emitter.on(appWideActions.showGuestSignup, open))
onBeforeUnmount(() => emitter.off(appWideActions.showGuestSignup, open))
</script>
