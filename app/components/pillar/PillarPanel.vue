<template>
  <div v-if="enabled && scheduleId">
    <!-- On /mobile the action bar owns the bottom of the screen, so Pillar is a
         slot in that bar instead of a button floating over it. -->
    <button
      v-if="!onMobileRoute"
      type="button"
      class="pillar-launcher fixed z-40 inline-flex min-h-11 items-center gap-2 rounded-full py-1 pl-1.5 pr-4 text-sm font-semibold"
      aria-haspopup="dialog"
      aria-label="Need help? Open Pillar"
      @click="openPanel('launcher')"
    >
      <span class="pillar-launcher-mascot" aria-hidden="true">
        <img :src="mascot" width="30" height="30" alt="" />
      </span>
      Need help?
    </button>

    <USlideover
      v-model="open"
      aria-label="Pillar"
      @after-leave="openSchedulePicker"
      :ui="{ width: 'w-screen max-w-full sm:max-w-[35rem]', background: 'bg-[var(--ds-surface)] dark:bg-[var(--ds-surface)]', rounded: 'sm:rounded-l-[var(--ds-radius-card-lg)]', base: 'relative flex w-full flex-col overflow-hidden focus:outline-none' }"
    >
      <div class="pillar-panel flex h-full min-h-0 flex-col">
        <header class="pillar-header flex shrink-0 items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="pillar-avatar size-10">
              <img :src="entries.length || applyProgress ? greetingMascot : mascot" width="33" height="33" alt="" />
            </span>
            <div class="min-w-0">
              <h2 class="text-base font-semibold leading-tight">Pillar</h2>
              <button type="button" class="flex max-w-full items-center gap-1 text-left text-xs text-[var(--ds-ink-muted)] hover:text-[var(--ds-brand-text)]" aria-label="Change schedule" @click="changeSchedule">
                <span class="truncate">{{ scheduleName }}</span>
                <UIcon name="i-ph-caret-down" class="size-3 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <button
              v-if="canSpeak"
              type="button"
              class="pillar-quiet size-10"
              :aria-label="readAloud ? 'Stop reading replies aloud' : 'Read replies aloud'"
              :aria-pressed="readAloud"
              :title="readAloud ? 'Reading replies aloud' : 'Read replies aloud'"
              @click="toggleReadAloud"
            >
              <UIcon :name="readAloud ? 'i-ph-speaker-high' : 'i-ph-speaker-slash'" class="size-[18px]" aria-hidden="true" />
            </button>
            <CowButton variant="secondary" size="xs" class="max-sm:size-10 max-sm:justify-center max-sm:!p-0" aria-label="New chat" :disabled="busy || starting || !entries.length" @click="newChat">
              <UIcon name="i-ph-plus" class="size-4" aria-hidden="true" />
              <span class="max-sm:hidden">New chat</span>
            </CowButton>
            <button type="button" class="pillar-quiet size-10" aria-label="Close Pillar" @click="open = false">
              <UIcon name="i-ph-x" class="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="relative min-h-0 flex-1">
          <div ref="scroller" class="pillar-scroller h-full overflow-y-auto overscroll-contain" @scroll.passive="updateScrollPosition">
            <div v-if="!entries.length && !applyProgress" class="pillar-welcome mx-auto flex min-h-full w-full max-w-[30rem] flex-col justify-center">
              <div class="mx-auto text-center">
                <div class="pillar-portrait mx-auto grid place-items-center">
                  <img :src="greetingMascot" width="136" height="136" alt="Pillar, a lavender column with a cloud emblem" />
                </div>
                <h3 :key="greetingCount" class="pillar-greeting mt-3">
                  <span class="sr-only">{{ greeting }}</span>
                  <span aria-hidden="true">
                    <span v-for="(word, wordIndex) in greeting.split(' ')" :key="wordIndex" class="pillar-word" :style="{ '--i': wordIndex }">{{ word }}</span>
                  </span>
                </h3>
                <p class="pillar-rise mx-auto mt-2 max-w-[30ch] text-sm leading-relaxed text-[var(--ds-ink-muted)]" style="--i: 0">
                  A Pillar of cloud to guide the way, and a little help with your service.
                </p>
              </div>
              <div class="mt-6 flex flex-wrap justify-center gap-2">
                <button
                  v-for="(suggestion, suggestionIndex) in suggestions"
                  :key="suggestion.title"
                  type="button"
                  class="pillar-suggestion pillar-rise inline-flex min-h-11 items-center gap-2 py-1 pl-1 pr-3 text-left"
                  :style="{ '--i': suggestionIndex + 1 }"
                  @click="useSuggestion(suggestion.prompt, suggestion.attach)"
                >
                  <span class="pillar-suggestion-icon" :class="suggestion.color">
                    <UIcon :name="suggestion.icon" class="size-[18px]" aria-hidden="true" />
                  </span>
                  <span class="text-[13px] font-semibold">{{ suggestion.title }}</span>
                </button>
              </div>
            </div>

            <div
              v-else
              ref="transcript"
              class="pillar-transcript mx-auto max-w-[34rem] space-y-4"
              role="log"
              aria-label="Conversation with Pillar"
              aria-relevant="additions"
            >
              <template v-for="(entry, index) in entries" :key="index">
                <div
                  v-if="entry.type === 'message' && entry.role === 'user'"
                  class="pillar-entry pillar-mine relative flex justify-end"
                  :class="{ 'pillar-flown': flown.has(index) }"
                >
                  <div
                    class="pillar-user max-w-[88%] bg-neutral-100 dark:bg-[var(--ds-brand-soft)] px-4 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]"
                    :class="{ 'opacity-0': flyingIndex === index }"
                    :data-user-bubble="index"
                  >
                    <span class="sr-only">You</span>
                    <p v-if="entry.text" class="whitespace-pre-wrap">{{ entry.text }}</p>
                    <p v-if="entry.attachments" class="flex items-center gap-1.5 text-xs text-[var(--ds-ink-muted)]" :class="{ 'mt-1.5': entry.text }">
                      <UIcon name="i-ph-paperclip" class="size-4 shrink-0" aria-hidden="true" />
                      {{ entry.attachments }} pasted {{ entry.attachments === 1 ? "text" : "texts" }}
                    </p>
                    <p v-if="entry.photos" class="flex items-center gap-1.5 text-xs text-[var(--ds-ink-muted)]" :class="{ 'mt-1.5': entry.text || entry.attachments }">
                      <UIcon name="i-ph-image" class="size-4 shrink-0" aria-hidden="true" />
                      {{ entry.photos }} {{ entry.photos === 1 ? "photo" : "photos" }} of notes
                    </p>
                  </div>
                  <!-- A quiet beat between sending and Pillar starting to type. It sits
                       in the gap under the bubble, so it never moves the transcript. -->
                  <Transition name="pillar-ack">
                    <p
                      v-if="ackIndex === index"
                      class="absolute right-1 top-full mt-0.5 whitespace-nowrap text-xs text-[var(--ds-ink-muted)]"
                      aria-hidden="true"
                    >
                      Read {{ readAt }}
                    </p>
                  </Transition>
                </div>

                <div v-else-if="entry.type === 'message'" class="pillar-entry pillar-theirs flex items-start gap-2.5">
                  <span class="pillar-avatar size-8" :class="{ invisible: !showAvatar(index) }">
                    <img :src="mascot" width="27" height="27" alt="" />
                  </span>
                  <div class="min-w-0 pt-1">
                    <p class="text-xs font-semibold">Pillar</p>
                    <PillarReply :entry="entry" />
                  </div>
                </div>

                <div v-else-if="entry.type === 'activity'" class="pillar-entry pillar-theirs flex items-start gap-2.5">
                  <span class="pillar-avatar size-8" :class="{ invisible: !showAvatar(index) }">
                    <img :src="mascot" width="27" height="27" alt="Pillar" />
                  </span>
                  <PillarActivity :steps="entry.steps" :running="streaming && index === entries.length - 1 && !notice" />
                </div>

                <div v-else-if="entry.type === 'ask'" class="pillar-entry pillar-theirs flex items-start gap-2.5">
                  <span class="pillar-avatar size-8" :class="{ invisible: !showAvatar(index) }">
                    <img :src="mascot" width="27" height="27" alt="Pillar" />
                  </span>
                <section class="min-w-0 flex-1 space-y-3 rounded-[var(--ds-radius-card)] bg-[var(--ds-brand-soft)] p-3.5 dark:bg-[var(--ds-night-card)]">
                  <div class="flex items-center gap-2 text-xs font-semibold text-[var(--ds-ink-muted)]">
                    <UIcon name="i-ph-question" class="size-[18px]" aria-hidden="true" />
                    {{ ask?.askId === entry.ask.askId ? "Pillar needs a detail" : "Pillar’s question" }}
                  </div>
                  <fieldset v-for="question in entry.ask.questions" :key="question.id" :disabled="busy || starting">
                    <legend class="text-sm font-medium [overflow-wrap:anywhere]">{{ question.question }}</legend>
                    <div v-if="ask?.askId === entry.ask.askId" class="mt-2 overflow-hidden rounded-xl bg-[var(--ds-surface)]">
                      <ActionCard
                        v-for="option in question.options"
                        :key="option.id"
                        :action="{ name: option.label, desc: '', icon: 'i-ph-check-circle', action: '' }"
                        :icon-override="question.kind === 'duplicate' || /song|version/i.test(question.question) ? SongsIcon : undefined"
                        :selected="choices[question.id] === option.id"
                        :class="{ 'bg-primary-100 dark:bg-[var(--ds-brand-soft)]': choices[question.id] === option.id }"
                        compact
                        @select="choices[question.id] = option.id"
                      >
                        <template v-if="choices[question.id] === option.id" #actions>
                          <UIcon name="i-ph-check" class="pillar-pop-in size-4 text-primary-700 dark:text-[var(--ds-brand-text)]" aria-hidden="true" />
                        </template>
                      </ActionCard>
                    </div>
                  </fieldset>
                  <button
                    v-if="ask?.askId === entry.ask.askId"
                    type="button"
                    class="pillar-press min-h-10 rounded-full bg-[var(--ds-brand)] px-4 text-sm font-semibold text-[var(--ds-ink-on-brand)] hover:enabled:bg-[var(--ds-brand-hover)] disabled:bg-neutral-200 disabled:text-neutral-600 dark:disabled:bg-[var(--ds-surface-raised)] dark:disabled:text-[var(--ds-ink-muted)]"
                    :disabled="!allAnswered || busy || starting"
                    @click="sendAnswer"
                  >
                    Send answer
                  </button>
                </section>
                </div>

                <div v-else-if="entry.type === 'preview'" class="pillar-entry pillar-theirs flex items-start gap-2.5">
                  <span class="pillar-avatar size-8" :class="{ invisible: !showAvatar(index) }">
                    <img :src="mascot" width="27" height="27" alt="" />
                  </span>
                  <div class="min-w-0 flex-1">
                  <PillarDraft
                    :preview="entry.preview"
                    :active="entry.preview === preview"
                    :applied="entry.applied"
                    :disabled="busy || starting"
                    @apply="applyChanges"
                  />
                  </div>
                </div>
              </template>

              <div
                v-if="applyProgress || showTyping"
                class="pillar-theirs flex items-start gap-2.5"
              >
                <span class="pillar-avatar size-8">
                  <img :src="mascot" width="27" height="27" alt="Pillar" />
                </span>
                <p v-if="applyProgress" class="flex min-h-8 items-center gap-2 text-xs text-[var(--ds-ink-muted)]" role="status">
                  <UIcon name="i-ph-spinner-gap" class="size-4 shrink-0 text-[var(--ds-brand-text)] motion-safe:animate-spin" aria-hidden="true" />
                  {{ applyProgress }}
                </p>
                <div v-else class="pillar-typing pillar-typing-in" role="status">
                  <!-- Second stage: a long wait gets a small bubble, so it reads as still writing. -->
                  <Transition name="pillar-typing-icon">
                    <UIcon v-if="typingLong" name="i-ph-chat-circle" class="pillar-typing-icon" aria-hidden="true" />
                  </Transition>
                  <span
                    v-for="dot in 3"
                    :key="dot"
                    class="pillar-typing-dot"
                    :style="{ animationDelay: `${(dot - 1) * 120}ms` }"
                    aria-hidden="true"
                  ></span>
                  <span class="sr-only">Waiting for Pillar</span>
                </div>
              </div>
            </div>
          </div>

          <Transition name="pillar-float">
            <button v-if="showJump" type="button" class="pillar-jump pillar-quiet absolute bottom-3 right-5 size-10" aria-label="Jump to latest message" @click="jumpToLatest">
              <UIcon name="i-ph-arrow-down" class="size-[18px]" aria-hidden="true" />
            </button>
          </Transition>
        </div>

        <footer class="pillar-footer shrink-0">
          <Transition name="pillar-drop">
          <div v-if="notice" class="pillar-notice mb-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-xs" role="alert">
            <UIcon name="i-ph-warning-circle" class="size-4 shrink-0" aria-hidden="true" />
            <p class="flex-1">{{ notice }}</p>
            <button v-if="needsUpgrade" type="button" class="shrink-0 font-semibold underline underline-offset-2" @click="showUpgrade">See plans</button>
            <button v-else-if="!chatId && !starting" type="button" class="shrink-0 font-semibold underline underline-offset-2" @click="connect">Try again</button>
          </div>
          </Transition>
          <form class="pillar-composer" @submit.prevent="sendMessage">
            <TransitionGroup v-if="attachments.length" tag="div" name="pillar-chip" class="flex flex-wrap gap-1.5 px-2 pt-2">
              <span v-for="(attachment, index) in attachments" :key="index" class="pillar-attachment flex items-center gap-1 rounded-full pl-2 text-xs">
                <UIcon name="i-ph-paperclip" class="size-3.5 shrink-0" aria-hidden="true" />
                Pasted text {{ index + 1 }} ({{ attachment.length.toLocaleString() }})
                <button type="button" class="pillar-quiet size-7" :aria-label="'Remove pasted text ' + (index + 1)" @click="attachments.splice(index, 1)">
                  <UIcon name="i-ph-x" class="size-3.5" aria-hidden="true" />
                </button>
              </span>
            </TransitionGroup>
            <TransitionGroup v-if="photos.length" tag="div" name="pillar-chip" class="flex flex-wrap gap-1.5 px-2 pt-2">
              <span v-for="(photo, index) in photos" :key="photo.preview" class="pillar-attachment flex items-center gap-1 rounded-full pl-1 text-xs">
                <img :src="photo.preview" alt="" class="size-6 rounded-full object-cover" />
                Page {{ index + 1 }}
                <button type="button" class="pillar-quiet size-7" :aria-label="'Remove page ' + (index + 1)" @click="removePhoto(index)">
                  <UIcon name="i-ph-x" class="size-3.5" aria-hidden="true" />
                </button>
              </span>
            </TransitionGroup>
            <div class="relative">
            <textarea
              ref="composer"
              v-model="draft"
              rows="1"
              :maxlength="MAX_MESSAGE_CHARS"
              class="pillar-input"
              aria-label="Message Pillar"
              @focus="composerFocused = true"
              @blur="composerFocused = false"
              @paste="onPaste"
              @keydown.enter="onEnter"
            />
            <Transition name="pillar-placeholder-fade" type="transition">
              <span v-if="!draft && !composerFocused" :key="suggestionIndex" class="pillar-placeholder" aria-hidden="true">
                Try “{{ composerSuggestions[suggestionIndex] }}”
              </span>
            </Transition>
            </div>
            <div class="flex min-h-10 items-center justify-between px-2 pb-2">
              <input ref="photoInput" type="file" accept="image/*" multiple class="hidden" @change="onPhotosPicked" />
              <button
                type="button"
                class="pillar-quiet flex h-10 items-center gap-1.5 rounded-full px-2.5 text-xs"
                :disabled="!chatId || busy || preparingPhotos || photos.length >= MAX_PHOTOS"
                aria-label="Add photos of notes"
                title="Add photos of notes to turn into slides"
                @click="photoInput?.click()"
              >
                <UIcon :name="preparingPhotos ? 'i-ph-spinner-gap' : 'i-ph-camera'" class="size-5" :class="{ 'animate-spin': preparingPhotos }" aria-hidden="true" />
                <span class="max-sm:sr-only">Notes</span>
              </button>
              <button
                v-if="dictation.supported"
                type="button"
                class="pillar-quiet mr-auto grid size-10 place-items-center rounded-full"
                :class="{ 'text-[var(--ds-coral)]': dictation.listening.value }"
                :disabled="!chatId || busy || dictation.transcribing.value"
                :aria-label="dictation.listening.value ? 'Stop speaking' : 'Speak to Pillar'"
                :aria-pressed="dictation.listening.value"
                @click="toggleDictation"
              >
                <UIcon
                  :name="dictation.transcribing.value ? 'i-ph-spinner-gap' : dictation.listening.value ? 'i-ph-microphone-fill' : 'i-ph-microphone'"
                  class="size-5"
                  :class="{ 'animate-pulse': dictation.listening.value, 'animate-spin': dictation.transcribing.value }"
                  aria-hidden="true"
                />
              </button>
              <CowButton type="submit" size="sm" flat class="pillar-send !size-10 !min-w-0 shrink-0 !p-0" aria-label="Send message" :disabled="!canSend">
                <UIcon name="i-ph-arrow-up" class="size-5" aria-hidden="true" />
              </CowButton>
            </div>
          </form>
        </footer>
      </div>
    </USlideover>
  </div>
