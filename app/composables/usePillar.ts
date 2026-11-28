import type { Emitter } from "mitt"
import { ref } from "vue"
import { useAppStore } from "~/store/app"
import {
  completeWhenSaved,
  createEventStreamReader,
  slidesToAdd,
  type PillarEvent,
  type PillarQuestion,
} from "~/utils/pillar"

/**
 * The Pillar panel's state and its calls to the API.
 *
 * Nothing is saved until Apply. Apply runs in two parts: the server claims
 * and creates the songs and hands back the full songs with reserved slide
 * ids; the panel then builds the slides with the app's own createSongSlide
 * and asks the schedule editor to insert and save them (the
 * `pillar-add-slides` event, handled in PreviewContent), the same way a song
 * added by hand is saved; finally it tells the server the draft is applied.
 */

export type PillarChatMessage = {
  role: "user" | "pillar"
  text: string
  attachments?: number
}

export type PillarPreview = { draftId: string; version: number; items: any[] }

export type PillarAddSlidesRequest = {
  slides: ReturnType<typeof slidesToAdd>
  done: (error?: unknown) => void
}

// An Apply whose slides may not all be saved yet: kept so the panel can finish
// it next time it opens (Apply returns the same answer again without spending
// anything, and slides already in the schedule are skipped). Per-device
// convenience only, so a missing or blocked localStorage just means no resume.
const PENDING_KEY = "pillar:pending-apply"
const readPending = (): { draftId: string; version: number } | null => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null")
  } catch {
    return null
  }
}
const writePending = (value: { draftId: string; version: number } | null) => {
  try {
    if (value) localStorage.setItem(PENDING_KEY, JSON.stringify(value))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Storage unavailable: nothing to resume later.
  }
}

export const usePillar = () => {
  const config = useRuntimeConfig()
  const { getToken } = useAuthToken()
  const appStore = useAppStore()

  const chatId = ref<string | null>(null)
  const messages = ref<PillarChatMessage[]>([])
  const progress = ref<string | null>(null)
  const ask = ref<{ askId: string; questions: PillarQuestion[] } | null>(null)
  const preview = ref<PillarPreview | null>(null)
  const busy = ref(false)
  const notice = ref<string | null>(null)

  const headers = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${getToken()}`,
    ...(config.public.NODE_ENV === "development" ? { "x-dev-token": config.public.DEV_TOKEN as string } : {}),
  })
  const url = (path: string) => `${config.public.BASE_URL}/pillar${path}`

  const post = async (path: string, body: unknown) => {
    const response = await fetch(url(path), { method: "POST", headers: headers(), body: JSON.stringify(body) })
    const json = await response.json().catch(() => ({}))
    return { status: response.status, body: json }
  }

  const onEvent = (event: PillarEvent) => {
    switch (event.type) {
      case "progress":
        progress.value = event.text
        break
      case "ask":
        ask.value = { askId: event.askId, questions: event.questions }
        break
      case "preview":
        preview.value = { draftId: event.draftId, version: event.version, items: event.items }
        break
      case "message":
        messages.value.push({ role: "pillar", text: event.text })
        break
      case "error":
        notice.value = event.message
        break
      case "done":
        progress.value = null
        break
    }
  }

  /** Starts a chat on the schedule that's open. */
  const start = async (scheduleId: string) => {
    const { status, body } = await post("/chats", { scheduleId })
    if (status !== 201) {
      notice.value = body?.message ?? "Pillar isn't available right now."
      return false
    }
    chatId.value = body.chatId
    messages.value = []
    ask.value = null
    preview.value = null
    notice.value = null
    return true
  }

  const stream = async (body: unknown) => {
    if (!chatId.value) return
    busy.value = true
    notice.value = null
    progress.value = "Sending"
    try {
      const response = await fetch(url(`/chats/${chatId.value}/messages`), {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
      })
      if (!response.ok || !response.body) {
        const json = await response.json().catch(() => ({}))
        notice.value = json?.message ?? "Pillar couldn't reply just now. Please try again."
        return
      }
      const read = createEventStreamReader(onEvent)
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        read(value)
      }
    } catch {
      notice.value = "Pillar couldn't be reached. Check your connection and try again."
    } finally {
      busy.value = false
      progress.value = null
    }
  }

  /** Sends a typed message, with any pasted text as attachments. */
  const send = async (text: string, attachments: string[] = []) => {
    messages.value.push({ role: "user", text, attachments: attachments.length || undefined })
    ask.value = null
    await stream({ text, attachments })
  }

  /** Sends the buttons the user tapped. */
  const answer = async (choices: Record<string, string>) => {
    if (!ask.value) return
    const labels = ask.value.questions.map((question) => question.options.find((option) => option.id === choices[question.id])?.label)
    messages.value.push({ role: "user", text: labels.filter(Boolean).join(" · ") })
    const { askId } = ask.value
    ask.value = null
    await stream({ answer: { askId, choices } })
  }

  /** Asks the schedule editor to insert and save the new slides, and waits until it has. */
  const addSlides = (slides: PillarAddSlidesRequest["slides"]) =>
    new Promise<void>((resolve, reject) => {
      const emitter = (useNuxtApp().$emitter || appStore.currentState.emitter) as Emitter<any>
      const request: PillarAddSlidesRequest = { slides, done: (error) => (error ? reject(error) : resolve()) }
      emitter.emit(appWideActions.pillarAddSlides, request)
    })

  /** Applies the previewed draft. */
  const apply = async () => {
    if (!preview.value) return
    await applyDraft(preview.value.draftId, preview.value.version)
  }

  /** Finishes an Apply that was interrupted on this device, if there is one. */
  const resume = async () => {
    const pending = readPending()
    if (pending && !busy.value) await applyDraft(pending.draftId, pending.version)
  }

  const applyDraft = async (draftId: string, version: number) => {
    busy.value = true
    notice.value = null
    try {
      progress.value = "Saving the songs"
      const { status, body } = await post(`/drafts/${draftId}/apply`, { version })

      if (status === 404) {
        writePending(null)
        return
      }
      if (status === 409 && (body.code === "DRAFT_STALE" || body.code === "DRAFT_CHANGED")) {
        writePending(null)
        preview.value = { draftId, version: body.version, items: body.preview.items }
        notice.value = body.message
        return
      }
      if (status !== 200) {
        notice.value = body?.message ?? "Apply didn't finish. Tap Apply again in a minute to carry on."
        return
      }

      writePending({ draftId, version })
      progress.value = "Adding the slides"
      const slideIds = body.slides.map((slide: { slideId: string }) => slide.slideId)
      await addSlides(slidesToAdd(body))

      progress.value = "Finishing up"
      const done = await completeWhenSaved(async (ids) => (await post(`/drafts/${draftId}/complete`, { slideIds: ids })).body, slideIds)
      if (done.status === "applied") writePending(null)
      preview.value = null
      messages.value.push({
        role: "pillar",
        text:
          done.status === "applied"
            ? "Done. It's in the schedule."
            : "The slides are in the schedule. They'll finish syncing when you're back online.",
      })
    } catch {
      notice.value = "Apply didn't finish. Tap Apply again in a minute to carry on."
    } finally {
      busy.value = false
      progress.value = null
    }
  }

  return { chatId, messages, progress, ask, preview, busy, notice, start, send, answer, apply, resume }
}
