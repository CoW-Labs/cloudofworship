import type { Emitter } from "mitt"
import { computed, markRaw, onScopeDispose, ref, type Ref } from "vue"
import { useAppStore } from "~/store/app"
import { appVersionHeaders } from "~/composables/useAppVersion"
import {
  completeWhenSaved,
  describeFinish,
  finishReply,
  onReconnect,
  PillarApplyError,
  PillarConnectionLost,
  streamReplyText,
  waitToReconnect,
  withTimeout,
  readPillarStream,
  slidesToAdd,
  slidesToEdit,
  normalizePillarEdit,
  slidesToMove,
  slidesToRestyle,
  slidesToSwap,
  slidesToSetlist,
  actionsOf,
  type PillarDocument,
  type PillarEvent,
  type PillarPhoto,
  type PillarPhotoPreview,
  type PillarPreview,
  type PillarQuestion,
} from "~/utils/pillar"

/**
 * The Pillar panel's state and its calls to the API.
 *
 * A reply's changes are added to the schedule as soon as it ends, with no tap.
 * That Apply runs in two parts: the server claims
 * and creates the songs and hands back the full songs with reserved slide
 * ids; the panel then builds the slides with the app's own createSongSlide
 * and asks the schedule editor to insert and save them (the
 * `pillar-add-slides` event, handled in PreviewContent), the same way a song
 * added by hand is saved; finally it tells the server the draft is applied.
 */

type PillarAsk = { askId: string; questions: PillarQuestion[] }

/** One of the person's earlier chats on a schedule, as the history list shows it. */
export type PillarChatSummary = { id: string; title: string; updatedAt: string }

export type PillarChatEntry =
  | {
    type: "message"; role: "user" | "pillar"; text: string; attachments?: number; photos?: number; documents?: number; streaming?: boolean
    /** Photos sent from this window, for thumbnails. Never sent to the API, so a reloaded chat shows only the count. */
    previews?: PillarPhotoPreview[]
  }
  | { type: "activity"; steps: string[] }
  | { type: "ask"; ask: PillarAsk }
  | { type: "preview"; preview: PillarPreview; applied?: boolean }

export type PillarAddSlidesRequest = {
  slides: ReturnType<typeof slidesToAdd>
  /** Song slides already in the schedule that should show a different song. */
  swaps?: ReturnType<typeof slidesToSwap>
  /** Setlists already in the schedule that should show other songs, or the same ones in another order. */
  setlists?: ReturnType<typeof slidesToSetlist>
  /** Text and interlude slides already in the schedule that should say something else. */
  edits?: ReturnType<typeof slidesToEdit>
  /** Slides already in the schedule to give a template's look. */
  restyles?: ReturnType<typeof slidesToRestyle>
  /** Slides already in the schedule to move, with their pairs. */
  moves?: ReturnType<typeof slidesToMove>
  done: (error?: unknown) => void
}

// An Apply whose slides may not all be saved yet: kept so the panel can finish
// it next time it opens (Apply returns the same answer again without spending
// anything, and slides already in the schedule are skipped). Per-device
// convenience only, so a missing or blocked localStorage just means no resume.
const PENDING_KEY = "pillar:pending-apply"
type PendingApply = { draftId: string; version: number; scheduleId?: string }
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

// A dropped connection doesn't stop a reply: the server finishes and saves it. How long to keep asking for it: a while
// when the message is known to have arrived, not long when it may never have left the device.
const PICK_UP_MS = 120_000
const PICK_UP_UNSENT_MS = 10_000
const APPLY_TRIES = 4