</template>

<script setup lang="ts">
import { usePreferredReducedMotion, useResizeObserver } from "@vueuse/core"
import type { Emitter } from "mitt"
import { computed, nextTick, onScopeDispose, ref, watch } from "vue"
import { usePillar } from "~/composables/usePillar"
import { usePillarDictation } from "~/composables/usePillarDictation"
import { useAppStore } from "~/store/app"
import imageCompression from "browser-image-compression"
import { joinDictation, MAX_PHOTOS, photoFromDataUrl, speakableText, splitPaste, type PillarPhoto } from "~/utils/pillar"
import { appWideActions } from "~/utils/constants"
import PillarActivity from "./PillarActivity.vue"
import PillarDraft from "./PillarDraft.vue"
import PillarReply from "./PillarReply.vue"
import ActionCard from "~/components/utils/ActionCard.vue"
import SongsIcon from "~/components/svgs/SongsIcon.vue"

const MAX_MESSAGE_CHARS = 2000
const MAX_ATTACHMENTS = 3
const mascot = "/images/pillar-mascot.svg"
const mascotAnimations = ["greeting", "idle", "thinking", "celebrate"] as const
const greetings = [
  "Let’s prepare together.",
  "What are we planning?",
  "What’s on the schedule?",
  "What shall we prepare?",
  "Let’s put it together.",
  "How can I help?",
  "Let’s plan your service.",
  "What can we work on?",
  "Where shall we begin?",
]
const suggestions = [
  { title: "Add a song", prompt: "Add Way Maker after the welcome", icon: "i-ph-music-notes-fill", color: "pillar-suggestion-songs", attach: false },
  { title: "Paste song lyrics", prompt: "Create a song from these lyrics", icon: "i-ph-clipboard-text-fill", color: "pillar-suggestion-lyrics", attach: true },
  { title: "Build a service", prompt: "Build Sunday after the welcome: 2 praise songs, 1 worship song, Psalm 23, then the sermon, with interludes", icon: "i-ph-list-plus-fill", color: "pillar-suggestion-songs", attach: false },
  { title: "Ask how to", prompt: "How do I go live?", icon: "i-ph-question-fill", color: "pillar-suggestion-lyrics", attach: false },
]
const composerSuggestions = [
  "Add Way Maker after the welcome",
  "Add a song to the end of the service",
  "Create a song from my lyrics",
  "Add Psalm 23 after the sermon",
  "Replace songs we sang in the last 3 weeks",
  "Add a 5-minute countdown at the start",
  "How do I go live?",
]

