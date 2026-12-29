import { ref, computed, onUnmounted } from 'vue'
import { useAppStore } from '~/store/app'
import type { TranscriptSegment, BibleReference } from '~/types/transcript'
import { appWideActions, MAX_TRANSCRIPT_SEGMENTS } from '~/utils/constants'
import {
  planVoiceCommand,
  type VoiceCommandPlan,
} from '~/utils/voiceCommands'

interface TranscriptionState {
  isTranscribing: boolean
  isConnecting: boolean
  error: string | null
  segments: TranscriptSegment[]
  currentTranscript: string
}

// Type definitions for Web Speech API
interface SpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onaudiostart: ((this: SpeechRecognition, ev: Event) => any) | null
  onaudioend: ((this: SpeechRecognition, ev: Event) => any) | null
  onend: ((this: SpeechRecognition, ev: Event) => any) | null
  onerror: ((this: SpeechRecognition, ev: SpeechRecognitionErrorEvent) => any) | null
  onnomatch: ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => any) | null
  onresult: ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => any) | null
  onsoundstart: ((this: SpeechRecognition, ev: Event) => any) | null
  onsoundend: ((this: SpeechRecognition, ev: Event) => any) | null
  onspeechend: ((this: SpeechRecognition, ev: Event) => any) | null
  onspeechstart: ((this: SpeechRecognition, ev: Event) => any) | null
  onstart: ((this: SpeechRecognition, ev: Event) => any) | null
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string
  message: string
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number
  results: SpeechRecognitionResultList
}

interface SpeechRecognitionResultList {
  length: number
  item(index: number): SpeechRecognitionResult
  [index: number]: SpeechRecognitionResult
}

interface SpeechRecognitionResult {
  isFinal: boolean
  length: number
  item(index: number): SpeechRecognitionAlternative
  [index: number]: SpeechRecognitionAlternative
}

interface SpeechRecognitionAlternative {
  transcript: string
  confidence: number
}

interface SpeechRecognitionConstructor {
  new(): SpeechRecognition
}

declare global {
  interface Window {
    SpeechRecognition: SpeechRecognitionConstructor
    webkitSpeechRecognition: SpeechRecognitionConstructor
  }
}

/**
 * Composable for real-time sermon transcription.
 *
 * Every plan uses Deepgram via the backend WebSocket proxy. The API meters it:
 * 10 minutes once per church on Free, 180 minutes a week on Teams.
 *
 * The Web Speech engine below is no longer selected. Free churches used to get
 * it (offline, unlimited) in place of Deepgram; they now get a real taste of
 * Deepgram instead, and an upgrade prompt when it is spent.
 *
 * The composable auto-detects the plan and delegates to the appropriate engine.
 * The returned API surface is identical for both engines so the UI doesn't change.
 */
