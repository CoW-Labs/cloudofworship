<template>
  <div v-if="enabled && scheduleId">
    <UButton
      class="fixed bottom-4 right-4 z-40 shadow-lg"
      icon="i-bx-message-square-dots"
      label="Pillar"
      @click="open = true"
    />

    <USlideover v-model="open" :ui="{ width: 'max-w-md' }">
      <div class="flex h-full flex-col">
        <header class="flex items-center justify-between border-b px-4 py-3 dark:border-gray-800">
          <div>
            <h2 class="font-semibold">Pillar</h2>
            <p class="text-xs text-gray-500">Changes are a preview until you tap Apply.</p>
          </div>
          <div class="flex gap-1">
            <UButton size="xs" variant="ghost" label="New chat" :disabled="busy" @click="newChat" />
            <UButton size="xs" variant="ghost" icon="i-bx-x" aria-label="Close" @click="open = false" />
          </div>
        </header>

        <div ref="scroller" class="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <p v-if="!messages.length && !busy" class="text-sm text-gray-500">
            Ask Pillar to add a song, for example “Add Way Maker after the welcome”, or paste the lyrics of a new one.
          </p>

          <div
            v-for="(message, i) in messages"
            :key="i"
            class="max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm"
            :class="message.role === 'user' ? 'ml-auto bg-primary-500 text-white' : 'bg-gray-100 dark:bg-gray-800'"
          >
            {{ message.text }}
            <span v-if="message.attachments" class="mt-1 block text-xs opacity-80">
              + {{ message.attachments }} pasted {{ message.attachments === 1 ? "text" : "texts" }}
            </span>
          </div>

          <div v-if="ask" class="space-y-3 rounded-lg border p-3 dark:border-gray-700">
            <div v-for="question in ask.questions" :key="question.id">
              <p class="mb-2 text-sm font-medium">{{ question.question }}</p>
              <div class="flex flex-col gap-1">
                <UButton
                  v-for="option in question.options"
                  :key="option.id"
                  size="sm"
                  class="justify-start"
                  :variant="choices[question.id] === option.id ? 'solid' : 'outline'"
                  :label="option.label"
                  @click="choices[question.id] = option.id"
                />
              </div>
            </div>
            <UButton block label="Send" :disabled="!allAnswered || busy" @click="sendAnswer" />
          </div>

          <div v-if="preview" class="space-y-2 rounded-lg border p-3 dark:border-gray-700">
            <p class="text-sm font-medium">Preview</p>
            <div v-for="item in preview.items" :key="item.opId" class="rounded bg-gray-50 p-2 text-sm dark:bg-gray-900">
              <template v-if="item.kind === 'newSong'">
                <div class="flex items-center gap-2">
                  <UBadge size="xs" label="New song" />
                  <span class="font-medium">{{ item.title }}</span>
                  <span class="text-gray-500">· {{ item.artist || "Unknown artist" }}</span>
                  <UBadge size="xs" color="gray" :label="item.visibility === 'global' ? 'Shared globally' : 'Only our church'" />
                </div>
                <PillarSlides :item="item">
                  <details class="mt-1">
                    <summary class="cursor-pointer text-xs text-gray-500">Lyrics</summary>
                    <p class="mt-1 whitespace-pre-wrap text-xs">{{ item.lyrics }}</p>
                  </details>
                </PillarSlides>
              </template>
              <template v-else>
                <p>
                  <span class="font-medium">{{ item.song.title }}</span>
                  <span class="text-gray-500"> · {{ item.position.label }}</span>
                </p>
                <PillarSlides :item="item">
                  <p v-if="item.song.lyrics" class="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-gray-500">{{ item.song.lyrics }}</p>
                  <p v-if="item.song.partial" class="text-xs text-gray-400">First lines only. The full song is added when you apply.</p>
                </PillarSlides>
              </template>
            </div>
            <UButton block label="Apply" :loading="busy" :disabled="busy" @click="apply" />
          </div>

          <p v-if="progress" class="text-xs text-gray-500">{{ progress }}…</p>
          <p v-if="notice" class="text-sm text-red-500">{{ notice }}</p>
        </div>

        <footer class="border-t p-3 dark:border-gray-800">
          <div v-if="attachments.length" class="mb-2 flex flex-wrap gap-1">
            <UBadge v-for="(attachment, i) in attachments" :key="i" color="gray" class="gap-1">
              Pasted text ({{ attachment.length.toLocaleString() }} characters)
              <button type="button" aria-label="Remove pasted text" @click="attachments.splice(i, 1)">×</button>
            </UBadge>
          </div>
          <UTextarea
            v-model="draft"
            :rows="2"
            autoresize
            :maxlength="MAX_MESSAGE_CHARS"
            placeholder="Ask Pillar…"
            :disabled="busy || !chatId"
            @paste="onPaste"
            @keydown.enter.exact.prevent="sendMessage"
          />
          <div class="mt-1 flex items-center justify-between text-xs text-gray-400">
            <span>{{ draft.length }}/{{ MAX_MESSAGE_CHARS }}</span>
            <UButton size="xs" label="Send" :disabled="busy || !chatId || (!draft.trim() && !attachments.length)" @click="sendMessage" />
          </div>
        </footer>
      </div>
    </USlideover>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue"