const appStore = useAppStore()
// The flag controls discovery. The API checks whether this church may use Pillar.
const { isEnabled: enabled } = useFeatureFlags("pillar")
const schedule = computed(() => appStore.currentState.activeSchedule)
const scheduleId = computed(() => schedule.value?._id)
const scheduleName = computed(() => schedule.value?.name || "Current schedule")
// Reading replies aloud, with the device's own voice. Remembered per device;
// storage may be unavailable, which just means it starts off.
const READ_ALOUD_KEY = "pillar:read-aloud"
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window
const readAloud = ref(false)
try {
  readAloud.value = canSpeak && localStorage.getItem(READ_ALOUD_KEY) === "on"
} catch {
  // No storage: stays off.
}
const speak = (text: string) => {
  if (!canSpeak || !readAloud.value) return
  const words = speakableText(text)
  if (!words) return
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(words))
}
const toggleReadAloud = () => {
  readAloud.value = !readAloud.value
  if (!readAloud.value) window.speechSynthesis.cancel()
  try {
    localStorage.setItem(READ_ALOUD_KEY, readAloud.value ? "on" : "off")
  } catch {
    // No storage: the choice lasts until the panel closes.
  }
  usePosthogCapture("PILLAR_READ_ALOUD_TOGGLED", { on: readAloud.value })
}

