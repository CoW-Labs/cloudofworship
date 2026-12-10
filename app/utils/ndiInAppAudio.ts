/**
 * Sound for an NDI output drawn inside the Windows app (see the Rust
 * `ndi/inapp.rs`). Every <audio> and <video> on the page is read through Web
 * Audio and sent to Rust as planar Float32 PCM, 48 kHz stereo, in blocks of
 * about 1024 samples: the same blocks the Electron helper's tab capture sent.
 *
 * The window itself is muted by Rust, so nothing reaches this computer's
 * speakers either way. Embedded players (YouTube, Vimeo) are cross-origin
 * frames that Web Audio cannot read; while one is live, Rust takes the
 * output's sound from a Windows recording of the app instead.
 */
type Sink = {
  audio(metadata: { channels: number; samples: number; sampleRate: number }, bytes: Uint8Array): Promise<unknown>
  audioError(message: string): void
}

const WORKLET = `class CowPcm extends AudioWorkletProcessor {
  constructor() { super(); this.blocks = []; this.count = 0; }
  process(inputs) {
    const input = inputs[0];
    if (!input?.length) return true;
    this.blocks.push([input[0].slice(), (input[1] || input[0]).slice()]);
    this.count += input[0].length;
    if (this.count >= 1024) {
      const data = new Float32Array(this.count * 2);
      let offset = 0;
      for (const [left, right] of this.blocks) {
        data.set(left, offset);
        data.set(right, this.count + offset);
        offset += left.length;
      }
      this.port.postMessage({ samples: this.count, data: data.buffer }, [data.buffer]);
      this.blocks = [];
      this.count = 0;
    }
    return true;
  }
}
registerProcessor("cow-pcm", CowPcm);`

/** Blocks waiting on Rust. Past this, new blocks are dropped, not queued. */
const MAX_IN_FLIGHT = 8

export async function startInAppNdiAudio(sink: Sink): Promise<() => void> {
  const context = new AudioContext({ sampleRate: 48000 })
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }))
  try {
    await context.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const pcm = new AudioWorkletNode(context, "cow-pcm", {
    channelCount: 2,
    channelCountMode: "explicit",
  })
  let inFlight = 0
  pcm.port.onmessage = ({ data }) => {
    if (inFlight >= MAX_IN_FLIGHT) return
    inFlight++
    sink
      .audio({ channels: 2, samples: data.samples, sampleRate: context.sampleRate }, new Uint8Array(data.data))
      .catch(() => {})
      .finally(() => inFlight--)
  }
  // The worklet only runs while connected to the output; at zero gain.
  const silence = context.createGain()
  silence.gain.value = 0
  pcm.connect(silence).connect(context.destination)

  // An element can be given to Web Audio once, and from then on its sound
  // goes only where the graph sends it: here, into the capture.
  const taken = new WeakSet<HTMLMediaElement>()
  let reported = false
  const take = (element: HTMLMediaElement) => {
    if (taken.has(element)) return
    taken.add(element)
    try {
      context.createMediaElementSource(element).connect(pcm)
    } catch (error) {
      if (!reported) {
        reported = true
        sink.audioError(error instanceof Error ? error.message : String(error))
      }
    }
  }
  const scan = (node: Node) => {
    if (node instanceof HTMLMediaElement) take(node)
    if (node instanceof Element) node.querySelectorAll("audio,video").forEach((el) => take(el as HTMLMediaElement))
  }
  scan(document.documentElement)
  const observer = new MutationObserver((changes) => {
    for (const change of changes) change.addedNodes.forEach(scan)
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  await context.resume()

  return () => {
    observer.disconnect()
    pcm.port.onmessage = null
    void context.close()
  }
}
