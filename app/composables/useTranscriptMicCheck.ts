import { ref, watch, onBeforeUnmount, type Ref } from 'vue'

import { assessMic } from '../utils/micQuality'

export function useTranscriptMicCheck(busy: Ref<boolean>, device: () => string | undefined | null) {
  const testing = ref(false)
  const level = ref(0)
  const error = ref('')
  const phase = ref<'waiting' | 'room' | 'speech' | 'done'>('waiting')
  const quality = ref(assessMic([], [], 0))
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  function stop() {
    generation++
    testing.value = false
    level.value = 0
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    stream?.getTracks().forEach(track => track.stop())
    stream = undefined
    void context?.close().catch(() => {})
    context = undefined
  }
  async function toggle() {
    if (testing.value || busy.value) return stop()
    const id = ++generation
    testing.value = true
    error.value = ''
    phase.value = 'waiting'
    quality.value = assessMic([], [], 0)
    try {
      const deviceId = device()
      context = new AudioContext()
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      })
      if (id !== generation || !context) return mic.getTracks().forEach(track => track.stop())
      stream = mic
      const analyser = context.createAnalyser()
      context.createMediaStreamSource(mic).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      const room: number[] = []
      const speech: number[] = []
      let clipped = 0
      let lastSample = -Infinity
      const started = performance.now()
      phase.value = 'room'
      const tick = () => {
        analyser.getFloatTimeDomainData(samples)
        const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)
        level.value = Math.min(100, Math.round(rms * 333))
        const now = performance.now()
        if (now - lastSample >= 80) {
          lastSample = now
          const db = 20 * Math.log10(Math.max(rms, 0.00001))
          if (now - started < 2000) {
            room.push(db)
          } else {
            phase.value = 'speech'
            speech.push(db)
            if (samples.some(x => Math.abs(x) >= 0.99)) clipped++
            quality.value = assessMic(room, speech, clipped)
          }
        }
        frame = requestAnimationFrame(tick)
      }
      tick()
      timer = setTimeout(() => {
        phase.value = 'done'
        stop()
      }, 15000)
    } catch {
      if (id !== generation) return
      stop()
      error.value = 'Check microphone permissions and the selected input.'
    }
  }
  watch([busy, device], () => { stop(); error.value = '' }, { flush: 'sync' })
  onBeforeUnmount(stop)
  return { testing, level, error, toggle, stop, phase, quality }
}