const { chatId, entries, applyProgress, ask, preview, starting, streaming, busy, notice, needsUpgrade, reset, start, send, answer, apply, resume, dictate } =
  usePillar(scheduleId, { onReply: speak })

const open = ref(false)
const route = useRoute()
const onMobileRoute = computed(() => route.path === "/mobile")
const openPanel = (source: string) => {
  if (open.value) return
  open.value = true
  usePosthogCapture("PILLAR_OPENED", { source })
}
const greeting = ref(greetings[0])
const chooseGreeting = () => {
  greeting.value = greetings[Math.floor(Math.random() * greetings.length)]!
}
const schedulePickerPending = ref(false)
const emitter = (useNuxtApp().$emitter || appStore.currentState.emitter) as Emitter<any> | undefined
const onOpenRequest = (source?: string) => {
  if (enabled.value && scheduleId.value) openPanel(source || "event")
}
emitter?.on(appWideActions.openPillar, onOpenRequest)
onScopeDispose(() => emitter?.off(appWideActions.openPillar, onOpenRequest))
const changeSchedule = () => {
  schedulePickerPending.value = true
  open.value = false
}
const openSchedulePicker = () => {
  if (!schedulePickerPending.value) return
  schedulePickerPending.value = false
  emitter?.emit("open-schedule-modal")
}
const greetingCount = ref(0)
const greetingAnimation = ref<(typeof mascotAnimations)[number]>(mascotAnimations[0])
const reducedMotion = usePreferredReducedMotion()
// A fresh image URL restarts the SVG when the panel reopens.
const greetingMascot = computed(() => reducedMotion.value === "reduce"
  ? mascot
  : `${mascot}?open=${greetingCount.value}#${greetingAnimation.value}`)
