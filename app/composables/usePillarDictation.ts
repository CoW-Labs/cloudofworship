import { onScopeDispose, ref, shallowRef, watch } from "vue"
import { recordingType } from "~/utils/pillar"
import { capturePcm, DictationLost, openDictationStream, type DictationStream } from "~/utils/pillarDictationStream"

/** A spoken message is short; listening stops on its own after this. */
const MAX_CLIP_MS = 60_000
/** How long a clip may take when there are already words on screen to fall back on, and when there aren't. */
const CLIP_WAIT_MS = { withWords: 8_000, withoutWords: 25_000 }
/** How long stopping waits for the microphone stream to be set up. */
const CONNECT_WAIT_MS = 2_000
/** Some browsers never say their speech recognition has ended. */
const RECOGNITION_END_MS = 2_000

/** Who turned the speech into text: Deepgram as it was spoken, Deepgram from a recording, or the browser. */
export type DictationSource = "live" | "clip" | "browser"
export type DictationResult = {
  source: DictationSource
  /** The words, or empty when it failed. */
  text: string
  seconds: number
  /** Why live dictation wasn't used, when it was tried. */
  fallback?: string
  /** Why there are no words. */
  failed?: string
}

/**
 * Speaking a message to Pillar.
 *
 *  1. The microphone is streamed to Deepgram through the server (`live`), so
 *     words appear as they're spoken, with the church's song titles known.
 *  2. If that can't connect or drops, the browser's own speech recognition
 *     carries on, where there is one. The whole message was also being recorded,
 *     so on stop the server is asked to write that down, and its words win. That
 *     way nothing said while the connection was failing is lost.
 *  3. A browser that can't stream uses its own recognition, or just the recording.
 *
 * It's counted in the church's Pillar usage, never its sermon transcription minutes.
 *
 * A short chime plays when the mic turns on (rising) and off (falling), and
 * `analyser` carries the mic's level while listening, for the waveform.
 *
 * `onText` gets the words heard so far in this go: `final` once settled,
 * otherwise the guess while the person is still speaking. `onEnd` is called
 * once for each go that wasn't cancelled.
 */
