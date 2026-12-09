import type { Emitter } from "mitt"
import { computed, onScopeDispose, ref, type Ref } from "vue"
import { useAppStore } from "~/store/app"
import {
  completeWhenSaved,
  describeFinish,
  withTimeout,
  readPillarStream,
  slidesToAdd,
  type PillarEvent,
  type PillarPreview,
  type PillarQuestion,
  type PillarSlideToAdd,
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

type PillarAsk = { askId: string; questions: PillarQuestion[] }

export type PillarChatEntry =
  | { type: "message"; role: "user" | "pillar"; text: string; attachments?: number }
  | { type: "activity"; steps: string[] }
  | { type: "ask"; ask: PillarAsk }
  | { type: "preview"; preview: PillarPreview; applied?: boolean }

export type PillarAddSlidesRequest = {
  slides: ReturnType<typeof slidesToAdd>
  scheduleId: string
  done: (error?: unknown) => void
}

// An Apply whose slides may not all be saved yet: kept so the panel can finish
// it next time it opens (Apply returns the same answer again without spending
// anything, and slides already in the schedule are skipped). Per-device
// convenience only, so a missing or blocked localStorage just means no resume.
const PENDING_KEY = "pillar:pending-apply"
type PendingApply = { draftId: string; version: number; scheduleId?: string; orderSaved?: boolean }
const readPending = (): PendingApply | null => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null")
  } catch {
    return null
  }
}
const writePending = (value: PendingApply | null) => {
  try {
    if (value) localStorage.setItem(PENDING_KEY, JSON.stringify(value))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Storage unavailable: nothing to resume later.
  }
}

// Long enough for a slow upload on church wifi, short enough that a schedule
// editor that isn't there doesn't leave Apply spinning for good.
const ADD_SLIDES_TIMEOUT_MS = 60_000