const draft = ref("")
const attachments = ref<string[]>([])
const photos = ref<(PillarPhoto & { preview: string })[]>([])
const photoInput = ref<HTMLInputElement>()
const preparingPhotos = ref(false)
const attachNextPaste = ref(false)
const choices = ref<Record<string, string>>({})
const composer = ref<HTMLTextAreaElement>()
const composerFocused = ref(false)
const suggestionIndex = ref(0)
let suggestionTimer: ReturnType<typeof setInterval> | undefined
const scroller = ref<HTMLElement>()
const transcript = ref<HTMLElement>()
// Same follow-latest pattern as the sermon transcript: the transcript follows
// the newest text while you are at the bottom, scrolling up means you are
// reading so following stops, and the jump button (or reaching the bottom
// again) brings it back.
const BOTTOM_THRESHOLD_PX = 32
const followLatest = ref(true)
const showJump = computed(() => !followLatest.value)
let lastScrollTop = 0
let followFrame = 0
const allAnswered = computed(() => !!ask.value?.questions.every((question) => choices.value[question.id]))
const canSend = computed(
  () => !!chatId.value && !starting.value && !busy.value && !preparingPhotos.value && !!(draft.value.trim() || attachments.value.length || photos.value.length)
)
const waitingForReply = computed(() => {
  const latest = entries.value.at(-1)
  return streaming.value && !notice.value &&
    (latest?.type === "activity" || (latest?.type === "message" && latest.role === "user"))
})
// The typing dots wait a beat after you send, the way a person reads before
// they type. Only the dots wait: the request has already gone, so a reply that
// lands sooner is never held back. During the beat "Read 9:01 AM" shows under
// your message. A long wait then adds a bubble to the dots.
const TYPING_DELAY_MS = 1000
const TYPING_LONG_MS = 1800
const typingReady = ref(false)
const typingLong = ref(false)
let typingTimer: ReturnType<typeof setTimeout> | undefined
let typingLongTimer: ReturnType<typeof setTimeout> | undefined
const showTyping = computed(() => waitingForReply.value && typingReady.value)
watch(waitingForReply, (waiting) => {
  clearTimeout(typingTimer)
  clearTimeout(typingLongTimer)
  typingLong.value = false
  if (!waiting) {
    typingReady.value = false
    return
  }
  const latest = entries.value.at(-1)
  const justSent = latest?.type === "message" && latest.role === "user"
  const ready = () => {
    typingReady.value = true
    typingLongTimer = setTimeout(() => { typingLong.value = true }, TYPING_LONG_MS)
  }
  if (!justSent || reducedMotion.value === "reduce") return ready()
  typingReady.value = false
  typingTimer = setTimeout(ready, TYPING_DELAY_MS)
}, { immediate: true })
onScopeDispose(() => {
  clearTimeout(typingTimer)
  clearTimeout(typingLongTimer)
})

// Your message leaves the composer and becomes its bubble. `flown` marks the
// bubbles that arrived this way, so they skip the grow-in animation;
// `flyingIndex` hides the real bubble while its copy is in the air.
const flown = ref(new Set<number>())
const flyingIndex = ref(-1)
watch(() => entries.value.length, (length, previous) => {
  if (length < (previous ?? 0)) flown.value = new Set()
})
const ackIndex = computed(() => {
  const last = entries.value.length - 1
  const latest = entries.value[last]
  return waitingForReply.value && !typingReady.value && flyingIndex.value < 0 &&
    latest?.type === "message" && latest.role === "user"
    ? last
    : -1
})
// Stamped the moment "Read" appears, in the device's own clock format (9:01 AM or 09:01).
const readAt = ref("")
watch(ackIndex, (index) => {
  if (index >= 0) readAt.value = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
})

const showAvatar = (index: number) => {
  const next = entries.value[index + 1]
  if (next) return next.type === "message" && next.role === "user"
  return !applyProgress.value && !showTyping.value
}

const updateScrollPosition = () => {
  const el = scroller.value
  if (!el || el.clientHeight === 0) return
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distanceFromBottom <= BOTTOM_THRESHOLD_PX) {
    followLatest.value = true
  } else if (el.scrollTop < lastScrollTop) {
    // Moving up and away from the bottom. Text growing the page never lowers
    // scrollTop, so only a real scroll up lands here.
    followLatest.value = false
  }
  lastScrollTop = el.scrollTop
}

const scrollToLatest = () => {
  const el = scroller.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  lastScrollTop = el.scrollTop
}

// Reply words arrive many times a second, so the jump is batched to one per
// frame and only made while following.
const followTranscript = () => {
  if (!followLatest.value || followFrame) return
  followFrame = requestAnimationFrame(() => {
    followFrame = 0
    if (followLatest.value) scrollToLatest()
  })
}

const jumpToLatest = async () => {
  followLatest.value = true
  await nextTick()
  scrollToLatest()
}

useResizeObserver(transcript, followTranscript)
watch(() => {
  const latest = entries.value.at(-1)
  return [entries.value.length, latest?.type === "message" ? latest.text : undefined]
}, followTranscript, { flush: "post" })
onScopeDispose(() => {
  if (followFrame) cancelAnimationFrame(followFrame)
})

const connect = async () => {
  if (chatId.value || await start()) await resume()
}

const clearComposer = () => {
  draft.value = ""
  attachments.value = []
  photos.value = []
  attachNextPaste.value = false
}

const newChat = async () => {
  if (!await start()) return
  usePosthogCapture("PILLAR_NEW_CHAT_STARTED")
  chooseGreeting()
  clearComposer()
  await jumpToLatest()
  composer.value?.focus()
}

watch(open, async (isOpen) => {
  if (suggestionTimer) clearInterval(suggestionTimer)
  suggestionTimer = undefined
  if (!isOpen) return
  usePosthogCapture("PILLAR_PANEL_OPENED", { resumedChat: entries.value.length > 0 })
  if (reducedMotion.value !== "reduce") {
    suggestionTimer = setInterval(() => {
      suggestionIndex.value = (suggestionIndex.value + 1) % composerSuggestions.length
    }, 5000)
  }
  if (!entries.value.length) chooseGreeting()
  greetingAnimation.value = mascotAnimations[Math.floor(Math.random() * mascotAnimations.length)]!
  greetingCount.value++
  await jumpToLatest()
  await connect()
})
onScopeDispose(() => {
  if (suggestionTimer) clearInterval(suggestionTimer)
})

watch(busy, (working) => {
  if (!working && open.value && !chatId.value) void connect()
})

watch(scheduleId, () => {
  open.value = false
  clearComposer()
  reset()
})

watch(ask, (current) => {
  choices.value = Object.fromEntries(
    (current?.questions ?? []).flatMap((question) => {
      const preset = question.options.find((option) => option.default)
      return preset ? [[question.id, preset.id]] : []
    })
  )
})

watch(draft, () => {
  const input = composer.value
  if (!input) return
  input.style.height = ""
  input.style.height = `${input.scrollHeight}px`
}, { flush: "post" })

const useSuggestion = (prompt: string, attach: boolean) => {
  draft.value = prompt
  attachNextPaste.value = attach
  composer.value?.focus()
}

const onPaste = (event: ClipboardEvent) => {
  const text = event.clipboardData?.getData("text/plain") ?? ""
  if (!text.trim() || (!attachNextPaste.value && !splitPaste(text).attach)) return
  event.preventDefault()
  if (attachments.value.length >= MAX_ATTACHMENTS) {
    notice.value = `You can attach up to ${MAX_ATTACHMENTS} pasted texts to one message.`
    return
  }
  attachments.value.push(text)
  attachNextPaste.value = false
}

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/**
 * Shrinks each picked photo to a JPEG the model reads well (long edge 1600px,
 * about half a megabyte), so ten pages fit in one request.
 */
