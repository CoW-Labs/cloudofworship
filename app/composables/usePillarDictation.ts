import { onScopeDispose, ref } from "vue"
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

  let recognition: Recognition | null = null
  let recorder: MediaRecorder | null = null
  let stopTimer: ReturnType<typeof setTimeout> | undefined

  const startBrowser = () => {
    recognition = new Speech!()
    recognition.lang = navigator.language || "en-US"
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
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
      listening.value = false
      recognition = null
    }
    recognition.start()
    listening.value = true
  }

  const startServer = async () => {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      error.value = "Allow microphone access to speak to Pillar."
      return
    }
    const chunks: Blob[] = []
    recorder = new MediaRecorder(stream, { mimeType: clipType! })
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
    recorder.onstop = async () => {
      clearTimeout(stopTimer)
      stream.getTracks().forEach((track) => track.stop())
      listening.value = false
      recorder = null
      if (!chunks.length) return
      transcribing.value = true
      try {
        const text = await transcribe(new Blob(chunks, { type: clipType!.split(";")[0] }))
        if (text) onText(text, true)
        else error.value = "Pillar didn't catch any words. Try again a little closer to the mic."
      } catch (failure) {
        error.value = failure instanceof Error ? failure.message : "Pillar couldn't hear that. Try again, or type it."
      } finally {
        transcribing.value = false
      }
    }
    recorder.start()
    listening.value = true
    stopTimer = setTimeout(stop, MAX_CLIP_MS)
  }

  function stop() {
    recognition?.stop()
    if (recorder?.state === "recording") recorder.stop()
  }

  const start = async () => {
    if (!mode || listening.value || transcribing.value) return
    error.value = null
    if (mode === "browser") startBrowser()
    else await startServer()
  }

  onScopeDispose(stop)

  return { supported, mode, listening, transcribing, error, start, stop, toggle: () => (listening.value ? stop() : start()) }
}