export const usePillar = (scheduleId: Readonly<Ref<string | undefined>>) => {
  const config = useRuntimeConfig()
  const { getToken } = useAuthToken()
  const appStore = useAppStore()
  const nuxtApp = useNuxtApp()

  const chatId = ref<string | null>(null)
  const entries = ref<PillarChatEntry[]>([])
  const applyProgress = ref<string | null>(null)
  const ask = ref<PillarAsk | null>(null)
  const preview = ref<PillarPreview | null>(null)
  const starting = ref(false)
  const streaming = ref(false)
  const applying = ref(false)
  const busy = computed(() => streaming.value || applying.value)
  const notice = ref<string | null>(null)
  let startRequest: AbortController | undefined
  let streamRequest: AbortController | undefined
  // Where the reply that is still arriving sits in `entries`. The words come
  // before the preview card but the transcript reads card first, so anything
  // added meanwhile goes in above the reply.
  const draftIndex = ref(-1)

  let replyBuffer: string[] = []
  let replyFrame: number | undefined

  const stopReplyFrame = () => {
    if (replyFrame !== undefined) cancelAnimationFrame(replyFrame)
    replyFrame = undefined
  }

  const flushReply = () => {
    stopReplyFrame()
    const draft = entries.value[draftIndex.value]
    if (draft?.type === "message" && replyBuffer.length) {
      draft.text += replyBuffer.join("")
    }
    replyBuffer = []
  }

  const addEntry = (entry: PillarChatEntry) => {
    if (draftIndex.value === -1) {
      entries.value.push(entry)
    } else {
      entries.value.splice(draftIndex.value, 0, entry)
      draftIndex.value++
    }
  }

  const headers = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${getToken()}`,
    ...(config.public.NODE_ENV === "development" ? { "x-dev-token": config.public.DEV_TOKEN as string } : {}),
  })
  const url = (path: string) => `${config.public.BASE_URL}/pillar${path}`

  const post = async (path: string, body: unknown, signal?: AbortSignal) => {
    const response = await fetch(url(path), { method: "POST", headers: headers(), body: JSON.stringify(body), signal })
    const json = await response.json().catch(() => ({}))
    return { status: response.status, body: json }
  }

  const showPreview = (draft: PillarPreview, refreshed = false) => {
    preview.value = draft
    usePosthogCapture("PILLAR_PREVIEW_SHOWN", {
      items: draft.items.length,
      newSongs: draft.items.filter((item) => item.kind === "newSong").length,
      refreshed,
    })
    addEntry({ type: "preview", preview: draft })
  }

  const onEvent = (event: PillarEvent) => {
    switch (event.type) {
      case "progress": {
        const latest = draftIndex.value === -1 ? entries.value.at(-1) : entries.value[draftIndex.value - 1]
        if (latest?.type === "activity") latest.steps.push(event.text)
        else addEntry({ type: "activity", steps: [event.text] })
        break
      }
      case "ask":
        ask.value = { askId: event.askId, questions: event.questions }
        addEntry({ type: "ask", ask: ask.value })
        break
      case "preview":
        showPreview({ draftId: event.draftId, version: event.version, items: event.items })
        break
      case "messageDelta": {
        if (draftIndex.value === -1) {
          entries.value.push({ type: "message", role: "pillar", text: event.text })
          draftIndex.value = entries.value.length - 1
        } else {
          replyBuffer.push(event.text)
          replyFrame ??= requestAnimationFrame(flushReply)
        }
        break
      }
      case "message": {
        // The complete reply includes any fragments still waiting for a frame.
        stopReplyFrame()
        replyBuffer = []
        const draft = draftIndex.value === -1 ? undefined : entries.value[draftIndex.value]
        if (draft?.type === "message") draft.text = event.text
        else entries.value.push({ type: "message", role: "pillar", text: event.text })
        draftIndex.value = -1
        break
      }
      case "error":
        notice.value = event.message
        usePosthogCapture("PILLAR_REPLY_FAILED", { reason: event.code })
        break
    }
  }

  const reset = () => {
    startRequest?.abort()
    streamRequest?.abort()
    stopReplyFrame()
    replyBuffer = []
    draftIndex.value = -1
    starting.value = false
    streaming.value = false
    chatId.value = null
    entries.value = []
    ask.value = null
    preview.value = null
    applyProgress.value = null
    notice.value = null
  }
  onScopeDispose(reset)

  /** Starts a chat on the schedule that's open. */
  const start = async () => {
    const activeSchedule = scheduleId.value
    if (!activeSchedule || starting.value || busy.value) return false
    const request = (startRequest = new AbortController())
    starting.value = true
    notice.value = null
    try {
      const { status, body } = await post("/chats", { scheduleId: activeSchedule }, request.signal)
      if (request.signal.aborted) return false
      if (status !== 201 || typeof body?.chatId !== "string") {
        notice.value = body?.message ?? "Pillar isn't available right now."
        usePosthogCapture("PILLAR_START_FAILED", { reason: body?.code ?? `http_${status}` })
        return false
      }
      chatId.value = body.chatId
      entries.value = []
      ask.value = null
      preview.value = null
      return true
    } catch {
      if (!request.signal.aborted) {
        notice.value = "Pillar couldn't connect. Check your connection and try again."
        usePosthogCapture("PILLAR_START_FAILED", { reason: "network" })
      }
      return false
    } finally {
      if (startRequest === request) {
        starting.value = false
        startRequest = undefined
      }
    }
  }

  const stream = async (body: unknown) => {
    const request = (streamRequest = new AbortController())
    draftIndex.value = -1
    streaming.value = true
    notice.value = null
    try {
      const response = await fetch(url(`/chats/${chatId.value}/messages`), {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
        signal: request.signal,
      })
      if (!response.ok || !response.body) {
        const json = await response.json().catch(() => ({}))
        if (!request.signal.aborted) {
          notice.value = json?.message ?? "Pillar couldn't reply just now. Please try again."
          usePosthogCapture("PILLAR_REPLY_FAILED", { reason: json?.code ?? `http_${response.status}` })
        }
        return
      }
      let finished = false
      await readPillarStream(response.body, (event) => {
        finished ||= event.type === "done" || event.type === "error"
        onEvent(event)
      }, request.signal)
      if (!finished && !request.signal.aborted) {
        notice.value = "The reply was interrupted. You can ask Pillar to continue."
        usePosthogCapture("PILLAR_REPLY_FAILED", { reason: "interrupted" })
      }
    } catch {
      if (!request.signal.aborted) {
        notice.value = "Pillar couldn't be reached. Check your connection and try again."
        usePosthogCapture("PILLAR_REPLY_FAILED", { reason: "network" })
      }
    } finally {
      if (streamRequest === request) {
        flushReply()
        draftIndex.value = -1
        streaming.value = false
        streamRequest = undefined
      }
    }
  }

  /** Sends a typed message, with any pasted text as attachments. */
  const send = async (text: string, attachments: string[] = []) => {
    if (!chatId.value || busy.value || starting.value) return
    entries.value.push({ type: "message", role: "user", text, attachments: attachments.length || undefined })
    usePosthogCapture("PILLAR_MESSAGE_SENT", { attachments: attachments.length })
    ask.value = null
    await stream({ text, attachments })
  }

  /** Sends the buttons the user tapped. */
  const answer = async (choices: Record<string, string>) => {
    if (!chatId.value || !ask.value || busy.value || starting.value) return
    const labels = ask.value.questions.map((question) => question.options.find((option) => option.id === choices[question.id])?.label)
    entries.value.push({ type: "message", role: "user", text: labels.filter(Boolean).join(" · ") })
    const { askId } = ask.value
    usePosthogCapture("PILLAR_QUESTION_ANSWERED", { questions: ask.value.questions.length })
    ask.value = null
    await stream({ answer: { askId, choices } })
  }

  /** Asks the schedule editor to insert and save the new slides, and waits until it has. */
  const addSlides = (slides: PillarAddSlidesRequest["slides"], scheduleId: string) =>
    withTimeout(
      new Promise<void>((resolve, reject) => {
        const emitter = (nuxtApp.$emitter || appStore.currentState.emitter) as Emitter<any>
        const request: PillarAddSlidesRequest = { slides, scheduleId, done: (error) => (error ? reject(error) : resolve()) }
        emitter.emit(appWideActions.pillarAddSlides, request)
      }),
      ADD_SLIDES_TIMEOUT_MS,
      "The schedule didn't answer."
    )

  /** Applies the previewed draft. */
  const apply = async () => {
    if (!preview.value?.items.length || busy.value || starting.value) return
    await applyDraft(preview.value.draftId, preview.value.version, false)
  }

  /** Finishes an Apply that was interrupted on this device, if there is one. */
  const resume = async () => {
    const pending = readPending()
    if (pending && (!pending.scheduleId || pending.scheduleId === scheduleId.value) && !busy.value && !starting.value) {
      await applyDraft(pending.draftId, pending.version, true)
    }
  }

  const applyDraft = async (draftId: string, version: number, resumed: boolean) => {
    const activeSchedule = scheduleId.value
    if (!activeSchedule) return
    const activeChat = chatId.value
    const isCurrentChat = () => activeSchedule === scheduleId.value && activeChat === chatId.value
    applying.value = true
    notice.value = null
    usePosthogCapture("PILLAR_APPLY_ATTEMPTED", { resumed })
    try {
      applyProgress.value = "Saving the songs"
      const { status, body } = await post(`/drafts/${draftId}/apply`, { version })

      if (status === 404) {
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: "draft_gone" })
        writePending(null)
        if (isCurrentChat()) {
          preview.value = null
          notice.value = body?.message ?? "This draft is no longer available."
        }
        return
      }
      if (status === 409 && (body.code === "DRAFT_STALE" || body.code === "DRAFT_CHANGED")) {
        writePending(null)
        if (isCurrentChat()) {
          showPreview({ draftId, version: body.version, items: body.preview.items }, true)
          notice.value = body.message
        }
        return
      }
      if (status !== 200) {
        // Out of library songs this month: the same upgrade prompt as adding a song by hand.
        if (body?.code === "SONG_QUOTA") {
          useUsageQuotas().refresh()
          useGlobalEmit(appWideActions.showUpgradeModal, { feature: appWideActions.newSongSearch })
          usePosthogCapture("SONG_QUOTA_REACHED", { source: "pillar" })
        }
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: body?.code ?? `http_${status}` })
        if (isCurrentChat()) notice.value = body?.message ?? "Apply didn't finish. Select Apply to try again."
        return
      }

      // A slide kind this build can't make would fail the same way on every
      // retry, so it isn't kept to finish later: the reason is shown instead.
      let toAdd: PillarSlideToAdd[]
      try {
        toAdd = slidesToAdd(body)
      } catch (error) {
        writePending(null)
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: "unsupported_slide" })
        if (isCurrentChat()) notice.value = error instanceof Error ? error.message : "Apply didn't finish."
        return
      }

      const previous = readPending()
      const pending: PendingApply = {
        draftId,
        version,
        scheduleId: activeSchedule,
        orderSaved: previous?.draftId === draftId && previous.version === version &&
          previous.scheduleId === activeSchedule && previous.orderSaved,
      }
      writePending(pending)
      if (!isCurrentChat()) return
      const slideIds = body.slides.map((slide: { slideId: string }) => slide.slideId)
      if (!pending.orderSaved) {
        applyProgress.value = "Adding the slides"
        await addSlides(toAdd, activeSchedule)
        writePending({ ...pending, orderSaved: true })
      }

      applyProgress.value = "Finishing up"
      const done = await completeWhenSaved(async (ids) => (await post(`/drafts/${draftId}/complete`, { slideIds: ids })).body, slideIds)
      const outcome = describeFinish(done, navigator.onLine)
      if (done.status === "applied" || done.status === "slides_missing") {
        usePosthogCapture("PILLAR_APPLY_COMPLETED", { slides: slideIds.length, saved: done.status === "applied" })
      } else {
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: done.code ?? done.status ?? "finish_failed" })
      }
      writePending(outcome.keepPending ? { ...pending, orderSaved: false } : null)
      if (!isCurrentChat()) return
      const draft = entries.value.findLast((entry) => entry.type === "preview" && entry.preview.draftId === draftId)
      if (draft?.type === "preview") draft.applied = true
      preview.value = null
      if (outcome.text) entries.value.push({ type: "message", role: "pillar", text: outcome.text })
      else notice.value = outcome.notice
    } catch {
      usePosthogCapture("PILLAR_APPLY_FAILED", { reason: "error" })
      if (isCurrentChat()) {
        notice.value = preview.value?.draftId === draftId
          ? "Apply didn't finish. Select Apply to try again."
          : "Apply didn't finish. Reopen Pillar on this schedule to retry."
      }
    } finally {
      applying.value = false
      applyProgress.value = null
    }
  }

  return { chatId, entries, draftIndex, applyProgress, ask, preview, starting, streaming, busy, notice, reset, start, send, answer, apply, resume }
}