export default function useSermonTranscription() {
  const appStore = useAppStore()
  const toast = useToast()

  const { isTeamsPlan } = useSubscription()
  // Kept as a computed so the engine switch below stays in one place if a
  // second engine is ever brought back.
  const useDeepgramEngine = computed(() => true)

  // Lazily create the Deepgram composable so FREE users don't trigger
  // its initialisation (which fires an API request for usage stats).
  let deepgramInstance: ReturnType<typeof useDeepgramTranscription> | null = null
  const getDeepgram = () => {
    if (!deepgramInstance) {
      deepgramInstance = useDeepgramTranscription()
    }
    return deepgramInstance
  }
  const deepgram = new Proxy({} as ReturnType<typeof useDeepgramTranscription>, {
    get(_target, prop, receiver) {
      return Reflect.get(getDeepgram(), prop, receiver)
    },
  })

  // State
  const state = ref<TranscriptionState>({
    isTranscribing: false,
    isConnecting: false,
    error: null,
    segments: [],
    currentTranscript: '',
  })

  // Web Speech API recognition instance
  let recognition: SpeechRecognition | null = null
  // Remembers the passage being read, so a bare "verse 26" can be placed
  let referenceTracker = createReferenceTracker()
  let finalTranscriptBuffer = ''

  // Paused sessions keep `isTranscribing` true so the transcript (and its
  // summary) stays one continuous session; only the mic goes quiet.
  const isPausedLocal = ref(false)

  // Mic level for the free (Web Speech) path — AnalyserNode driven
  const micLevel = ref(0)
  let analyserContext: AudioContext | null = null
  let analyserNode: AnalyserNode | null = null
  let analyserStream: MediaStream | null = null
  let analyserRaf: number | null = null

  const startMicAnalyser = async () => {
    // Guard against multiple concurrent analyser instances (e.g. from recognition restarts)
    if (analyserRaf !== null || analyserContext !== null) return

    try {
      const deviceId = appStore.currentState.defaultMicrophoneId
      const audioConstraint: MediaStreamConstraints['audio'] = deviceId
        ? { deviceId: { exact: deviceId } }
        : true
      analyserStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint })
      analyserContext = new AudioContext()
      const source = analyserContext.createMediaStreamSource(analyserStream)
      analyserNode = analyserContext.createAnalyser()
      analyserNode.fftSize = 256
      source.connect(analyserNode)

      const dataArray = new Uint8Array(analyserNode.frequencyBinCount)
      const tick = () => {
        analyserNode!.getByteTimeDomainData(dataArray)
        // Compute RMS from waveform data (values 0–255, centre at 128)
        let sum = 0
        for (let i = 0; i < dataArray.length; i++) {
          const v = ((dataArray[i] ?? 128) - 128) / 128
          sum += v * v
        }
        const rms = Math.sqrt(sum / dataArray.length)
        micLevel.value = Math.min(100, Math.round((rms / 0.3) * 100))
        analyserRaf = requestAnimationFrame(tick)
      }
      analyserRaf = requestAnimationFrame(tick)
    } catch {
      // Analyser is best-effort; silence errors so the main flow isn't affected
    }
  }

  const stopMicAnalyser = () => {
    if (analyserRaf !== null) {
      cancelAnimationFrame(analyserRaf)
      analyserRaf = null
    }
    analyserNode?.disconnect()
    analyserNode = null
    analyserContext?.close().catch(() => { })
    analyserContext = null
    analyserStream?.getTracks().forEach((t) => t.stop())
    analyserStream = null
    micLevel.value = 0
  }

  /**
   * Check if Web Speech API is supported
   */
  const isSpeechRecognitionSupported = (): boolean => {
    return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window
  }

  /**
   * Fire the planned command. A navigation action carries any named version
   * with it, so "the next verse in amplified version" moves and switches
   * translation in a single slide update instead of racing two events.
   */
  const executeVoiceCommand = (plan: VoiceCommandPlan) => {
    if (plan.action === 'goto-verse-number') {
      useGlobalEmit(appWideActions.gotoVerseNumber, {
        verseNumber: plan.verseNumber,
        version: plan.version,
      })
    } else if (plan.action === 'next-verse') {
      useGlobalEmit(appWideActions.nextVerse, { version: plan.version })
    } else if (plan.action === 'previous-verse') {
      useGlobalEmit(appWideActions.previousVerse, { version: plan.version })
    } else {
      useGlobalEmit(appWideActions.changeBibleVersion, plan.version)
    }
    console.log(`Voice command: ${plan.key}`)
  }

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
   * Start transcription session.
   * Teams plan → Deepgram (AI, 60 min/week limit).
   * Free plan  → Web Speech API (offline, no limit).
   */
  const startTranscription = async () => {
    if (state.value.isTranscribing) {
      toast.add({ title: 'Already transcribing', icon: 'i-bx-info-circle' })
      return
    }

    // Delegate to Deepgram for Teams users (or free users with the transcripts-free flag)
    if (useDeepgramEngine.value) {
      usePosthogCapture('TRANSCRIPTION_STARTED', { provider: 'deepgram', plan: isTeamsPlan.value ? 'teams' : 'free' })
      return deepgram.startTranscription()
    }

    usePosthogCapture('TRANSCRIPTION_STARTED', { provider: 'web-speech-api', plan: 'free' })

    // Check browser support (free path only)
    if (!isSpeechRecognitionSupported()) {
      state.value.error = 'Speech recognition is not supported in this browser'
      toast.add({
        title: 'Browser not supported',
        description: 'Please use Chrome, Edge, or Safari for speech recognition',
        icon: 'i-bx-error',
        color: 'red'
      })
      return
    }

    state.value.isConnecting = true
    state.value.error = null

    try {
      // Request microphone permissions first, using the selected device if set
      try {
        const appStore = useAppStore()
        const deviceId = appStore.currentState.defaultMicrophoneId
        const audioConstraint: MediaStreamConstraints['audio'] = deviceId
          ? { deviceId: { exact: deviceId } }
          : true
        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint })
        // Stop the stream immediately - we just needed permission
        stream.getTracks().forEach(track => track.stop())
      } catch (permissionError: any) {
        state.value.isConnecting = false
        state.value.error = 'Microphone permission denied'
        toast.add({
          title: 'Microphone access denied',
          description: 'Please allow microphone access to use transcription',
          icon: 'i-bx-error',
          color: 'red'
        })
        return
      }

      // Initialize Web Speech API
      const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition
      recognition = new SpeechRecognitionAPI()

      // Configure recognition
      recognition.continuous = true // Keep listening continuously
      recognition.interimResults = true // Get interim results as user speaks
      recognition.lang = 'en-US' // Set language to English
      recognition.maxAlternatives = 1 // Only need the best match

      // Handle recognition results
      recognition.onresult = (event: SpeechRecognitionEvent) => {
        let interimTranscript = ''

        // Process all results from the current session
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]
          const transcript = result?.[0]?.transcript

          if (result?.isFinal) {
            // Final result - add to buffer and create segment
            finalTranscriptBuffer += transcript + ' '
            createSegmentFromText(transcript ?? '')
          } else {
            // Interim result - show live
            interimTranscript += transcript
          }
        }

        // Update current transcript with interim results
        state.value.currentTranscript = interimTranscript
      }

      // Handle recognition start
      recognition.onstart = () => {
        state.value.isTranscribing = true
        state.value.isConnecting = false
        startMicAnalyser()
        console.log('Speech recognition started')
      }

      // Handle recognition end
      recognition.onend = () => {
        // If still supposed to be transcribing, restart (for continuous mode).
        // A paused session deliberately leaves recognition stopped.
        if (state.value.isTranscribing && !isPausedLocal.value) {
          try {
            recognition?.start()
          } catch (err) {
            console.log('Recognition restart failed:', err)
          }
        }
      }

      // Handle errors
      recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
        console.error('Speech recognition error:', event.error)

        // Don't stop on 'no-speech' error, just log it
        if (event.error === 'no-speech') {
          console.log('No speech detected, continuing...')
          return
        }

        // Handle other errors
        if (event.error === 'aborted') {
          // User stopped it, don't show error
          return
        }

        // Handle permission errors specifically
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          state.value.error = 'Microphone permission denied'
          state.value.isTranscribing = false
          state.value.isConnecting = false
          toast.add({
            title: 'Microphone access denied',
            description: 'Please allow microphone access in your browser settings',
            icon: 'i-bx-error',
            color: 'red'
          })
          return
        }

        state.value.error = event.error

        if (event.error !== 'network') {
          toast.add({
            title: 'Transcription error',
            description: event.message || event.error,
            icon: 'i-bx-error',
            color: 'red'
          })
        }
      }

      // Start recognition
      referenceTracker = createReferenceTracker()
      recognition.start()

      toast.add({
        title: 'Transcription started',
        description: 'Listening for speech...',
        icon: 'i-bx-microphone'
      })
    } catch (err: any) {
      console.error('Failed to start transcription:', err)
      state.value.error = err.message || 'Failed to start transcription'
      state.value.isConnecting = false
      toast.add({
        title: 'Failed to start transcription',
        description: err.message,
        icon: 'i-bx-error',
        color: 'red'
      })
      cleanup()
    }
  }

  /**
   * Create a segment from finalized text
   */
  const createSegmentFromText = (text: string) => {
    if (!text.trim()) return

    const cleanedText = text.trim()

    // Check for voice commands first
    if (appStore.currentState.settings.transcriptionAutoActions ?? true) {
      const plan = planVoiceCommand(cleanedText, {
        availableVersions: getAvailableBibleVersionsForVoice(),
        versionCommandsEnabled:
          appStore.currentState.settings.transcriptionVoiceBibleVersionCommands ?? true,
      })

      // Still add to transcript either way so the user sees what was said
      if (plan) executeVoiceCommand(plan)
    }

    const references = referenceTracker.parse(cleanedText, { isFinal: true })

    const segment: TranscriptSegment = {
      id: useObjectID(),
      text: cleanedText,
      timestamp: Date.now(),
      bibleReferences: references,
    }

    state.value.segments.push(segment)
    const overflow = state.value.segments.length - MAX_TRANSCRIPT_SEGMENTS
    if (overflow > 0) state.value.segments.splice(0, overflow)
    state.value.currentTranscript = ''
  }

  /**
   * Pause the current session without ending it. Deepgram mutes the mic and
   * freezes the countdown; the Web Speech path stops the recogniser (its
   * auto-restart is suppressed) and releases the analyser.
   */
  const pauseTranscription = () => {
    if (useDeepgramEngine.value) {
      usePosthogCapture('TRANSCRIPTION_PAUSED', {
        provider: 'deepgram',
        plan: isTeamsPlan.value ? 'teams' : 'free',
      })
      return deepgram.pauseTranscription()
    }

    if (!state.value.isTranscribing || isPausedLocal.value) return

    usePosthogCapture('TRANSCRIPTION_PAUSED', { provider: 'web-speech-api', plan: 'free' })

    if ((state.value.currentTranscript ?? '').trim()) {
      createSegmentFromText(state.value.currentTranscript)
    }

    isPausedLocal.value = true
    try {
      recognition?.stop()
    } catch (err) {
      console.log('Error pausing recognition:', err)
    }
    stopMicAnalyser()
  }

  const resumeTranscription = () => {
    if (useDeepgramEngine.value) {
      usePosthogCapture('TRANSCRIPTION_RESUMED', {
        provider: 'deepgram',
        plan: isTeamsPlan.value ? 'teams' : 'free',
      })
      return deepgram.resumeTranscription()
    }

    if (!state.value.isTranscribing || !isPausedLocal.value) return

    usePosthogCapture('TRANSCRIPTION_RESUMED', { provider: 'web-speech-api', plan: 'free' })

    isPausedLocal.value = false
    try {
      // `recognition.onstart` restarts the mic analyser, same as the initial
      // start path — calling it here too would race for a second stream.
      recognition?.start()
    } catch (err) {
      console.log('Error resuming recognition:', err)
    }
  }

  /**
   * Stop transcription session
   */
  const stopTranscription = () => {
    // Delegate to Deepgram for Teams users (or free users with the transcripts-free flag)
    if (useDeepgramEngine.value) {
      usePosthogCapture('TRANSCRIPTION_STOPPED', {
        provider: 'deepgram',
        plan: isTeamsPlan.value ? 'teams' : 'free',
        segmentCount: deepgram.segmentCount.value,
      })
      return deepgram.stopTranscription()
    }

    if (!state.value.isTranscribing && !state.value.isConnecting) return

    usePosthogCapture('TRANSCRIPTION_STOPPED', {
      provider: 'web-speech-api',
      plan: 'free',
      segmentCount: state.value.segments.length,
    })

    // Finalize any remaining transcript
    if ((state.value.currentTranscript ?? '').trim()) {
      createSegmentFromText(state.value.currentTranscript)
    }

    cleanup()

    state.value.isTranscribing = false
    state.value.isConnecting = false
  }

  /**
   * Clean up resources
   */
  const cleanup = () => {
    if (recognition) {
      try {
        recognition.stop()
      } catch (err) {
        console.log('Error stopping recognition:', err)
      }
      recognition = null
    }
    finalTranscriptBuffer = ''
    isPausedLocal.value = false
    stopMicAnalyser()
  }

  /**
   * Clear transcript segments
   */
  const clearTranscript = () => {
    if (useDeepgramEngine.value) {
      usePosthogCapture('TRANSCRIPTION_CLEARED', { provider: 'deepgram', plan: isTeamsPlan.value ? 'teams' : 'free' })
      return deepgram.clearTranscript()
    }
    usePosthogCapture('TRANSCRIPTION_CLEARED', {
      provider: 'web-speech-api',
      plan: 'free',
      segmentCount: state.value.segments.length,
    })
    state.value.segments = []
    state.value.currentTranscript = ''
    referenceTracker = createReferenceTracker()
    toast.add({ title: 'Transcript cleared', icon: 'i-bx-trash' })
  }

  /**
   * Get all Bible references from the transcript
   */
  const allBibleReferences = computed(() => {
    if (useDeepgramEngine.value) return deepgram.allBibleReferences.value
    const refs: BibleReference[] = []
    for (const segment of state.value.segments) {
      refs.push(...segment.bibleReferences)
    }
    return refs
  })

  // Cleanup on unmount
  onUnmounted(() => {
    cleanup()
  })

  return {
    // State — delegate to Deepgram state when on Teams plan or transcripts-free flag
    isTranscribing: computed(() => useDeepgramEngine.value ? deepgram.isTranscribing.value : state.value.isTranscribing),
    isConnecting: computed(() => useDeepgramEngine.value ? deepgram.isConnecting.value : state.value.isConnecting),
    isPaused: computed(() => useDeepgramEngine.value ? deepgram.isPaused.value : isPausedLocal.value),
    transcriptionSessionId: deepgram.transcriptionSessionId,
    isReconnecting: computed(() => useDeepgramEngine.value && deepgram.isReconnecting.value),
    error: computed(() => useDeepgramEngine.value ? deepgram.error.value : state.value.error),
    segments: computed(() => useDeepgramEngine.value ? deepgram.segments.value : state.value.segments),
    currentTranscript: computed(() => useDeepgramEngine.value ? deepgram.currentTranscript.value : state.value.currentTranscript),
    allBibleReferences,
    isSpeechRecognitionSupported: isSpeechRecognitionSupported(),

    // Mic loudness level (0–100), live during transcription
    micLevel: computed(() => useDeepgramEngine.value ? deepgram.micLevel.value : micLevel.value),

    // Deepgram usage against the church's allowance
    remainingMinutes: deepgram.remainingMinutes,
    remainingSeconds: deepgram.remainingSeconds,
    usedMinutes: deepgram.usedMinutes,
    usagePeriod: deepgram.usagePeriod,
    limitSeconds: deepgram.limitSeconds,
    isTeamsPlan,
    useDeepgramEngine,

    // Actions
    startTranscription,
    stopTranscription,
    pauseTranscription,
    resumeTranscription,
    clearTranscript,
  }
}
