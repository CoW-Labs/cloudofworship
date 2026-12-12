import { onScopeDispose, ref, shallowRef, watch } from "vue"
import { recordingType } from "~/utils/pillar"

/** A spoken message is short; recording stops on its own after this. */
const MAX_CLIP_MS = 60_000

/**
 * Speaking a message to Pillar.
 *
 *  - Where the browser has its own speech recognition (Chrome, Edge), words
 *    appear as they're spoken, at no cost.
 *  - Elsewhere (the desktop app), a short clip is recorded and sent to the
 *    server (`transcribe`), which turns it into text; that's counted against
 *    the church's Pillar budget, never its sermon transcription minutes.
 *
 * A short chime plays when the mic turns on (rising) and off (falling), and
 * `analyser` carries the mic's level while listening, for the waveform.
 *
 * `onText` gets the words heard so far in this go: `final` once settled,
 * otherwise the guess while the person is still speaking.
 */
export const usePillarDictation = (
  onText: (spoken: string, final: boolean) => void,
  { transcribe }: { transcribe: (clip: Blob) => Promise<string> }
) => {
  type Recognition = {
    lang: string
    continuous: boolean
    interimResults: boolean
    onresult: ((event: any) => void) | null
    onend: (() => void) | null
    onerror: ((event: { error: string }) => void) | null
    start: () => void
    stop: () => void
  }
  const hasWindow = typeof window !== "undefined"
  const Speech: (new () => Recognition) | undefined = hasWindow
    ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    : undefined
  const clipType =
    hasWindow && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia
      ? recordingType((type) => MediaRecorder.isTypeSupported(type))
      : null

  const mode: "browser" | "server" | null = Speech ? "browser" : clipType ? "server" : null
  const supported = mode !== null
  const listening = ref(false)
  const transcribing = ref(false)
  const error = ref<string | null>(null)

  /** The mic's level while listening; null otherwise. Nothing is played back. */
  const analyser = shallowRef<AnalyserNode | null>(null)
  let audio: AudioContext | null = null
  let meterSource: MediaStreamAudioSourceNode | null = null
  // Only the browser mode opens a stream just for the meter; the server mode
  // meters the stream it records, which the recorder stops itself.
  let meterStream: MediaStream | null = null

  // Made or resumed inside the click, so the browser lets it play sound.
  const audioContext = () => {
    if (!audio) {
      const Context = hasWindow ? window.AudioContext ?? (window as any).webkitAudioContext : undefined
      if (!Context) return null
      try {
        audio = new Context() as AudioContext
      } catch {
        return null
      }
    }
    if (audio.state === "suspended") void audio.resume().catch(() => {})
    return audio
  }

  // Two soft notes, up for on and down for off, about a quarter second in all.
  // Quiet on purpose: the operator's computer is often wired to the sound desk.
  const chime = (on: boolean) => {
    const context = audioContext()
    if (!context) return
    const notes = on ? [660, 990] : [990, 660]
    notes.forEach((frequency, index) => {
      const at = context.currentTime + index * 0.08
      const tone = context.createOscillator()
      const gain = context.createGain()
      tone.type = "sine"
      tone.frequency.value = frequency
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.06, at + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12)
      tone.connect(gain).connect(context.destination)
      tone.start(at)
      tone.stop(at + 0.13)
    })
  }

  const meter = (stream: MediaStream) => {
    const context = audioContext()
    if (!context) return
    meterSource = context.createMediaStreamSource(stream)
    const node = context.createAnalyser()
    node.fftSize = 512
    node.smoothingTimeConstant = 0.5
    // Not connected to the speakers: the meter only reads the level.
    meterSource.connect(node)
    analyser.value = node
  }

  const stopMeter = () => {
    meterSource?.disconnect()
    meterSource = null
    analyser.value = null
    meterStream?.getTracks().forEach((track) => track.stop())
    meterStream = null
  }

  watch(listening, chime)

  let recognition: Recognition | null = null
  let recorder: MediaRecorder | null = null
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  let session = 0
  let starting = false
  let disposed = false

  const startBrowser = (currentSession: number) => {
    recognition = new Speech!()
    recognition.lang = navigator.language || "en-US"
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      if (disposed) return
      let settled = ""
      let guess = ""
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) settled += result[0].transcript
        else guess += result[0].transcript
      }
      onText(settled + guess, !guess)
    }
    recognition.onerror = (event) => {
      error.value = event.error === "not-allowed" ? "Allow microphone access to speak to Pillar." : "Pillar couldn't hear that. Try again."
    }
    recognition.onend = () => {
      stopMeter()
      listening.value = false
      recognition = null
    }
    try {
      recognition.start()
    } catch (failure) {
      recognition = null
      throw failure
    }
    listening.value = true
    // Speech recognition doesn't share its audio, so the waveform opens the
    // mic on its own. Without it, dictation still works, just with no waveform.
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        if (currentSession !== session || !listening.value) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        meterStream = stream
        meter(stream)
      })
      .catch(() => {})
  }

  const startServer = async (currentSession: number) => {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      if (currentSession === session) error.value = "Allow microphone access to speak to Pillar."
      return
    }
    if (currentSession !== session) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }

    const chunks: Blob[] = []
    try {
      recorder = new MediaRecorder(stream, { mimeType: clipType! })
    } catch (failure) {
      stream.getTracks().forEach((track) => track.stop())
      throw failure
    }
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
    recorder.onstop = async () => {
      clearTimeout(stopTimer)
      stream.getTracks().forEach((track) => track.stop())
      stopMeter()
      listening.value = false
      recorder = null
      if (disposed || !chunks.length) return
      transcribing.value = true
      try {
        const text = await transcribe(new Blob(chunks, { type: clipType!.split(";")[0] }))
        if (disposed) return
        if (text) onText(text, true)
        else error.value = "Pillar didn't catch any words. Try again a little closer to the mic."
      } catch (failure) {
        error.value = failure instanceof Error ? failure.message : "Pillar couldn't hear that. Try again, or type it."
      } finally {
        transcribing.value = false
      }
    }
    try {
      recorder.start()
    } catch (failure) {
      recorder = null
      stream.getTracks().forEach((track) => track.stop())
      throw failure
    }
    listening.value = true
    stopTimer = setTimeout(stop, MAX_CLIP_MS)
    try {
      meter(stream)
    } catch {
      // The waveform is optional. The recorder already has the stream.
    }
  }

  function stop() {
    session++
    starting = false
    stopMeter()
    recognition?.stop()
    if (recorder?.state === "recording") recorder.stop()
  }

  const start = async () => {
    if (!mode || starting || listening.value || transcribing.value || disposed) return
    const currentSession = ++session
    starting = true
    error.value = null
    try {
      // Resume audio in the mic button's click, before requesting permission.
      audioContext()
      if (mode === "browser") startBrowser(currentSession)
      else await startServer(currentSession)
    } catch {
      if (currentSession === session) error.value = "Pillar couldn't start the microphone. Try again."
    } finally {
      if (currentSession === session) starting = false
    }
  }

  onScopeDispose(() => {
    disposed = true
    stop()
    void audio?.close()
    audio = null
  })

  return { supported, mode, listening, transcribing, error, analyser, start, stop, toggle: () => (listening.value ? stop() : start()) }
}
