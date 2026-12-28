// Live dictation's two halves: the microphone as 16-bit PCM, and the socket that
// turns it into words. The server side is in the API's pillar/http/dictationStream.js.

/** Long enough for a slow church connection, short enough that the backup isn't late. */
const READY_TIMEOUT_MS = 7000
/** After the person stops, how long the last words have to arrive. Longer than the server waits, so its answer comes first. */
const FINISH_TIMEOUT_MS = 9000

export type DictationStream = {
  send: (audio: ArrayBuffer) => void
  /** Sends what's left and gives the final words; rejects with a DictationLost. */
  finish: () => Promise<string>
  close: () => void
}

/** Live dictation stopped working. `reason` is the server's code, or ours. */
export class DictationLost extends Error {
  constructor(public reason: string) {
    super(reason)
  }
}

/** The microphone's audio, in small pieces. 16 kHz is all speech needs; a browser that can't mix rates (Firefox) uses its own. */
export async function capturePcm(stream: MediaStream, onAudio: (audio: ArrayBuffer) => void) {
  for (const options of [{ sampleRate: 16_000 }, undefined]) {
    const context = new AudioContext(options)
    try {
      if (context.sampleRate > 48_000) throw new Error("The sample rate is too high to stream.")
      const source = context.createMediaStreamSource(stream)
      await context.audioWorklet.addModule("/audio-worklets/transcription-pcm-processor.js")
      const node = new AudioWorkletNode(context, "transcription-pcm-processor")
      node.port.onmessage = ({ data }) => onAudio(data.audio)
      // Not connected to the speakers. iOS starts a context suspended once the click is over.
      source.connect(node)
      if (context.state === "suspended") void context.resume().catch(() => {})
      return {
        sampleRate: context.sampleRate,
        stop: () => {
          node.port.onmessage = null
          source.disconnect()
          void context.close().catch(() => {})
        },
      }
    } catch {
      void context.close().catch(() => {})
    }
  }
  throw new DictationLost("capture")
}

/**
 * Opens the socket. Audio sent before it's open is kept, so the first words
 * aren't lost. `onLost` is called once, and only before `finish` or `close`.
 */
export function openDictationStream(
  { url, start, onText, onLost }: {
    url: string
    start: { token: string; scheduleId?: string; language?: string; sampleRate: number }
    onText: (text: string) => void
    onLost: (reason: string) => void
  }
): DictationStream {
  const socket = new WebSocket(url)
  const held: ArrayBuffer[] = []
  let opened = false
  let over = false
  let sentAudio = false
  let finishing: { resolve: (text: string) => void; reject: (error: Error) => void } | null = null
  let finishTimer: ReturnType<typeof setTimeout> | undefined

  const end = () => {
    over = true
    held.length = 0
    clearTimeout(readyTimer)
    clearTimeout(finishTimer)
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
    socket.close()
  }
  const lose = (reason: string) => {
    if (over) return
    end()
    if (finishing) finishing.reject(new DictationLost(reason))
    else onLost(reason)
  }
  const readyTimer = setTimeout(() => lose("timeout"), READY_TIMEOUT_MS)

  socket.onopen = () => {
    opened = true
    socket.send(JSON.stringify({ type: "Start", ...start }))
    for (const audio of held.splice(0)) socket.send(audio)
    if (finishing) socket.send('{"type":"Finish"}')
  }
  socket.onmessage = ({ data }) => {
    let message: { type?: string; text?: string; code?: string }
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message.type === "ready") clearTimeout(readyTimer)
    else if (message.type === "text") onText(message.text ?? "")
    else if (message.type === "error") lose(message.code ?? "server")
    else if (message.type === "done") {
      // Done without being asked means the server's own limit was reached.
      if (!finishing) return lose("limit")
      const { resolve } = finishing
      end()
      resolve(message.text ?? "")
    }
  }
  socket.onerror = () => lose("network")
  socket.onclose = () => lose("network")

  return {
    send: (audio) => {
      if (over || finishing) return
      sentAudio = true
      if (opened) socket.send(audio)
      else held.push(audio)
    },
    finish: () =>
      new Promise((resolve, reject) => {
        if (over) return reject(new DictationLost("network"))
        finishing = { resolve, reject }
        // A mic that gave no audio isn't silence: something else has to do the listening.
        if (!sentAudio) return lose("no_audio")
        finishTimer = setTimeout(() => lose("timeout"), FINISH_TIMEOUT_MS)
        if (opened) socket.send('{"type":"Finish"}')
      }),
    close: () => {
      if (!over) end()
    },
  }
}