const onPhotosPicked = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ""
  if (!files.length) return
  const room = MAX_PHOTOS - photos.value.length
  if (files.length > room) notice.value = `You can send up to ${MAX_PHOTOS} pages of notes at a time.`
  preparingPhotos.value = true
  try {
    for (const file of files.slice(0, room)) {
      try {
        const shrunk = await imageCompression(file, { maxSizeMB: 0.5, maxWidthOrHeight: 1600, fileType: "image/jpeg", useWebWorker: true })
        const dataUrl = await readAsDataUrl(shrunk)
        const photo = photoFromDataUrl(dataUrl)
        if (!photo) throw new Error("unreadable")
        photos.value.push({ ...photo, preview: dataUrl })
      } catch {
        notice.value = `“${file.name}” couldn't be read. Try a JPEG or PNG photo.`
      }
    }
    usePosthogCapture("PILLAR_NOTES_PHOTOS_ADDED", { pages: photos.value.length })
  } finally {
    preparingPhotos.value = false
  }
}

const removePhoto = (index: number) => photos.value.splice(index, 1)

/** Pillar is part of Teams: the same upgrade prompt as the rest of the app. */
const showUpgrade = () => {
  usePosthogCapture("PILLAR_UPGRADE_CLICKED")
  useGlobalEmit(appWideActions.showUpgradeModal)
}

// Spoken words join what was typed before the mic was turned on.
let typedBeforeDictation = ""
const dictation = usePillarDictation(
  (spoken) => {
    draft.value = joinDictation(typedBeforeDictation, spoken)
  },
  { transcribe: dictate }
)
watch(dictation.error, (message) => {
  if (message) notice.value = message
})
const toggleDictation = () => {
  if (!dictation.listening.value) {
    typedBeforeDictation = draft.value
    usePosthogCapture("PILLAR_DICTATION_STARTED")
  }
  dictation.toggle()
}

type FlightStart = { left: number; top: number; right: number; fontSize: number }

/** Where the typed text sits in the composer, read before the composer clears. */
const flightStart = (): FlightStart | null => {
  const input = composer.value
  if (!input || reducedMotion.value === "reduce" || typeof Element.prototype.animate !== "function") return null
  const rect = input.getBoundingClientRect()
  const style = getComputedStyle(input)
  return {
    left: rect.left + parseFloat(style.paddingLeft),
    top: rect.top + parseFloat(style.paddingTop),
    right: (input.closest("form") ?? input).getBoundingClientRect().right,
    fontSize: parseFloat(style.fontSize),
  }
}

/**
 * Flies a copy of the new bubble from the composer to its place: it starts as
 * wide as the composer with the text where it was typed, then lifts and pulls
 * in from the left. The text keeps its final width while the background's
 * middle narrows and its rounded right edge slides inward.
 */
const flyToBubble = (from: FlightStart, index: number) => {
  const land = () => {
    if (flyingIndex.value === index) flyingIndex.value = -1
  }
  const bubble = transcript.value?.querySelector<HTMLElement>(`[data-user-bubble="${index}"]`)
  if (!bubble) return land()
  const to = bubble.getBoundingClientRect()
  const style = getComputedStyle(bubble)
  const padX = parseFloat(style.paddingLeft)
  const padY = parseFloat(style.paddingTop)
  const scale = from.fontSize / parseFloat(style.fontSize) || 1
  const startLeft = from.left - padX * scale
  const startTop = from.top - padY * scale
  const extraWidth = Math.max((from.right - startLeft) / scale - to.width, 0)

  const ghost = bubble.cloneNode(true) as HTMLElement
  ghost.removeAttribute("data-user-bubble")
  ghost.classList.remove("opacity-0")
  ghost.setAttribute("aria-hidden", "true")
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    height: `${to.height}px`,
    maxWidth: "none",
    margin: "0",
    zIndex: "100",
    pointerEvents: "none",
    transformOrigin: "top left",
    fontFamily: "var(--ds-font-sans)",
    color: "var(--ds-ink)",
  })

  const motion = { duration: 380, easing: "cubic-bezier(.2, .7, .2, 1)" }
  if (extraWidth > 0) {
    const capWidth = Math.min(Math.ceil(parseFloat(style.borderTopLeftRadius)), to.width / 2)
    // Overlap the center by one pixel on each side to avoid fractional seams.
    const centerWidth = to.width - 2 * (capWidth - 1)
    const background = style.backgroundColor
    const makePiece = (left: number, width: number, borderRadius = "0") => {
      const piece = document.createElement("span")
      Object.assign(piece.style, {
        position: "absolute",
        insetBlock: "0",
        left: `${left}px`,
        width: `${width}px`,
        zIndex: "-1",
        background,
        borderRadius,
        transformOrigin: "left",
      })
      return piece
    }
    const leftCap = makePiece(0, capWidth, `${style.borderTopLeftRadius} 0 0 ${style.borderBottomLeftRadius}`)
    const center = makePiece(capWidth - 1, centerWidth)
    const rightCap = makePiece(to.width - capWidth, capWidth, `0 ${style.borderTopRightRadius} ${style.borderBottomRightRadius} 0`)
    ghost.style.backgroundColor = "transparent"
    ghost.prepend(leftCap, center, rightCap)
    center.animate([
      { transform: `scaleX(${(centerWidth + extraWidth) / centerWidth})` },
      { transform: "scaleX(1)" },
    ], motion)
    rightCap.animate([
      { transform: `translateX(${extraWidth}px)` },
      { transform: "translateX(0)" },
    ], motion)
  }
  document.body.appendChild(ghost)

  const flight = ghost.animate([
    { transform: `translate(${startLeft - to.left}px, ${startTop - to.top}px) scale(${scale})` },
    { transform: "translate(0, 0) scale(1)" },
  ], motion)
  const done = () => {
    ghost.remove()
    land()
  }
  flight.finished.then(done, done)
}

