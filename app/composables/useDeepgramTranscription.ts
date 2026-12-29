import { ref, computed, onUnmounted } from 'vue'
import { useAppStore } from '~/store/app'
import { useAuthStore } from '~/store/auth'
import { prewarmScriptureVersion } from '~/composables/useScripture'
import type { TranscriptSegment, BibleReference } from '~/types/transcript'
import { appWideActions, MAX_TRANSCRIPT_SEGMENTS } from '~/utils/constants'
import { planVoiceCommand } from '~/utils/voiceCommands'

interface TranscriptionState {
  isTranscribing: boolean
  isConnecting: boolean
  error: string | null
  segments: TranscriptSegment[]
  currentTranscript: string
  remainingSeconds: number | null
  usedSeconds: number
  /** Free: one lifetime allowance. Teams: weekly, resets Monday. */
  period: 'lifetime' | 'week' | null
  limitSeconds: number | null
}

// Close codes the API uses when it ends a session on purpose. Any other
// close mid-session is treated as a drop and reconnected.
const CLOSE_LIMIT_REACHED = 4001
const CLOSE_PAUSED_TOO_LONG = 4002
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 10_000]
// About three minutes of retrying before giving up.
const MAX_RECONNECT_ATTEMPTS = 20
// 30 s of 16 kHz linear16.
const MAX_BUFFERED_AUDIO_BYTES = 30 * 32_000
// A connection must stay up this long before the retry count starts over. A
// socket that opens and drops straight away would otherwise reset the count
// every time and retry once a second, forever.
const STABLE_CONNECTION_MS = 30_000
// Held audio is replayed at about 5x real time, not in one burst.
const FLUSH_CHUNKS_PER_TICK = 8
const FLUSH_TICK_MS = 50

interface ReferenceMessageMeta {
  isFinal?: boolean
  speechFinal?: boolean
  provisional?: boolean
  correction?: { replacement: string }
  receivedAt?: number
  sentAt?: number
}

/**
 * Composable for Deepgram-powered real-time transcription. Metered by the
 * API: 10 minutes once per church on Free, 180 a week on Teams.
 *
 * Streams microphone audio to the backend WebSocket proxy which relays to
 * Deepgram, then pushes back four kinds of messages over the same connection:
 *   - transcript  (interim + final)
 *   - references  (Bible refs parsed server-side, on each final segment)
 *   - scriptures  (semantic matches; ignored client-side — TranscriptsPanel
 *                  runs its own HTTP scripture search keyed to displayed segments)
 *   - limit_reached / error
 *
 * Control frames sent upstream: KeepAlive (during silence), Pause and Resume
 * (so the server stops metering audio seconds while a session is paused).
 *
 * Performance/reliability features:
 *   - AudioWorklet capture (off the main thread, 32 ms chunks)
 *   - KeepAlive frames during silence to prevent Deepgram timeouts
 *   - Reconnects on its own after a drop, holding up to 30 s of audio so
 *     the words spoken while reconnecting still get transcribed
 *   - Voice commands fire on interim results with a fire-once latch
 */