export const usePillarDictation = (
  onText: (spoken: string, final: boolean) => void,
  { transcribe, live, onEnd }: {
    transcribe: (clip: Blob, timeoutMs: number) => Promise<string>
    /** Where to stream, and what to tell the server first. Asked for at the start of each go. */
    live?: () => { url: string; token: string; scheduleId?: string }
    onEnd?: (result: DictationResult) => void
  }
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

  const canStream =
    !!live && hasWindow && !!window.AudioContext && typeof AudioWorkletNode !== "undefined" && typeof WebSocket !== "undefined" && !!navigator.mediaDevices?.getUserMedia

  const mode: DictationSource | null = canStream ? "live" : Speech ? "browser" : clipType ? "clip" : null
  const supported = mode !== null
  const listening = ref(false)
  const transcribing = ref(false)
  const error = ref<string | null>(null)

  /** The mic's level while listening; null otherwise. Nothing is played back. */
  const analyser = shallowRef<AnalyserNode | null>(null)
  let audio: AudioContext | null = null
  let meterSource: MediaStreamAudioSourceNode | null = null
  // Only the browser mode opens a stream just for the meter; the others meter
  // the stream they listen to, and stop it themselves.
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

  /** One go at speaking, from the mic turning on to the words being settled. */
  type Go = { stop: () => void; cancel: () => void }
  let go: Go | null = null
  let session = 0
  let starting = false
  let disposed = false

  const MIC_BLOCKED = "Allow microphone access to speak to Pillar."
  const NOT_HEARD = "Pillar couldn't hear that. Try again, or type it."
  const NO_WORDS = "Pillar didn't catch any words. Try again a little closer to the mic."

  /** The browser's own speech recognition. `onDone` is called once. */
  const listenInBrowser = (onWords: (text: string, final: boolean) => void, onDone: (failed?: string) => void) => {
    const recognition = new Speech!()
    let failed: string | undefined
    let endTimer: ReturnType<typeof setTimeout> | undefined
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(endTimer)
      onDone(failed)
    }
    recognition.lang = navigator.language || "en-US"
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      if (done) return
      let settled = ""
      let guess = ""
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) settled += result[0].transcript
        else guess += result[0].transcript
      }
      onWords((settled + guess).trim(), !guess)
    }
    recognition.onerror = (event) => {
      failed = event.error
    }
    recognition.onend = finish
    recognition.start()
    return {
      stop: () => {
        endTimer ??= setTimeout(finish, RECOGNITION_END_MS)
        recognition.stop()
      },
      cancel: () => {
        done = true
        clearTimeout(endTimer)
        recognition.stop()
      },
    }
  }

  const startBrowser = (currentSession: number) => {
    const startedAt = Date.now()
    let words = ""
    let cancelled = false
    const settle = () => {
      stopMeter()
      clearTimeout(stopTimer)
      listening.value = false
      transcribing.value = false
      if (go === current) go = null
    }
    const recognition = listenInBrowser(
      (text, final) => {
        words = text
        onText(text, final)
      },
      (failed) => {
        settle()
        const result = { source: "browser" as const, text: words, seconds: (Date.now() - startedAt) / 1000 }
        if (words) return onEnd?.(result)
        error.value = failed === "not-allowed" ? MIC_BLOCKED : failed && failed !== "no-speech" ? "Pillar couldn't hear that. Try again." : NO_WORDS
        onEnd?.({ ...result, failed: failed ?? "no_words" })
      }
    )
    const current: Go = {
      stop: () => {
        if (cancelled || !listening.value) return
        // The last words can still be on their way.
        transcribing.value = true
        listening.value = false
        stopMeter()
        recognition.stop()
      },
      cancel: () => {
        cancelled = true
        recognition.cancel()
        settle()
      },
    }
    go = current
    const stopTimer = setTimeout(stop, MAX_CLIP_MS)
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

  /** Records the message, or null where the browser can't. */
  const record = (stream: MediaStream) => {
    if (!clipType) return null
    const chunks: Blob[] = []
    const recorder = new MediaRecorder(stream, { mimeType: clipType })
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve() })
    recorder.start()
    return {
      stop: async () => {
        if (recorder.state !== "inactive") {
          recorder.stop()
          await stopped
        }
        return chunks.length ? new Blob(chunks, { type: clipType.split(";")[0] }) : null
      },
    }
  }

  /** Streams the message to Deepgram while recording it, or only records it. */
  const startStream = async (currentSession: number, streaming: boolean) => {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      if (currentSession !== session) return
      error.value = MIC_BLOCKED
      onEnd?.({ source: mode!, text: "", seconds: 0, failed: "not-allowed" })
      return
    }
    const release = () => stream.getTracks().forEach((track) => track.stop())
    if (currentSession !== session) return release()

    const startedAt = Date.now()
    let recording: ReturnType<typeof record> = null
    try {
      recording = record(stream)
    } catch (failure) {
      // Without a recording there's no safety net, but streaming still works.
      if (!streaming) {
        release()
        throw failure
      }
    }

    let cancelled = false
    let finishing = false
    let fallback: string | undefined
    let connection: DictationStream | null = null
    let capture: Awaited<ReturnType<typeof capturePcm>> | null = null
    let backup: ReturnType<typeof listenInBrowser> | null = null
    let backupDone: Promise<void> | null = null
    /** What Deepgram heard before it dropped, then what the browser has heard since. */
    let heard = ""
    let heardSince = ""
    const words = () => [heard, heardSince].filter(Boolean).join(" ")

    const fallBack = (reason: string) => {
      if (fallback || cancelled) return
      fallback = reason
      connection?.close()
      capture?.stop()
      if (finishing || !Speech) return
      backupDone = new Promise((resolve) => {
        try {
          backup = listenInBrowser(
            (text) => {
              if (cancelled) return
              heardSince = text
              onText(words(), false)
            },
            () => resolve()
          )
        } catch {
          resolve()
        }
      })
    }

    const connect = async () => {
      try {
        const early: ArrayBuffer[] = []
        capture = await capturePcm(stream, (audio) => (connection ? connection.send(audio) : early.push(audio)))
        if (cancelled || fallback) return capture.stop()
        const { url, token, scheduleId } = live!()
        connection = openDictationStream({
          url,
          start: { token, scheduleId, language: navigator.language || undefined, sampleRate: capture.sampleRate },
          onText: (text) => {
            if (cancelled || fallback) return
            heard = text
            onText(text, false)
          },
          onLost: fallBack,
        })
        for (const audio of early) connection.send(audio)
      } catch (failure) {
        fallBack(failure instanceof DictationLost ? failure.reason : "capture")
      }
    }

    const settle = async (): Promise<DictationResult & { message?: string }> => {
      const seconds = (Date.now() - startedAt) / 1000
      // The connection may still be opening, but a stuck one mustn't hold up the words.
      await Promise.race([connecting, new Promise((resolve) => setTimeout(resolve, CONNECT_WAIT_MS))])
      if (!connection && streaming) fallBack("timeout")
      if (connection && !fallback) {
        // Stop the mic before asking for the last words, so the tail isn't left behind.
        capture?.stop()
        try {
          const text = (await connection.finish()).trim()
          return { source: "live", text, seconds, ...(text ? {} : { failed: "no_words", message: NO_WORDS }) }
        } catch (failure) {
          fallBack(failure instanceof DictationLost ? failure.reason : "network")
        }
      }
      backup?.stop()
      const [clip] = await Promise.all([recorded, backupDone])
      let failed = "no_words"
      let message = NO_WORDS
      if (clip && !cancelled) {
        try {
          const text = (await transcribe(clip, words() ? CLIP_WAIT_MS.withWords : CLIP_WAIT_MS.withoutWords)).trim()
          if (text) return { source: "clip", text, seconds, fallback }
        } catch (failure) {
          failed = (failure as { code?: string })?.code ?? "network"
          message = failure instanceof Error && failed !== "network" ? failure.message : NOT_HEARD
        }
      }
      if (words()) return { source: "browser", text: words(), seconds, fallback }
      return { source: "clip", text: "", seconds, fallback, failed, message }
    }

    let recorded: Promise<Blob | null> = Promise.resolve(null)
    const current: Go = {
      stop: () => {
        if (finishing || cancelled) return
        finishing = true
        clearTimeout(stopTimer)
        transcribing.value = true
        listening.value = false
        stopMeter()
        recorded = (recording?.stop() ?? Promise.resolve(null)).catch(() => null).finally(release)
        void settle().then(({ message, ...result }) => {
          if (cancelled) return
          transcribing.value = false
          if (go === current) go = null
          if (result.text) onText(result.text, true)
          else error.value = message ?? NOT_HEARD
          onEnd?.(result)
        })
      },
      cancel: () => {
        cancelled = true
        clearTimeout(stopTimer)
        connection?.close()
        capture?.stop()
        backup?.cancel()
        void recording?.stop().catch(() => null)
        release()
        stopMeter()
        listening.value = false
        transcribing.value = false
        if (go === current) go = null
      },
    }
    go = current
    const stopTimer = setTimeout(stop, MAX_CLIP_MS)
    listening.value = true
    const connecting = streaming ? connect() : Promise.resolve()
    try {
      meter(stream)
    } catch {
      // The waveform is optional. The recorder already has the stream.
    }
  }

  /** Stops listening. The last words may take a moment; `finish` waits for them. */
  function stop() {
    session++
    starting = false
    go?.stop()
  }

  /** Stops listening and forgets what was said. */
  const cancel = () => {
    session++
    starting = false
    go?.cancel()
  }

  /** Stops listening and waits until the words are settled. */
  const finish = async () => {
    stop()
    if (!listening.value && !transcribing.value) return
    await new Promise<void>((resolve) => {
      const unwatch = watch([listening, transcribing], ([on, writing]) => {
        if (on || writing) return
        unwatch()
        resolve()
      }, { flush: "sync" })
    })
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
      else await startStream(currentSession, mode === "live")
    } catch {
      if (currentSession === session) {
        error.value = "Pillar couldn't start the microphone. Try again."
        onEnd?.({ source: mode, text: "", seconds: 0, failed: "start" })
      }
    } finally {
      if (currentSession === session) starting = false
    }
  }

  onScopeDispose(() => {
    disposed = true
    cancel()
    void audio?.close()
    audio = null
  })

  return { supported, mode, listening, transcribing, error, analyser, start, stop, cancel, finish, toggle: () => (listening.value ? stop() : start()) }
}
