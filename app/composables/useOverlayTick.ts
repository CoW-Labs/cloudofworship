// One one-second tick per tab, shared by every countdown overlay on screen,
// and only while one is mounted. Aligned to the wall clock so several
// countdowns (or two windows) change digits together.
const now = ref(Date.now())
let timer: ReturnType<typeof setTimeout> | null = null
let subscribers = 0

const tick = () => {
  now.value = Date.now()
  timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5)
}

export default function useOverlayTick() {
  onMounted(() => {
    subscribers += 1
    if (subscribers === 1) tick()
  })
  onScopeDispose(() => {
    subscribers = Math.max(0, subscribers - 1)
    if (subscribers === 0 && timer) {
      clearTimeout(timer)
      timer = null
    }
  })
  return readonly(now)
}