export default function useDeepgramTranscription() {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const toast = useToast()
  const config = useRuntimeConfig()

  const state = ref<TranscriptionState>({
    isTranscribing: false,
    isConnecting: false,
    error: null,
    segments: [],
    currentTranscript: '',
    remainingSeconds: null,
    usedSeconds: 0,
    period: null,
    limitSeconds: null,
  })

  const micLevel = ref(0)
  const transcriptionSessionId = ref<string>()
  let finalCount = 0
  // Analytics must never interrupt projection, mic release or socket recovery.
  const captureTranscript = (event: string, properties: Record<string, unknown>) => {
    try {
      usePosthogCapture(event, properties)
    } catch {
      // The app context may already be gone during teardown.
    }
  }

  // Lines created since the last clear. `segments` is capped, so analytics
  // read this to report how long the transcript really was.
  const segmentsCreated = ref(0)

  // Pause keeps the socket (and therefore the session/summary) alive while the
  // mic is muted, so a resumed session continues the same transcript.
  const isPaused = ref(false)

  let ws: WebSocket | null = null
  // True once the server has said "ready"; audio sent before that is dropped
  // because the upstream Deepgram socket isn't open yet.
  let socketReady = false

  // A socket that drops mid-service reconnects on its own. Audio captured
  // while reconnecting is held (up to 30 s) and sent to the new session.
  const isReconnecting = ref(false)
  let stopRequested = false
  let reconnectAttempt = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let stableTimer: ReturnType<typeof setTimeout> | null = null
  let flushTimer: ReturnType<typeof setInterval> | null = null
  let bufferedAudio: ArrayBuffer[] = []
  let bufferedBytes = 0
  let audioContext: AudioContext | null = null
  let mediaStream: MediaStream | null = null
  // Allow either an AudioWorkletNode (preferred) or a ScriptProcessorNode (fallback)
  let workletNode: AudioWorkletNode | ScriptProcessorNode | null = null
  let sourceNode: MediaStreamAudioSourceNode | null = null
  let sessionElapsedTimer: ReturnType<typeof setInterval> | null = null
  let usageSyncTimer: ReturnType<typeof setInterval> | null = null
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null
  let lastAudioSentAt = 0
  // Seconds the open socket has counted down. The API only adds a session to
  // the church's usage when its socket closes, so a usage read taken mid-session
  // still shows the minutes as they were at the start. Subtracting this keeps
  // the countdown from snapping back to that figure on every sync.
  let liveSessionSeconds = 0

  // Track navigation and version independently. Deepgram sends cumulative
  // interim text, so "next verse" may later become "next verse in NIV". The
  // latter should add the version without navigating a second time.
  let lastFiredNavigation: string | null = null
  let lastNavigationFiredAt = 0
  let lastFiredVersion: string | null = null
  let lastVersionFiredAt = 0
  const COMMAND_COOLDOWN_MS = 1500

  // Auto-live cooldown — prevents rapid-fire slide switches when the preacher
  // mentions several references in quick succession.
  let lastAutoLiveAt = 0
  let lastAutoLiveReference: string | null = null
  const AUTO_LIVE_COOLDOWN_MS = 1500

  const getAvailableBibleVersionsForVoice = () => {
    const settings = appStore.currentState.settings
    const availableVersions =
      settings.bibleVersions?.filter((version) =>
        version?.isDownloaded || version?.id === settings.defaultBibleVersion
      ) || []

    if (
      settings.defaultBibleVersion &&
      !availableVersions.some((version) => version?.id === settings.defaultBibleVersion)
    ) {
      availableVersions.push({
        id: settings.defaultBibleVersion,
        name: settings.defaultBibleVersion,
        isDownloaded: true,
      })
    }

    return availableVersions
  }

  /**
   * Fire the matching command, with a debounce so the same interim text
   * doesn't trigger repeatedly. Reset the latch when text changes substantially.
   */
  const maybeFireVoiceCommand = (text: string) => {
    if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return

    const plan = planVoiceCommand(text, {
      availableVersions: getAvailableBibleVersionsForVoice(),
      versionCommandsEnabled:
        appStore.currentState.settings.transcriptionVoiceBibleVersionCommands ?? true,
    })

    if (!plan) {
      lastFiredNavigation = null
      lastFiredVersion = null
      return
    }

    const now = Date.now()
    const navigationAlreadyFired =
      !!plan.navigationKey &&
      plan.navigationKey === lastFiredNavigation &&
      now - lastNavigationFiredAt < COMMAND_COOLDOWN_MS
    const versionAlreadyFired =
      !!plan.version &&
      plan.version === lastFiredVersion &&
      now - lastVersionFiredAt < COMMAND_COOLDOWN_MS

    // A navigation action carries any named version with it so the operator
    // window can move and switch translation in a single slide update.
    if (plan.navigationKey && !navigationAlreadyFired) {
      lastFiredNavigation = plan.navigationKey
      lastNavigationFiredAt = now
      if (plan.version) {
        lastFiredVersion = plan.version
        lastVersionFiredAt = now
      }

      if (plan.action === 'goto-verse-number') {
        useGlobalEmit(appWideActions.gotoVerseNumber, {
          verseNumber: plan.verseNumber,
          version: plan.version,
        })
      } else if (plan.action === 'next-verse') {
        useGlobalEmit(appWideActions.nextVerse, { version: plan.version })
      } else if (plan.action === 'previous-verse') {
        useGlobalEmit(appWideActions.previousVerse, { version: plan.version })
      }
      return
    }

    // If an earlier interim already moved the slide, apply only the version
    // newly discovered in the expanded transcript.
    if (plan.version && !versionAlreadyFired) {
      lastFiredVersion = plan.version
      lastVersionFiredAt = now
      useGlobalEmit(appWideActions.changeBibleVersion, plan.version)
    }
  }

  // Reference offsets are relative to the line they were parsed from, so they
  // are only valid on a segment whose text matches that line.
  let pendingServerReferences: BibleReference[] | null = null
  const referencesFitText = (text: string, refs: BibleReference[]) =>
    refs.every(ref =>
      ref.endIndex <= text.length
      && text.slice(ref.startIndex, ref.endIndex).toLowerCase() === ref.text.toLowerCase(),
    )

  const createSegmentFromText = (text: string, refsFromServer?: BibleReference[]) => {
    if (!text?.trim()) return
    const cleaned = text?.trim()

    // Server-parsed references are authoritative when present.
    // Fall back to the client parser only if the server didn't send any —
    // useful during dev/local where the backend may be older.
    // References the server sent while this line was still being spoken wait in
    // `pendingServerReferences`; take them only if they fit this exact text.
    const pending = pendingServerReferences
    pendingServerReferences = null
    const references = refsFromServer && refsFromServer.length > 0
      ? refsFromServer
      : pending && referencesFitText(cleaned, pending)
        ? pending
        : useBibleReferenceParser(cleaned)

    state.value.segments.push({
      id: useObjectID(),
      text: cleaned,
      timestamp: Date.now(),
      bibleReferences: references,
    })
    segmentsCreated.value += 1
    // Keep only the latest lines on screen and in memory.
    const overflow = state.value.segments.length - MAX_TRANSCRIPT_SEGMENTS
    if (overflow > 0) state.value.segments.splice(0, overflow)
    state.value.currentTranscript = ''
  }

  /**
   * Apply references parsed by the server into the most-recent matching segment
   * and automatically go live with the first reference detected.
   *
   * A cooldown prevents rapid-fire slide switches when multiple references are
   * mentioned in quick succession.
   */
  const applyServerReferences = (references: BibleReference[], meta: ReferenceMessageMeta = {}) => {
    if (!references?.length) return

    // Interim references describe the line still being spoken, not the last
    // finished one, so they must not be written onto the previous segment.
    const lastSegment = state.value.segments[state.value.segments.length - 1]
    const lineInProgress = !!state.value.currentTranscript?.trim() && !meta.isFinal && !meta.speechFinal
    const finalForLast = !!(meta.isFinal || meta.speechFinal)
    if (
      lastSegment && !lineInProgress
      && (referencesFitText(lastSegment.text, references)
        || (finalForLast && references.every(ref => ref.endIndex <= lastSegment.text.length)))
    ) {
      lastSegment.bibleReferences = references
      pendingServerReferences = null
    } else {
      pendingServerReferences = references
    }

    // Auto go-live with the first reference if cooldown has elapsed. Repeated
    // interim pushes for the same reference are ignored locally, while a later
    // final result that corrects the provisional reference is allowed through.
    // A chapter-only mention ("Joshua chapter 14") stays a click target: interim
    // text can say the chapter before the verse, and a casual mention should not
    // move the projector. An inferred reference (a verse placed from context) is
    // a click target too: the server guessed which passage it belongs to.
    const firstReference = references.find(reference =>
      !reference.chapterOnly && !reference.inferred &&
      (!meta.correction || reference.shortLabel === meta.correction.replacement)
    )
    if (!firstReference) return

    const nextReference = firstReference.shortLabel
    const isDuplicateReference = nextReference === lastAutoLiveReference
    if (isDuplicateReference) return
    if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return

    const now = Date.now()
    const isFinalCorrection = !meta.provisional && !!lastAutoLiveReference
    if (meta.correction || isFinalCorrection || now - lastAutoLiveAt >= AUTO_LIVE_COOLDOWN_MS) {
      lastAutoLiveAt = now
      lastAutoLiveReference = nextReference
      captureTranscript('TRANSCRIPTION_REFERENCE_AUTO_SELECTED', { reference: nextReference, transcriptionSessionId: transcriptionSessionId.value })
      useGlobalEmit(appWideActions.updateOrCreateBible, nextReference)
    }
  }

  const buildWsUrl = (churchId: string): string => {
    const baseUrl = (config.public.BASE_URL as string) || ''
    const wsBase = baseUrl.replace(/^http/, 'ws')
    const token = useAuthToken().getToken()
    return `${wsBase}/church/${churchId}/transcription/stream?token=${token}`
  }

  /**
   * `neverIncrease` is for the read just after a session ends: the API records
   * the session as its socket closes, and a read that lands first would put
   * back the minutes that were just used.
   */
  const fetchUsage = async ({ neverIncrease = false } = {}) => {
    const churchId = authStore.user?.churchId
    if (!churchId) return
    try {
      const { data } = await useAPIFetch(`/church/${churchId}/transcription/usage`)
      if (data.value) {
        const usage = data.value as {
          used: number
          remaining: number
          limit: number
          period?: 'lifetime' | 'week'
        }
        let remaining = Math.max(0, usage.remaining - liveSessionSeconds)
        let used = usage.used + liveSessionSeconds
        const current = state.value.remainingSeconds
        if (neverIncrease && current !== null && remaining > current) {
          remaining = current
          used = state.value.usedSeconds
        }
        state.value.remainingSeconds = remaining
        state.value.usedSeconds = used
        state.value.limitSeconds = usage.limit
        state.value.period = usage.period ?? 'week'
      }
    } catch (err) {
      console.error('Failed to fetch transcription usage:', err)
    }
  }

  const showLimitReachedToast = (message?: string) => {
    const isLifetime = state.value.period === 'lifetime'
    const minutes = state.value.limitSeconds ? Math.round(state.value.limitSeconds / 60) : null
    toast.add({
      title: isLifetime ? 'Free transcription minutes used' : 'Weekly limit reached',
      description:
        message ||
        (isLifetime
          ? `Your ${minutes ?? 10} free minutes have been used. Upgrade to Teams to keep transcribing.`
          : `You've used this week's ${minutes ?? 180} transcription minutes. They reset on Monday.`),
      icon: 'i-bx-time',
      color: 'amber',
      timeout: 8000,
      ...(isLifetime
        ? {
            actions: [
              {
                label: 'Upgrade to Teams',
                click: () =>
                  useGlobalEmit(appWideActions.showUpgradeModal, {
                    feature: appWideActions.newTranscribe,
                  }),
              },
            ],
          }
        : useSubscription().hasPlanAtLeast('teams_plus')
        ? {}
        : {
            actions: [
              {
                label: 'See Teams Plus',
                click: () =>
                  useGlobalEmit(appWideActions.showUpgradeModal, {
                    feature: 'more-transcription',
                    tier: 'teams_plus',
                  }),
              },
            ],
          }),
    })
  }

  const startTranscription = async () => {
    if (state.value.isTranscribing) {
      toast.add({ title: 'Already transcribing', icon: 'i-bx-info-circle' })
      return
    }

    const churchId = authStore.user?.churchId
    if (!churchId) {
      toast.add({ title: 'Church not found', icon: 'i-bx-error', color: 'red' })
      return
    }

    state.value.isConnecting = true
    state.value.error = null
    stopRequested = false
    reconnectAttempt = 0

    // Request mic permission
    try {
      const deviceId = appStore.currentState.defaultMicrophoneId
      const audioConstraint: MediaStreamConstraints['audio'] = deviceId
        ? { deviceId: { exact: deviceId } }
        : true
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint })
    } catch {
      state.value.isConnecting = false
      state.value.error = 'Microphone permission denied'
      toast.add({
        title: 'Microphone access denied',
        description: 'Please allow microphone access to use transcription',
        icon: 'i-bx-error',
        color: 'red',
      })
      return
    }

    openSocket(churchId)
  }

  /**
   * Opens the transcription socket. Used for the first connection and for
   * every reconnect; the mic and audio pipeline stay up across reconnects.
   */
  const openSocket = (churchId: string) => {
    let socket: WebSocket
    try {
      socket = new WebSocket(buildWsUrl(churchId))
    } catch (err: any) {
      if (isReconnecting.value) {
        scheduleReconnect(churchId)
        return
      }
      state.value.isConnecting = false
      state.value.error = err.message
      toast.add({
        title: 'Failed to start transcription',
        description: err.message,
        icon: 'i-bx-error',
        color: 'red',
      })
      cleanup()
      return
    }
    ws = socket
    socketReady = false
    socket.binaryType = 'arraybuffer'

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)

        if (msg.type === 'ready') {
          transcriptionSessionId.value = msg.sessionId
          finalCount = 0
          // The server read the allowance as this socket opened, so it already
          // counts any earlier session, including one a reconnect replaced.
          liveSessionSeconds = 0
          state.value.remainingSeconds = msg.remainingSeconds
          if (msg.period) state.value.period = msg.period
          if (msg.limit) state.value.limitSeconds = msg.limit
          socketReady = true
          if (stableTimer) clearTimeout(stableTimer)
          stableTimer = setTimeout(() => {
            stableTimer = null
            reconnectAttempt = 0
          }, STABLE_CONNECTION_MS)

          // A reconnected session picks up where the dropped one left off:
          // the mic, timers and transcript are all still running.
          if (isReconnecting.value) {
            isReconnecting.value = false
            if (isPaused.value) sendControlFrame('Pause')
            flushBufferedAudio()
            toast.add({ title: 'Transcription reconnected', icon: 'i-bx-check-circle', timeout: 3000 })
            return
          }

          state.value.isTranscribing = true
          state.value.isConnecting = false

          // Pre-warm the selected scripture version so the first auto-live
          // reference hits a hot cache instead of paying the IndexedDB/index
          // build cost on the critical path.
          prewarmScriptureVersion().catch(() => { })

          sessionElapsedTimer = setInterval(() => {
            if (isPaused.value || !socketReady) return
            if (state.value.remainingSeconds !== null && state.value.remainingSeconds > 0) {
              liveSessionSeconds++
              state.value.remainingSeconds--
              state.value.usedSeconds++
            }
          }, 1000)

          usageSyncTimer = setInterval(() => {
            if (isPaused.value || !socketReady) return
            fetchUsage()
          }, 60_000)

          // KeepAlive — every 5s of true silence, send a frame so Deepgram
          // doesn't time out the upstream socket.
          keepAliveTimer = setInterval(() => {
            if (ws?.readyState !== WebSocket.OPEN) return
            if (Date.now() - lastAudioSentAt > 5_000) {
              ws.send(JSON.stringify({ type: 'KeepAlive' }))
            }
          }, 5_000)

          startAudioCapture()
        } else if (msg.type === 'transcript') {
          if (msg.isFinal || msg.speechFinal) {
            // Some short commands arrive as final-only results, so run the
            // same latched detector here as well as on interim text.
            maybeFireVoiceCommand(msg.transcript ?? '')
            if (msg.isFinal && msg.transcript?.trim()) finalCount++
            const correction = msg.correction
            if (correction) {
              const prior = state.value.segments.at(-correction.distance)
              if (correction.distance > 0 && prior && prior.bibleReferences.at(-1)?.shortLabel === correction.previous) {
                prior.bibleReferences.pop()
              }
              captureTranscript('TRANSCRIPTION_REFERENCE_CORRECTED', {
                previous: correction.previous, transcriptionSessionId: msg.sessionId, segmentId: msg.segmentId,
              })
            }
            createSegmentFromText(msg.transcript ?? '', msg.references)
            const latest = state.value.segments.at(-1)
            if (latest && correction) latest.superseded = correction.previous
            for (const reference of msg.references ?? []) {
              captureTranscript('TRANSCRIPTION_REFERENCE_DETECTED', {
                transcriptionSessionId: msg.sessionId, segmentId: msg.segmentId, reference: reference.shortLabel,
                inferred: !!reference.inferred, chapterOnly: !!reference.chapterOnly,
              })
            }
          } else {
            state.value.currentTranscript = msg.transcript ?? ''
            // Fire voice commands on interim for snappy response
            maybeFireVoiceCommand(msg.transcript ?? '')
          }
        } else if (msg.type === 'references') {
          applyServerReferences(msg.references, {
            isFinal: msg.isFinal,
            speechFinal: msg.speechFinal,
            provisional: msg.provisional,
            correction: msg.correction,
            receivedAt: msg.receivedAt,
            sentAt: msg.sentAt,
          })
        } else if (msg.type === 'limit_reached') {
          if (msg.period) state.value.period = msg.period
          if (msg.limit) state.value.limitSeconds = msg.limit
          state.value.remainingSeconds = 0
          showLimitReachedToast(msg.message)
          stopTranscription()
        } else if (msg.type === 'low_time') {
          // Teams only: a heads-up before the week's minutes run out mid-sermon.
          if (typeof msg.remainingSeconds === 'number') state.value.remainingSeconds = msg.remainingSeconds
          toast.add({
            title: `${msg.minutesLeft} minutes of transcription left this week`,
            description: 'Transcription stops when they run out. They reset on Monday.',
            icon: 'i-bx-time',
            color: 'amber',
            timeout: 8000,
          })
        } else if (msg.type === 'error') {
          state.value.error = msg.message
          toast.add({
            title: 'Transcription error',
            description: msg.message,
            icon: 'i-bx-error',
            color: 'red',
          })
        }
      } catch (err) {
        console.error('Failed to parse WS message:', err)
      }
    }

    socket.onerror = async () => {
      // A drop or failed reconnect mid-session is handled in onclose.
      if (ws !== socket || state.value.isTranscribing) return
      state.value.isConnecting = false
      cleanup()
      // The server refuses a spent allowance at the handshake (HTTP 429),
      // which a browser WebSocket only reports as a bare error. Re-read the
      // usage to tell that apart from a real connection failure.
      await fetchUsage()
      if (state.value.remainingSeconds === 0) {
        showLimitReachedToast()
        return
      }
      state.value.error = 'WebSocket connection error'
      toast.add({
        title: 'Connection error',
        description: 'Failed to connect to transcription service',
        icon: 'i-bx-error',
        color: 'red',
      })
    }

    socket.onclose = async (event) => {
      if (ws !== socket) return
      const wasReady = socketReady
      if (stableTimer) { clearTimeout(stableTimer); stableTimer = null }
      ws = null
      socketReady = false
      finishAnalytics(event.code)
      // The server records this session as the socket closes, so later usage
      // reads include it.
      liveSessionSeconds = 0
      if (stopRequested) return

      if (!state.value.isTranscribing) {
        if (state.value.isConnecting) {
          cleanup()
          state.value.isConnecting = false
        }
        return
      }

      // The server ended the session on purpose; don't fight it.
      if (event.code === CLOSE_LIMIT_REACHED || event.code === CLOSE_PAUSED_TOO_LONG) {
        stopTranscription()
        return
      }

      // Keep the words already on screen before the line is lost.
      if ((state.value.currentTranscript ?? '').trim()) {
        createSegmentFromText(state.value.currentTranscript)
      }

      // A reconnect the server refused may be a spent allowance (HTTP 429).
      if (!wasReady && isReconnecting.value) {
        await fetchUsage()
        if (stopRequested) return
        if (state.value.remainingSeconds === 0) {
          showLimitReachedToast()
          stopTranscription()
          return
        }
      }

      isReconnecting.value = true
      scheduleReconnect(churchId)
    }
  }

  const scheduleReconnect = (churchId: string) => {
    if (reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      toast.add({
        title: 'Transcription stopped',
        description: 'Lost the connection and could not reconnect. Start it again when you are back online.',
        icon: 'i-bx-error',
        color: 'red',
        timeout: 0,
      })
      stopTranscription()
      return
    }
    const delay = RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)]
    reconnectAttempt++
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (stopRequested || !state.value.isTranscribing) return
      openSocket(churchId)
    }, delay)
  }

  /**
   * Sends a captured chunk, or holds it while reconnecting so the words
   * spoken during a short drop still reach the new session.
   */
  const sendAudio = (audio: ArrayBuffer) => {
    if (socketReady && ws?.readyState === WebSocket.OPEN && !flushTimer) {
      ws.send(audio)
      lastAudioSentAt = Date.now()
      return
    }
    // While held audio is replaying, live audio queues behind it to stay in order.
    if (!isReconnecting.value && !flushTimer) return
    bufferedAudio.push(audio)
    bufferedBytes += audio.byteLength
    while (bufferedBytes > MAX_BUFFERED_AUDIO_BYTES && bufferedAudio.length) {
      bufferedBytes -= bufferedAudio.shift()!.byteLength
    }
  }

  const flushBufferedAudio = () => {
    if (flushTimer) clearInterval(flushTimer)
    flushTimer = setInterval(() => {
      if (!(socketReady && ws?.readyState === WebSocket.OPEN)) {
        // Dropped again mid-replay: keep the rest for the next session.
        clearInterval(flushTimer!)
        flushTimer = null
        return
      }
      const batch = bufferedAudio.splice(0, FLUSH_CHUNKS_PER_TICK)
      for (const chunk of batch) {
        bufferedBytes -= chunk.byteLength
        ws.send(chunk)
        lastAudioSentAt = Date.now()
      }
      if (!bufferedAudio.length) {
        bufferedBytes = 0
        clearInterval(flushTimer!)
        flushTimer = null
      }
    }, FLUSH_TICK_MS)
  }

  /**
   * Start AudioWorklet-based capture. The processor runs on a dedicated audio
   * thread and posts ~32 ms Int16 PCM chunks to the main thread, which forwards
   * them over the WebSocket.
   */
  const startAudioCapture = async () => {
    if (!mediaStream || !ws) return

    audioContext = new AudioContext({ sampleRate: 16000 })

    try {
      await audioContext.audioWorklet.addModule('/audio-worklets/transcription-pcm-processor.js')
    } catch (err) {
      console.error('Failed to load AudioWorklet, falling back to ScriptProcessorNode:', err)
      startAudioCaptureFallback()
      return
    }

    // Guard: cleanup() may have nulled these while addModule was awaiting
    if (!audioContext || !mediaStream) return

    sourceNode = audioContext.createMediaStreamSource(mediaStream)
    workletNode = new AudioWorkletNode(audioContext, 'transcription-pcm-processor')

    workletNode.port.onmessage = (e) => {
      const { audio, rms } = e.data as { audio: ArrayBuffer; rms: number }
      if (isPaused.value) {
        micLevel.value = 0
        return
      }
      // RMS of speech peaks around 0.3 — clamp and scale to 0–100
      micLevel.value = Math.min(100, Math.round((rms / 0.3) * 100))

      sendAudio(audio)
    }

    sourceNode.connect(workletNode)
    // We don't connect to destination — we don't want to play the mic back

    // iOS starts an AudioContext suspended whenever the gesture that created it
    // has already resolved — which it has here, behind the getUserMedia prompt
    // and the WebSocket handshake. A suspended context runs no worklet, so the
    // session would connect and then transcribe silence.
    if (audioContext.state === 'suspended') {
      await audioContext.resume().catch(() => { })
    }
  }

  /**
   * Legacy ScriptProcessorNode capture — kept for older browsers that lack
   * AudioWorklet (rare; Chrome/Edge/Firefox/Safari have all shipped it for years).
   */
  const startAudioCaptureFallback = () => {
    if (!mediaStream || !ws || !audioContext) return

    const source = audioContext.createMediaStreamSource(mediaStream)
    const processor = audioContext.createScriptProcessor(2048, 1, 1)

    processor.onaudioprocess = (e) => {
      if (isPaused.value) {
        micLevel.value = 0
        return
      }
      const pcmData = e.inputBuffer.getChannelData(0)
      let sum = 0
      for (let i = 0; i < pcmData.length; i++) sum += (pcmData[i] ?? 0) ** 2
      const rms = Math.sqrt(sum / pcmData.length)
      micLevel.value = Math.min(100, Math.round((rms / 0.3) * 100))

      const int16 = new Int16Array(pcmData.length)
      for (let i = 0; i < pcmData.length; i++) {
        const s = Math.max(-1, Math.min(1, pcmData[i] ?? 0))
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
      }
      sendAudio(int16.buffer)
    }

    source.connect(processor)
    processor.connect(audioContext.destination)
    // Store on the same slots used by the teardown path
    workletNode = processor
    sourceNode = source
  }

  /**
   * Pause without tearing down the session — mutes the mic at source, stops
   * forwarding audio and freezes the countdown. The socket stays open (the
   * KeepAlive timer keeps it warm) so the transcript and its summary remain
   * one continuous session.
   */
  const sendControlFrame = (type: 'Pause' | 'Resume') => {
    if (ws?.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ type }))
  }

  const pauseTranscription = () => {
    if (!state.value.isTranscribing || isPaused.value) return

    // Flush any in-flight interim text so it isn't lost across the pause
    if ((state.value.currentTranscript ?? '')?.trim()) {
      createSegmentFromText(state.value.currentTranscript)
    }

    isPaused.value = true
    mediaStream?.getAudioTracks().forEach((track) => { track.enabled = false })
    micLevel.value = 0
    // Tell the server too — it stops counting audio seconds against the
    // church's weekly allowance and holds the Deepgram connection open.
    sendControlFrame('Pause')
  }

  const resumeTranscription = () => {
    if (!state.value.isTranscribing || !isPaused.value) return

    isPaused.value = false
    sendControlFrame('Resume')
    mediaStream?.getAudioTracks().forEach((track) => { track.enabled = true })
  }

  const stopTranscription = () => {
    if (!state.value.isTranscribing && !state.value.isConnecting) return
    stopRequested = true

    if ((state.value.currentTranscript ?? '')?.trim()) {
      createSegmentFromText(state.value.currentTranscript)
    }

    cleanup()
    state.value.isTranscribing = false
    state.value.isConnecting = false

    // Give the API a moment to record the session before reading usage back.
    setTimeout(() => {
      if (state.value.isTranscribing || state.value.isConnecting) return
      fetchUsage({ neverIncrease: true })
    }, 3000)
  }

  const finishAnalytics = (closeCode?: number) => {
    if (transcriptionSessionId.value) {
      captureTranscript('TRANSCRIPTION_SESSION_COMPLETED', {
        transcriptionSessionId: transcriptionSessionId.value, finalCount,
        elapsedSeconds: liveSessionSeconds, stopRequested, closeCode,
      })
      transcriptionSessionId.value = undefined
    }
  }

  const cleanup = () => {
    finishAnalytics()
    if (sessionElapsedTimer) { clearInterval(sessionElapsedTimer); sessionElapsedTimer = null }
    if (usageSyncTimer) { clearInterval(usageSyncTimer); usageSyncTimer = null }
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null }
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
    if (stableTimer) { clearTimeout(stableTimer); stableTimer = null }
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null }
    isReconnecting.value = false
    reconnectAttempt = 0
    bufferedAudio = []
    bufferedBytes = 0
    liveSessionSeconds = 0

    if (workletNode) {
      try { workletNode.disconnect() } catch { }
      workletNode = null
    }
    if (sourceNode) {
      try { sourceNode.disconnect() } catch { }
      sourceNode = null
    }
    if (audioContext) {
      audioContext.close().catch(() => { })
      audioContext = null
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop())
      mediaStream = null
    }
    if (ws) {
      // Clear the slot first so this socket's onclose knows it was ours.
      const socket = ws
      ws = null
      socketReady = false
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close()
      }
    }
    micLevel.value = 0
    isPaused.value = false
    lastFiredNavigation = null
    lastFiredVersion = null
    lastAutoLiveAt = 0
    lastAutoLiveReference = null
  }

  const clearTranscript = () => {
    state.value.segments = []
    segmentsCreated.value = 0
    state.value.currentTranscript = ''
    toast.add({ title: 'Transcript cleared', icon: 'i-bx-trash' })
  }

  const allBibleReferences = computed(() => {
    const refs: BibleReference[] = []
    for (const segment of state.value.segments) refs.push(...segment.bibleReferences)
    return refs
  })

  const remainingMinutes = computed(() => {
    if (state.value.remainingSeconds === null) return null
    return Math.floor(state.value.remainingSeconds / 60)
  })
  const usedMinutes = computed(() => Math.floor(state.value.usedSeconds / 60))

  // Fetch usage lazily — only when the panel is opened, not on import
  fetchUsage()

  onUnmounted(() => {
    cleanup()
  })

  return {
    isTranscribing: computed(() => state.value.isTranscribing),
    isConnecting: computed(() => state.value.isConnecting),
    transcriptionSessionId,
    isPaused: computed(() => isPaused.value),
    isReconnecting: computed(() => isReconnecting.value),
    error: computed(() => state.value.error),
    segments: computed(() => state.value.segments),
    segmentCount: computed(() => segmentsCreated.value),
    currentTranscript: computed(() => state.value.currentTranscript),
    remainingSeconds: computed(() => state.value.remainingSeconds),
    usedSeconds: computed(() => state.value.usedSeconds),
    usagePeriod: computed(() => state.value.period),
    limitSeconds: computed(() => state.value.limitSeconds),
    remainingMinutes,
    usedMinutes,
    allBibleReferences,
    micLevel: computed(() => micLevel.value),

    startTranscription,
    stopTranscription,
    pauseTranscription,
    resumeTranscription,
    clearTranscript,
    fetchUsage,
  }
}