import { usePillar } from "~/composables/usePillar"
import { useAppStore } from "~/store/app"
import { splitPaste } from "~/utils/pillar"
import PillarSlides from "./PillarSlides.vue"

const MAX_MESSAGE_CHARS = 2000
const MAX_ATTACHMENTS = 3

const appStore = useAppStore()
// A rollout switch for showing the panel; whether the church may use Pillar
// is decided by the API (Teams plan, Pillar's own switch, the beta list).
const { isEnabled: enabled } = useFeatureFlags("pillar")
const { chatId, messages, progress, ask, preview, busy, notice, start, send, answer, apply, resume } = usePillar()

const open = ref(false)
const draft = ref("")
const attachments = ref<string[]>([])
const choices = ref<Record<string, string>>({})
const scroller = ref<HTMLElement | null>(null)

const scheduleId = computed(() => appStore.currentState.activeSchedule?._id as string | undefined)

const allAnswered = computed(() => !!ask.value?.questions.every((question) => choices.value[question.id]))

const newChat = async () => {
  if (scheduleId.value) await start(scheduleId.value)
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  if (!chatId.value) await newChat()
  await resume()
})

// A chat belongs to the schedule it started on.
watch(scheduleId, () => {
  chatId.value = null
})

// Questions open with each default already chosen (private for a new song).
watch(ask, (current) => {
  choices.value = Object.fromEntries(
    (current?.questions ?? []).flatMap((question) => {
      const preset = question.options.find((option) => option.default)
      return preset ? [[question.id, preset.id]] : []
    })
  )
})

watch(
  () => [messages.value.length, preview.value, ask.value, progress.value],
  async () => {
    await nextTick()
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight })
  }
)

// Long pastes (lyrics, an order of service) become attachments, so they don't
// count against the message limit and Pillar can copy them word for word.
const onPaste = (event: ClipboardEvent) => {
  const text = event.clipboardData?.getData("text/plain") ?? ""
  if (!splitPaste(text).attach) return
  event.preventDefault()
  if (attachments.value.length >= MAX_ATTACHMENTS) {
    notice.value = `You can attach up to ${MAX_ATTACHMENTS} pasted texts to one message.`
    return
  }
  attachments.value.push(text)
}

const sendMessage = async () => {
  if (busy.value || (!draft.value.trim() && !attachments.value.length)) return
  const text = draft.value.trim()
  const pasted = [...attachments.value]
  draft.value = ""
  attachments.value = []
  await send(text, pasted)
}

const sendAnswer = () => answer({ ...choices.value })
</script>