const sendMessage = async () => {
  if (!canSend.value) return
  dictation.stop()
  const text = draft.value.trim()
  const pasted = [...attachments.value]
  const pages = photos.value.map(({ mediaType, data }) => ({ mediaType, data }))
  const from = flightStart()
  const index = entries.value.length
  if (from) {
    flown.value.add(index)
    flyingIndex.value = index
  }
  clearComposer()
  void send(text, pasted, pages)
  await jumpToLatest()
  if (from) flyToBubble(from, index)
}

const onEnter = (event: KeyboardEvent) => {
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  event.preventDefault()
  sendMessage()
}

const sendAnswer = () => {
  void answer({ ...choices.value })
  void jumpToLatest()
}

const applyChanges = () => {
  void apply()
  void jumpToLatest()
}
</script>

<style src="../../../design-system/tokens.css"></style>
<style scoped>
.pillar-panel,
.pillar-launcher {
  font-family: var(--ds-font-sans);
}

.pillar-panel {
  background: var(--ds-surface);
  color: var(--ds-ink);
}

.pillar-launcher,
.pillar-primary {
  background: var(--ds-brand);
  color: var(--ds-ink-on-brand);
}

.pillar-launcher {
  right: max(var(--ds-space-4), env(safe-area-inset-right));
  bottom: max(var(--ds-space-6), calc(env(safe-area-inset-bottom) + var(--ds-space-3)));
  box-shadow: var(--ds-shadow-pill);
}

.pillar-launcher:hover,
.pillar-primary:hover:enabled {
  background: var(--ds-brand-hover);
}

.pillar-launcher-mascot {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 9999px;
  background: #fff;
}

.pillar-launcher:active { box-shadow: var(--ds-shadow-pill-pressed); }
.pillar-primary:disabled { opacity: 0.55; }

.pillar-header {
  padding: max(var(--ds-space-3), env(safe-area-inset-top)) var(--ds-space-4) var(--ds-space-3) var(--ds-space-5);
  border-bottom: 1px solid var(--ds-line);
}

.pillar-quiet {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--ds-radius-pill);
  color: var(--ds-ink-muted);
}

.pillar-quiet:hover:enabled { background: var(--ds-brand-soft); color: var(--ds-ink); }
.pillar-quiet:disabled { opacity: 0.5; }
.pillar-avatar { display: grid; flex: none; place-items: center; border-radius: 50%; background: var(--ds-brand-soft); }

.pillar-welcome,
.pillar-transcript {
  padding: var(--ds-space-5);
}

.pillar-portrait {
  width: 156px;
  height: 145px;
  border-radius: 50%;
  background: radial-gradient(ellipse, var(--ds-brand-soft), transparent 71%);
}

.pillar-greeting {
  font: 700 clamp(2.4rem, 8vw, 3.2rem)/0.98 var(--ds-font-display);
  letter-spacing: -0.02em;
  color: var(--ds-ink-strong);
  text-wrap: balance;
}

.pillar-suggestion {
  border-radius: var(--ds-radius-card);
  background: var(--ds-surface-wash);
  border: 1px solid var(--ds-line);
}

.pillar-suggestion:hover { border-color: var(--ds-purple-400); }
.pillar-suggestion { border-radius: var(--ds-radius-pill); }

.pillar-suggestion-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  color: var(--ds-ink-on-pastel);
}

.pillar-suggestion-songs { background: var(--ds-sky); }
.pillar-suggestion-lyrics { background: var(--ds-butter); }
.pillar-scroller { scrollbar-gutter: stable; }
.pillar-inset { margin-left: var(--ds-space-10); }
.pillar-user { border-radius: var(--ds-radius-card) var(--ds-radius-card) 6px var(--ds-radius-card); }

.pillar-typing {
  display: inline-flex;
  min-height: 36px;
  align-items: center;
  gap: 4px;
  padding: 0 var(--ds-space-4);
  border-radius: 9999px;
  /* The same pill as the activity row ("Searching songs"). */
  background: var(--ds-surface-raised);
  color: var(--ds-ink-muted);
}
:root:not(.dark) .pillar-typing { background: rgb(245 245 245); }

.pillar-typing-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

@media (prefers-reduced-motion: no-preference) {
  .pillar-typing-dot { animation: pillar-typing-pulse 1.2s ease-in-out infinite; }
}

.pillar-typing-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}

@keyframes pillar-typing-pulse {
  0%, 60%, 100% { opacity: 0.55; transform: translateY(0); }
  30% { opacity: 1; transform: translateY(-3px); }
}

.pillar-jump {
  background: var(--ds-surface-raised);
  box-shadow: var(--ds-shadow-menu);
  border: 1px solid var(--ds-line);
}

.pillar-footer {
  padding: var(--ds-space-2) var(--ds-space-5) max(var(--ds-space-4), env(safe-area-inset-bottom));
}

.pillar-composer {
  border-radius: var(--ds-radius-ticket);
  background: var(--ds-surface-raised);
  box-shadow: var(--ds-shadow-menu);
}


.pillar-input {
  display: block;
  width: 100%;
  min-height: 44px;
  max-height: min(148px, 24dvh);
  padding: var(--ds-space-3) var(--ds-space-4) var(--ds-space-2);
  resize: none;
  background: transparent;
  font-size: 16px;
  color: var(--ds-ink);
  outline: none;
}

