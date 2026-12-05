import { onScopeDispose, ref } from "vue"

/**
 * Speaking a message to Pillar, with the browser's own speech recognition.
 * It costs nothing and needs no server, but not every browser has it (the
 * desktop app's webview doesn't), so `supported` says whether to show the mic.
 *
 * `onText` gets the words heard so far in this go: `final` once a phrase is
 * settled, otherwise the guess while the person is still speaking.
 */
export const usePillarDictation = (onText: (spoken: string, final: boolean) => void) => {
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
  const Speech: (new () => Recognition) | undefined =
    typeof window === "undefined" ? undefined : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition

  const supported = !!Speech
  const listening = ref(false)
  const error = ref<string | null>(null)
  let recognition: Recognition | null = null

  const stop = () => {
    recognition?.stop()
  }

  const start = () => {
    if (!Speech || listening.value) return
    error.value = null
    recognition = new Speech()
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

  onScopeDispose(stop)

  return { supported, listening, error, start, stop, toggle: () => (listening.value ? stop() : start()) }
}