export const usePillar = (
  scheduleId: Readonly<Ref<string | undefined>>,
  { onReply }: { onReply?: (text: string) => void } = {}
) => {
  const config = useRuntimeConfig()
  const { getToken } = useAuthToken()
  const appStore = useAppStore()
  const nuxtApp = useNuxtApp()
  const pillarActions = usePillarActions()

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
  /** Pillar refused because the church's plan doesn't include it: the panel offers the upgrade. */
  // The plan that would lift the last refusal, or null when an upgrade wouldn't help.
  const needsUpgrade = ref<PaidTier | null>(null)
  /**
   * A New chat the person has opened but not written in yet. It exists only in the panel: the chat is created on the
   * server when the first message is sent, so New chat is instant and an unused one leaves nothing behind.
   */
  const blank = ref(false)
  let startRequest: AbortController | undefined
  let streamRequest: AbortController | undefined
  /** How many of the person's messages the server has, to tell whether one that lost its reply has been answered yet. */
  let savedMessages = 0
  /** What a dropped connection left unfinished, done as soon as the device is back. */
  let unfinished: (() => Promise<void>) | null = null
  /** Changes the plan or a song limit refused: not tried again until the person asks, so the prompt doesn't keep coming back. */
  let refused: string | null = null

  const headers = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${getToken()}`,
    ...appVersionHeaders(),
    ...(config.public.NODE_ENV === "development" ? { "x-dev-token": config.public.DEV_TOKEN as string } : {}),
  })
  const url = (path: string) => `${config.public.BASE_URL}/pillar${path}`

  const get = async (path: string, signal?: AbortSignal) => {
    const response = await fetch(url(path), { method: "GET", headers: headers(), signal })
    const json = await response.json().catch(() => ({}))
    return { status: response.status, body: json }
  }

  const post = async (path: string, body: unknown, signal?: AbortSignal) => {
    const response = await fetch(url(path), { method: "POST", headers: headers(), body: JSON.stringify(body), signal })
    const json = await response.json().catch(() => ({}))
    return { status: response.status, body: json }
  }

  /** A request that's safe to repeat, tried again when the connection drops. */
  const postAgain = async (path: string, body: unknown) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const answer = await post(path, body)
        // The try that lost its answer can still be running.
        if (attempt === 1 || attempt === APPLY_TRIES || answer.body?.code !== "APPLY_IN_PROGRESS") return answer
      } catch {
        if (attempt === APPLY_TRIES) throw new PillarConnectionLost()
      }
      await waitToReconnect(2000 * attempt)
    }
  }

  const showPreview = (draft: PillarPreview, refreshed = false) => {
    preview.value = draft
    usePosthogCapture("PILLAR_PREVIEW_SHOWN", {
      items: draft.items.length,
      newSongs: draft.items.filter((item) => item.kind === "newSong").length,
      refreshed,
    })
    entries.value.push({ type: "preview", preview: draft })
  }

  /** Shows the changes as the server placed them again, on the card already in the chat. */
  const replacePreview = (draft: PillarPreview) => {
    preview.value = draft
    const card = entries.value.findLast((entry) => entry.type === "preview" && entry.preview.draftId === draft.draftId)
    if (card?.type === "preview") card.preview = draft
    else entries.value.push({ type: "preview", preview: draft })
  }

  const onEvent = (event: PillarEvent) => {
    switch (event.type) {
      case "progress": {
        const latest = entries.value.at(-1)
        if (latest?.type === "activity") latest.steps.push(event.text)
        else entries.value.push({ type: "activity", steps: [event.text] })
        break
      }
      case "ask":
        ask.value = { askId: event.askId, questions: event.questions }
        entries.value.push({ type: "ask", ask: ask.value })
        usePosthogCapture("PILLAR_QUESTION_SHOWN", { questions: event.questions.length, kind: event.questions[0]?.kind })
        break
      case "preview":
        showPreview({ draftId: event.draftId, version: event.version, items: event.items })
        break
      case "messageDelta":
        streamReplyText(entries.value, event.text)
        break
      case "message":
        finishReply(entries.value, event.text)
        onReply?.(event.text)
        break
      case "help":
        // The PRD's goal: over 90% of how-to questions answered from the help.
        usePosthogCapture("PILLAR_HOWTO_ASKED", { answered: event.answered })
        break
      case "error":
        notice.value = event.message
        usePosthogCapture("PILLAR_REPLY_FAILED", { reason: event.code })
        break
    }
  }

  /** The person's earlier chats on this schedule, newest first, for the history list. */
  const chats = ref<PillarChatSummary[]>([])
  const loadingChats = ref(false)

  let historyRequest = 0
  const loadChats = async (signal?: AbortSignal): Promise<PillarChatSummary[]> => {
    const activeSchedule = scheduleId.value
    if (!activeSchedule) return []
    const request = ++historyRequest
    loadingChats.value = true
    try {
      const { status, body } = await get(`/chats?scheduleId=${encodeURIComponent(activeSchedule)}`, signal)
      if (request !== historyRequest || activeSchedule !== scheduleId.value) return []
      chats.value = status === 200 && Array.isArray(body?.chats) ? body.chats : []
    } catch {
      // History is a convenience: a failed load leaves the list empty rather than blocking the chat.
      if (request === historyRequest) chats.value = []
    } finally {
      if (request === historyRequest) loadingChats.value = false
    }
    return chats.value
  }

  /** The most recent earlier chat on this schedule, to pick up where the person was. Leaves the history list alone. */
  const latestChat = async (signal?: AbortSignal): Promise<PillarChatSummary | undefined> => {
    try {
      const { status, body } = await get(`/chats?scheduleId=${encodeURIComponent(scheduleId.value ?? "")}&limit=1`, signal)
      return status === 200 && Array.isArray(body?.chats) ? body.chats[0] : undefined
    } catch {
      return undefined
    }
  }

  /** Opens a chat that already has messages: its messages come back, and a question still waiting is asked again. */
  const openChat = async (id: string, { skipFull = false }: { skipFull?: boolean } = {}, signal?: AbortSignal) => {
    try {
      const { status, body } = await get(`/chats/${encodeURIComponent(id)}`, signal)
      if (signal?.aborted || status !== 200 || !Array.isArray(body?.entries)) return false
      // A chat at its length limit can be read, but a new message would only be refused: start a fresh one instead.
      if (skipFull && body.full) return false
      chatId.value = id
      blank.value = false
      entries.value = body.entries
      ask.value = body.ask ?? null
      preview.value = null
      needsUpgrade.value = null
      unfinished = null
      savedMessages = sentIn(body.entries)
      // Changes that never reached the schedule. They wait for a tap here: the service may have moved on since.
      if (body.draft?.items?.length) {
        preview.value = body.draft
        entries.value.push({ type: "preview", preview: body.draft })
      }
      return true
    } catch {
      return false
    }
  }

  const sentIn = (list: PillarChatEntry[]) => list.filter((entry) => entry.type === "message" && entry.role === "user").length

  /** Switches to one of the earlier chats from the history list. */
  const switchChat = async (id: string) => {
    if (busy.value || starting.value || id === chatId.value) return false
    const request = (startRequest = new AbortController())
    starting.value = true
    notice.value = null
    try {
      const opened = await openChat(id, {}, request.signal)
      if (opened) usePosthogCapture("PILLAR_CHAT_OPENED", { messages: entries.value.length })
      else if (!request.signal.aborted) notice.value = "That chat couldn't be opened. Try again."
      return opened
    } finally {
      if (startRequest === request) {
        starting.value = false
        startRequest = undefined
      }
    }
  }

  const reset = () => {
    ++historyRequest
    loadingChats.value = false
    chats.value = []
    startRequest?.abort()
    streamRequest?.abort()
    starting.value = false
    streaming.value = false
    chatId.value = null
    blank.value = false
    entries.value = []
    ask.value = null
    preview.value = null
    applyProgress.value = null
    notice.value = null
    unfinished = null
    savedMessages = 0
  }
  const stopReconnect = onReconnect(() => {
    if (busy.value || starting.value) return
    const finish = unfinished
    unfinished = null
    void finish?.()
  })
  onScopeDispose(() => {
    stopReconnect()
    reset()
  })

  /** Opens an empty chat at once, with no call to the server; the chat is created by the first message. */
  const newChat = () => {
    if (busy.value || starting.value || !scheduleId.value) return false
    startRequest?.abort()
    startRequest = undefined
    chatId.value = null
    unfinished = null
    savedMessages = 0
    blank.value = true
    entries.value = []
    ask.value = null
    preview.value = null
    notice.value = null
    needsUpgrade.value = null
    return true
  }

  let restoring: Promise<boolean> | undefined

  /**
   * Loads the latest earlier chat in the background, as soon as the schedule is known, so it's already there when the
   * panel opens. Starts nothing new: with no earlier chat the panel just waits to be opened.
   */
  const restore = () => {
    if (chatId.value || starting.value || busy.value || restoring || !scheduleId.value) return restoring ?? Promise.resolve(!!chatId.value)
    const request = (startRequest = new AbortController())
    const forSchedule = scheduleId.value
    const attempt = (async () => {
      const latest = await latestChat(request.signal)
      if (!latest || request.signal.aborted || scheduleId.value !== forSchedule || chatId.value) return false
      const opened = await openChat(latest.id, { skipFull: true }, request.signal)
      if (opened) usePosthogCapture("PILLAR_CHAT_RESUMED", { messages: entries.value.length, askWaiting: !!ask.value })
      return opened
    })()
    restoring = attempt.finally(() => {
      restoring = undefined
      if (startRequest === request) startRequest = undefined
    })
    return restoring
  }

  /**
   * Gets a chat on the schedule that's open: the latest earlier one with room left, so a reload or a closed panel
   * picks up where the person was, or a new one. `fresh` skips the earlier chats, for the New chat button.
   */
  const start = async ({ fresh = blank.value, keepEntries = false }: { fresh?: boolean; keepEntries?: boolean } = {}) => {
    const activeSchedule = scheduleId.value
    if (!fresh && chatId.value) return true
    const pending = !fresh && restoring
    if (pending && (await pending)) return true
    if (scheduleId.value !== activeSchedule) return false
    if (!activeSchedule || starting.value || busy.value) return false
    const request = (startRequest = new AbortController())
    starting.value = true
    notice.value = null
    try {
      if (!fresh && !pending) {
        // Quietly: the list of chats is only loaded when the person opens it, and the home view shows no loader.
        const latest = await latestChat(request.signal)
        if (request.signal.aborted) return false
        if (latest && (await openChat(latest.id, { skipFull: true }, request.signal))) {
          usePosthogCapture("PILLAR_CHAT_RESUMED", { messages: entries.value.length, askWaiting: !!ask.value })
          return true
        }
        if (request.signal.aborted) return false
      }
      const { status, body } = await post("/chats", { scheduleId: activeSchedule }, request.signal)
      if (request.signal.aborted) return false
      if (status !== 201 || typeof body?.chatId !== "string") {
        notice.value = body?.message ?? "Pillar isn't available right now."
        needsUpgrade.value = body?.code === "PILLAR_UPGRADE" ? "teams" : null
        usePosthogCapture("PILLAR_START_FAILED", { reason: body?.code ?? `http_${status}` })
        return false
      }
      chatId.value = body.chatId
      savedMessages = 0
      blank.value = false
      needsUpgrade.value = null
      if (!keepEntries) entries.value = []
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

  /**
   * Gets a reply whose connection dropped. The server finishes a reply with nobody listening and saves it with its
   * changes, so this asks for the chat until the message has been answered, then shows the reply and returns the changes.
   */
  const pickUpReply = async (expected: number, reason: "network" | "interrupted", ms: number, signal: AbortSignal): Promise<PillarPreview | null> => {
    const chat = chatId.value
    onEvent({ type: "progress", text: "Reconnecting" })
    const giveUpAt = Date.now() + ms
    let neverArrived = false
    for (let wait = 1000; ; wait = Math.min(wait * 1.5, 5000)) {
      const { status, body } = await get(`/chats/${encodeURIComponent(chat ?? "")}`, signal).catch(() => ({ status: 0, body: null }))
      if (signal.aborted) return null
      if (status === 200 && body?.answered && Array.isArray(body.entries) && sentIn(body.entries) >= expected) {
        savedMessages = sentIn(body.entries)
        return showPickedUp(body)
      }
      neverArrived = status === 200 && Array.isArray(body?.entries) && sentIn(body.entries) < expected
      // An API from before `answered` can't say, so there's nothing to wait for.
      if (Date.now() >= giveUpAt || (status === 200 && typeof body?.answered !== "boolean")) break
      await waitToReconnect(wait, signal)
      if (signal.aborted) return null
    }
    usePosthogCapture("PILLAR_REPLY_FAILED", { reason })
    notice.value =
      reason === "interrupted"
        ? "The reply was interrupted. You can ask Pillar to continue."
        : "Pillar couldn't be reached. Check your connection and try again."
    // The server never got the message, so no reply is coming: they can send it again.
    if (neverArrived) return null
    unfinished = async () => {
      if (chat !== chatId.value) return
      await addToSchedule(await whileStreaming((again) => pickUpReply(expected, reason, PICK_UP_UNSENT_MS, again)))
    }
    return null
  }

  /** Shows what the panel missed of a reply. Whatever had arrived before the connection dropped isn't shown twice. */
  const showPickedUp = (body: { entries: PillarChatEntry[]; ask: PillarAsk | null; draft: PillarPreview | null }) => {
    const thisTurn = (list: PillarChatEntry[]) => list.slice(list.findLastIndex((entry) => entry.type === "message" && entry.role === "user") + 1)
    const reply = thisTurn(body.entries).flatMap((entry) => (entry.type === "message" ? [entry.text] : [])).join("\n\n")
    const shown = thisTurn(entries.value).some((entry) => entry.type === "message" && !entry.streaming && entry.text.trim() === reply.trim())
    if (reply && !shown) onEvent({ type: "message", text: reply })
    const { draft } = body
    if (draft && (preview.value?.draftId !== draft.draftId || preview.value.version !== draft.version)) onEvent({ type: "preview", ...draft })
    if (body.ask && ask.value?.askId !== body.ask.askId) onEvent({ type: "ask", ...body.ask })
    if (!reply && !draft && !body.ask) notice.value = "The reply was interrupted. You can ask Pillar to continue."
    return draft?.items.length ? draft : null
  }

  /** Runs something that waits on a reply, with the panel showing it's working. */
  const whileStreaming = async <T>(work: (signal: AbortSignal) => Promise<T>) => {
    const request = (streamRequest = new AbortController())
    streaming.value = true
    notice.value = null
    needsUpgrade.value = null
    unfinished = null
    try {
      return await work(request.signal)
    } finally {
      if (streamRequest === request) {
        streaming.value = false
        streamRequest = undefined
      }
    }
  }

  /** Streams a reply, and returns the changes it made when it finished cleanly, for adding to the schedule. */
  const stream = (body: unknown) => whileStreaming(async (signal): Promise<PillarPreview | null> => {
    const expected = savedMessages + 1
    let arrived = false
    let finished = false
    let failed = false
    let changes: PillarPreview | null = null
    let reason: "network" | "interrupted" = "interrupted"
    try {
      const response = await fetch(url(`/chats/${chatId.value}/messages`), {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
        signal,
      })
      if (!response.ok || !response.body) {
        const json = await response.json().catch(() => ({}))
        if (!signal.aborted) {
          notice.value = json?.message ?? "Pillar couldn't reply just now. Please try again."
          // Photos and PDFs of notes are part of Teams Plus. The API decides, because
          // churches invited to the beta keep them on Teams.
          if (json?.code === "NOTES_UPGRADE") {
            needsUpgrade.value = "teams_plus"
            useGlobalEmit(appWideActions.showUpgradeModal, { feature: "pillar-notes", tier: "teams_plus" })
            usePosthogCapture("TEAMS_FEATURE_BLOCKED", { feature: "pillar-notes", stage: "commit", requiredTier: "teams_plus" })
          }
          usePosthogCapture("PILLAR_REPLY_FAILED", { reason: json?.code ?? `http_${response.status}` })
        }
        return null
      }
      arrived = true
      await readPillarStream(response.body, (event) => {
        finished ||= event.type === "done" || event.type === "error"
        failed ||= event.type === "error"
        if (event.type === "preview" && event.items.length) changes = { draftId: event.draftId, version: event.version, items: event.items }
        onEvent(event)
      }, signal)
    } catch {
      reason = "network"
    }
    if (signal.aborted || failed) return null
    if (finished) {
      savedMessages = expected
      return changes
    }
    // A reply cut off may have stopped between changes, so nothing is added until the server says it's finished.
    return await pickUpReply(expected, reason, arrived ? PICK_UP_MS : PICK_UP_UNSENT_MS, signal)
  })

  /**
   * Sends a message, with any pasted text as attachments and any photos and PDFs of notes. `spoken` when it was
   * dictated, so Pillar allows for misheard names; `corrected` when the person changed the words before sending.
   */
  const send = async (text: string, attachments: string[] = [], photos: PillarPhoto[] = [], previews?: PillarPhotoPreview[], documents: PillarDocument[] = [], spoken?: { corrected: boolean }) => {
    if (busy.value || starting.value || (!chatId.value && !blank.value)) return false
    const message: PillarChatEntry = {
      type: "message", role: "user", text, attachments: attachments.length || undefined, photos: photos.length || undefined, documents: documents.length || undefined,
      previews: previews?.length ? markRaw(previews) : undefined,
    }
    // The message shows at once; a New chat that hasn't been created yet is created now, behind it.
    entries.value.push(message)
    if (!chatId.value && !(await start({ fresh: true, keepEntries: true }))) {
      entries.value = entries.value.filter((entry) => entry !== message)
      return false
    }
    usePosthogCapture("PILLAR_MESSAGE_SENT", { attachments: attachments.length, photos: photos.length, documents: documents.length, spoken: !!spoken, ...(spoken ? { corrected: spoken.corrected } : {}) })
    // Typing instead of tapping answers the question in words; the card closes.
    if (ask.value) usePosthogCapture("PILLAR_QUESTION_SKIPPED", { questions: ask.value.questions.length })
    ask.value = null
    await addToSchedule(await stream({ text, attachments, ...(spoken ? { spoken: true } : {}), ...liveSlide(), ...(photos.length ? { images: photos } : {}), ...(documents.length ? { documents } : {}) }))
    return true
  }

  /** The slide on the projector now, so Pillar asks before changing what the congregation is looking at. */
  const liveSlide = () => {
    const liveSlideId = appStore.currentState?.liveSlideId
    return liveSlideId ? { liveSlideId: String(liveSlideId) } : {}
  }

  /** Sends the buttons the user tapped. */
  const answer = async (choices: Record<string, string>, method: "tap" | "button" = "button") => {
    if (!chatId.value || !ask.value || busy.value || starting.value) return
    const labels = ask.value.questions.map((question) => question.options.find((option) => option.id === choices[question.id])?.label)
    entries.value.push({ type: "message", role: "user", text: labels.filter(Boolean).join(" · ") })
    const { askId } = ask.value
    usePosthogCapture("PILLAR_QUESTION_ANSWERED", { questions: ask.value.questions.length, method })
    ask.value = null
    await addToSchedule(await stream({ answer: { askId, choices }, ...liveSlide() }))
  }

  /** Asks the schedule editor to insert and save the new slides, and waits until it has. */
  const addSlides = (
    slides: PillarAddSlidesRequest["slides"],
    swaps: PillarAddSlidesRequest["swaps"] = [],
    edits: PillarAddSlidesRequest["edits"] = [],
    restyles: PillarAddSlidesRequest["restyles"] = [],
    moves: PillarAddSlidesRequest["moves"] = [],
    setlists: PillarAddSlidesRequest["setlists"] = []
  ) =>
    withTimeout(
      new Promise<void>((resolve, reject) => {
        const emitter = (nuxtApp.$emitter || appStore.currentState.emitter) as Emitter<any>
        const request: PillarAddSlidesRequest = { slides, swaps, setlists, edits, restyles, moves, done: (error) => (error ? reject(error) : resolve()) }
        emitter.emit(appWideActions.pillarAddSlides, request)
      }),
      ADD_SLIDES_TIMEOUT_MS,
      "The schedule didn't answer."
    )

  /** Adds a reply's changes to the schedule as soon as it ends: there is no Apply step. */
  const addToSchedule = async (changes: PillarPreview | null) => {
    if (changes && chatId.value && refused !== `${changes.draftId}:${changes.version}`) await applyDraft(changes.draftId, changes.version, false)
  }

  /** Tries again to add changes that didn't make it into the schedule. */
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

  const applyDraft = async (draftId: string, version: number, resumed: boolean, placedAgain = false): Promise<void> => {
    const activeSchedule = scheduleId.value
    const activeChat = chatId.value
    const isCurrentChat = () => activeSchedule === scheduleId.value && activeChat === chatId.value
    applying.value = true
    notice.value = null
    unfinished = null
    refused = null
    usePosthogCapture("PILLAR_APPLY_ATTEMPTED", { resumed })
    // Kept before the first request: if its answer is lost, the changes can still be added later.
    writePending({ draftId, version, scheduleId: activeSchedule })
    try {
      applyProgress.value = "Getting everything ready"
      const { status, body } = await postAgain(`/drafts/${draftId}/apply`, { version })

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
        if (!isCurrentChat()) return
        // The server has placed the changes on the schedule as it is now: show that, and add them once more.
        replacePreview({ draftId, version: body.version, items: body.preview.items })
        if (!placedAgain) {
          applying.value = false
          return await applyDraft(draftId, body.version, resumed, true)
        }
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: "schedule_kept_changing" })
        notice.value = "These changes weren't added because the schedule kept changing. Select Try again."
        return
      }
      if (status !== 200) {
        // A refusal won't change on its own; anything else is worth finishing the next time Pillar opens.
        if (status < 500 && body?.code !== "APPLY_IN_PROGRESS") {
          writePending(null)
          refused = `${draftId}:${version}`
        }
        // Out of library songs this month: the same upgrade prompt as adding a song by hand.
        if (body?.code === "SONG_QUOTA") {
          useUsageQuotas().refresh()
          useGlobalEmit(appWideActions.showUpgradeModal, { feature: appWideActions.newSongSearch })
          usePosthogCapture("SONG_QUOTA_REACHED", { source: "pillar" })
        }
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: body?.code ?? `http_${status}` })
        if (isCurrentChat()) notice.value = body?.message ?? "These changes weren't added to the schedule. Select Try again."
        return
      }

      if (!isCurrentChat()) return
      applyProgress.value = "Adding the slides"
      const slideIds = body.slides.map((slide: { slideId: string }) => slide.slideId)
      const edits = slidesToEdit(body, draftId, version)
      const setlists = slidesToSetlist(body)
      const actions = actionsOf(body)
      // Alerts and stage countdowns first: one the plan doesn't include stops Apply before any slide changes. Each
      // runs once per id, so trying Apply again doesn't show an alert twice or restart a countdown.
      pillarActions.runForSchedule(actions)
      await addSlides(slidesToAdd(body), slidesToSwap(body), edits, slidesToRestyle(body), slidesToMove(body), setlists)

      applyProgress.value = "Finishing up"
      const done = await completeWhenSaved(async (ids) => (await postAgain(`/drafts/${draftId}/complete`, { slideIds: ids })).body, slideIds).catch((error) => {
        // The slides are in; only the server's last note of it is missing, and it's finished the next time Pillar opens.
        if (error instanceof PillarConnectionLost) return { status: "slides_missing" } as Awaited<ReturnType<typeof completeWhenSaved>>
        throw error
      })
      const outcome = describeFinish(done, navigator.onLine)
      if (done.status === "applied" || done.status === "slides_missing") {
        const changes = edits.map(({ edit }) => normalizePillarEdit(edit))
        usePosthogCapture("PILLAR_APPLY_COMPLETED", {
          slides: slideIds.length,
          edits: changes.length,
          // Edits that changed how a slide looks or is laid out, not only its words.
          restyled: changes.filter((edit) => edit.template || edit.style || edit.background || edit.boxes || edit.addBoxes || edit.autoLayout).length,
          editTypes: [...new Set(changes.map((edit) => edit.type))],
          // Setlists whose songs changed (added, taken out or reordered).
          setlistEdits: setlists.length,
          // What Pillar did outside the schedule.
          alerts: actions.filter((action) => action.kind === "alert").length,
          alertsLive: actions.filter((action) => action.kind === "alert" && action.live).length,
          stageCountdowns: actions.filter((action) => action.kind === "stageCountdown").length,
          newSchedules: actions.filter((action) => action.kind === "newSchedule").length,
          saved: done.status === "applied",
        })
      } else {
        usePosthogCapture("PILLAR_APPLY_FAILED", { reason: done.code ?? done.status ?? "finish_failed" })
      }
      if (!outcome.keepPending) writePending(null)
      if (!isCurrentChat()) return
      // Changes that waited for a later reply are on an earlier card as well.
      for (const entry of entries.value) if (entry.type === "preview" && entry.preview.draftId === draftId) entry.applied = true
      preview.value = null
      if (outcome.text) entries.value.push({ type: "message", role: "pillar", text: outcome.text })
      else notice.value = outcome.notice
      // Last, because opening another schedule moves the panel on to that schedule's chat.
      if (done.status === "applied" || done.status === "slides_missing") pillarActions.openNewSchedules(actions)
    } catch (error) {
      const known = error instanceof PillarApplyError ? error : null
      const lost = error instanceof PillarConnectionLost
      usePosthogCapture("PILLAR_APPLY_FAILED", { reason: lost ? "network" : known?.reason ?? "error" })
      if (isCurrentChat()) {
        notice.value = lost
          ? "The connection dropped, so these changes aren't in the schedule yet. They'll go in when you're back online."
          : known?.message ?? "These changes weren't added to the schedule. Select Try again."
        if (lost) unfinished = async () => { if (isCurrentChat()) await applyDraft(draftId, version, true) }
      }
    } finally {
      applying.value = false
      applyProgress.value = null
    }
  }

  /** The open schedule, whose song titles dictation should expect. */
  const dictationSchedule = () => (/^[0-9a-f]{24}$/i.test(scheduleId.value ?? "") ? scheduleId.value : undefined)

  /** Where dictation streams to. The token goes in the first message, not the address. */
  const dictationStream = () => ({
    url: url("/dictation/stream").replace(/^http/, "ws"),
    token: getToken() ?? "",
    scheduleId: dictationSchedule(),
  })

  /** Turns a recorded clip into text on the server, when streaming it didn't work. */
  const dictate = async (clip: Blob, timeoutMs: number): Promise<string> => {
    const query = new URLSearchParams({ language: navigator.language || "en", ...(dictationSchedule() ? { scheduleId: dictationSchedule()! } : {}) })
    const response = await fetch(url(`/dictation?${query}`), {
      method: "POST",
      headers: { ...headers(), "Content-Type": clip.type || "audio/webm" },
      body: clip,
      signal: AbortSignal.timeout(timeoutMs),
    })
    const json = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw Object.assign(new Error(json?.message ?? "Pillar couldn't hear that. Try again, or type it."), { code: json?.code ?? `http_${response.status}` })
    }
    return String(json.text ?? "")
  }

  return { chatId, entries, applyProgress, ask, preview, starting, streaming, busy, notice, needsUpgrade, chats, loadingChats, loadChats, switchChat, restore, reset, newChat, blank, start, send, answer, apply, resume, dictate, dictationStream }
}