.pillar-placeholder {
  position: absolute;
  top: var(--ds-space-3);
  left: var(--ds-space-4);
  right: var(--ds-space-4);
  overflow: hidden;
  color: var(--ds-ink-muted);
  font-size: 16px;
  line-height: 24px;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .pillar-placeholder {
    background: linear-gradient(100deg, #9ca3af 0%, #9ca3af 24%, #ec5fc0 40%, #a855f7 52%, #4f8df7 64%, #9ca3af 80%, #9ca3af 100%);
    background-size: 240% 100%;
    background-clip: text;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    animation: pillar-placeholder-shimmer 3.6s ease-in-out infinite;
  }
  .pillar-placeholder-fade-enter-active,
  .pillar-placeholder-fade-leave-active { transition: opacity 150ms ease, transform 150ms ease; }
  .pillar-placeholder-fade-enter-from { opacity: 0; transform: translateY(3px); }
  .pillar-placeholder-fade-leave-to { opacity: 0; transform: translateY(-3px); }
}

@keyframes pillar-placeholder-shimmer {
  from { background-position: 180% 50%; }
  to { background-position: -80% 50%; }
}
.pillar-attachment { background: var(--ds-surface-wash); color: var(--ds-ink-muted); }
.pillar-notice { background: var(--ds-coral-wash); color: var(--ds-ink-on-pastel); }

.pillar-launcher:focus-visible,
.pillar-panel :deep(button:focus-visible),
.pillar-panel :deep(summary:focus-visible) {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: 3px;
}

.pillar-word { display: inline-block; margin-right: 0.22em; }
.pillar-word:last-child { margin-right: 0; }

/* Motion. Opacity and transform only (the greeting's blur runs once per open),
   on the design system's quick-out ease, and none of it under reduced motion. */
@media (prefers-reduced-motion: no-preference) {
  .pillar-launcher { transition: transform 80ms, box-shadow 80ms, background-color 80ms; }
  .pillar-launcher:hover { transform: translateY(-2px); }
  .pillar-launcher:active { transform: translateY(2px); }
  .pillar-entry { animation: pillar-enter 180ms cubic-bezier(.2, .7, .2, 1) both; }

  /* Messages arrive like iMessage bubbles: each grows out of its corner with
     a small overshoot. Yours from the bottom right, Pillar's from the bottom
     left beside the avatar, which pops in a beat after. */
  .pillar-mine { animation: none; }
  .pillar-mine .pillar-user { transform-origin: bottom right; animation: pillar-bubble 420ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-theirs { transform-origin: bottom left; animation: pillar-bubble-soft 380ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-theirs > .pillar-avatar { animation: pillar-pop 260ms cubic-bezier(.2, .7, .2, 1) 60ms both; }
  .pillar-typing-in { transform-origin: bottom left; animation: pillar-bubble 360ms cubic-bezier(.2, .7, .2, 1) both; }
  /* A bubble that flew in from the composer has already arrived. */
  .pillar-mine.pillar-flown .pillar-user { animation: none; }

  .pillar-ack-enter-active { transition: opacity 200ms cubic-bezier(.2, .7, .2, 1), transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-ack-leave-active { transition: opacity 150ms ease-out; }
  .pillar-ack-enter-from { opacity: 0; transform: translateY(-3px); }
  .pillar-ack-leave-to { opacity: 0; }

  .pillar-typing-icon-enter-active { transition: opacity 220ms cubic-bezier(.2, .7, .2, 1), transform 220ms cubic-bezier(.2, .7, .2, 1), width 220ms cubic-bezier(.2, .7, .2, 1), margin-right 220ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-typing-icon-enter-from { opacity: 0; transform: scale(0.4); width: 0; margin-right: -4px; }

  /* The signature reveal: each word of the greeting blurs into focus. */
  .pillar-word {
    animation: pillar-focus 800ms cubic-bezier(.2, .7, .2, 1) both;
    animation-delay: calc(var(--i) * 70ms);
    user-select: none;
  }
  /* Then the line under it and the suggestions settle in, one after another. */
  .pillar-rise { animation: pillar-enter 300ms cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(320ms + var(--i) * 50ms); }

  .pillar-suggestion,
  .pillar-quiet,
  .pillar-press { transition: transform 80ms, background-color 80ms, color 80ms; }
  .pillar-suggestion:hover { transform: translateY(-1px); }
  .pillar-suggestion:active,
  .pillar-press:active:enabled { transform: translateY(1px); }
  .pillar-quiet:active:enabled { transform: scale(0.94); }

  .pillar-send :deep(svg),
  .pillar-send :deep(span[class*="i-ph"]) { transition: transform 120ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-send:hover:enabled :deep(svg),
  .pillar-send:hover:enabled :deep(span[class*="i-ph"]) { transform: translateY(-2px); }

  .pillar-pop-in { animation: pillar-pop 220ms cubic-bezier(.2, .7, .2, 1) both; }

  .pillar-float-enter-active,
  .pillar-float-leave-active { transition: opacity 200ms cubic-bezier(.2, .7, .2, 1), transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-float-enter-from,
  .pillar-float-leave-to { opacity: 0; transform: translateY(6px); }

  .pillar-drop-enter-active,
  .pillar-drop-leave-active { transition: opacity 250ms cubic-bezier(.2, .7, .2, 1), transform 250ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-drop-enter-from,
  .pillar-drop-leave-to { opacity: 0; transform: translateY(6px); }

  .pillar-chip-enter-active,
  .pillar-chip-leave-active { transition: opacity 180ms cubic-bezier(.2, .7, .2, 1), transform 180ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-chip-enter-from,
  .pillar-chip-leave-to { opacity: 0; transform: scale(0.92); }
}

@keyframes pillar-focus {
  from { opacity: 0; filter: blur(10px); color: var(--ds-purple-400); }
  60% { opacity: 1; }
  to { opacity: 1; filter: blur(0); color: inherit; }
}

@keyframes pillar-bubble {
  0% { opacity: 0; transform: translateY(12px) scale(0.6); }
  55% { opacity: 1; transform: translateY(-1px) scale(1.035); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

/* Lighter for wide entries (cards, replies), where a big scale would lurch. */
@keyframes pillar-bubble-soft {
  0% { opacity: 0; transform: translateY(8px) scale(0.94); }
  60% { opacity: 1; transform: translateY(-1px) scale(1.008); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes pillar-pop {
  from { opacity: 0; transform: scale(0.5); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes pillar-enter {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* Phones: the panel is the whole screen, so give the content back the
   side padding a 35rem sheet needs. */
@media (max-width: 639px) {
  .pillar-header { padding-left: var(--ds-space-4); padding-right: var(--ds-space-3); }
  .pillar-welcome,
  .pillar-transcript { padding: var(--ds-space-4); }
  .pillar-footer { padding-left: var(--ds-space-3); padding-right: var(--ds-space-3); }
  .pillar-jump { right: var(--ds-space-3); }
}

@media (max-height: 620px) {
  .pillar-portrait { width: 110px; height: 100px; }
  .pillar-portrait img { width: 94px; }
}
</style>
