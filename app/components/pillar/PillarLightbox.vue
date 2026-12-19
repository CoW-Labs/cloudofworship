<template>
  <Teleport to="body">
    <Transition name="pillar-lightbox" @after-leave="emit('closed')">
      <div
        v-if="open"
        ref="root"
        class="pillar-lightbox"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        :aria-label="images.length > 1 ? `Photo ${index + 1} of ${images.length}` : 'Photo'"
        @click.self="close"
        @keydown="onKeydown"
        @wheel.prevent
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
      >
        <div class="pillar-lightbox-stage" @click.self="close">
          <Transition :name="slide">
            <img
              :key="image.full"
              ref="picture"
              :src="image.full"
              :alt="images.length > 1 ? `Page ${index + 1} of your notes` : 'Your notes'"
              class="pillar-lightbox-image"
              decoding="async"
              draggable="false"
            />
          </Transition>
        </div>

        <div class="pillar-lightbox-bar">
          <p v-if="images.length > 1" class="pillar-lightbox-count" aria-live="polite">{{ index + 1 }} of {{ images.length }}</p>
          <button ref="closeButton" type="button" class="pillar-lightbox-button ml-auto" aria-label="Close photo" @click="close">
            <UIcon name="i-ph-x" class="size-5" aria-hidden="true" />
          </button>
        </div>

        <template v-if="images.length > 1">
          <button type="button" class="pillar-lightbox-button pillar-lightbox-prev" aria-label="Previous photo" :disabled="index === 0" @click="go(-1)">
            <UIcon name="i-ph-caret-left" class="size-5" aria-hidden="true" />
          </button>
          <button type="button" class="pillar-lightbox-button pillar-lightbox-next" aria-label="Next photo" :disabled="index === images.length - 1" @click="go(1)">
            <UIcon name="i-ph-caret-right" class="size-5" aria-hidden="true" />
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { usePreferredReducedMotion } from "@vueuse/core"
import { computed, nextTick, ref, watch } from "vue"
import type { PillarPhotoPreview } from "~/utils/pillar"

/**
 * A full-size look at photos attached in Pillar. It grows out of the thumbnail
 * that opened it and shrinks back into it on close, using transform and
 * opacity only so the animation stays on the compositor.
 */
const props = defineProps<{
  images: PillarPhotoPreview[]
  /** Finds the thumbnail for a photo, so open and close can animate from and to it. */
  originOf?: (index: number) => HTMLElement | null | undefined
}>()
const emit = defineEmits<{ closed: [] }>()

const open = ref(false)
const index = ref(0)
const slide = ref("pillar-lightbox-next")
const root = ref<HTMLElement>()
const picture = ref<HTMLImageElement>()
const closeButton = ref<HTMLButtonElement>()
const reducedMotion = usePreferredReducedMotion()
const image = computed(() => props.images[index.value] ?? props.images[0]!)
let returnFocus: HTMLElement | null = null

const EASE = "cubic-bezier(.2, .7, .2, 1)"

/** The transform that puts the full image over its thumbnail, fitted inside it. */
function fromThumbnail(from: DOMRect, to: DOMRect) {
  if (!to.width || !to.height || !from.width || !from.height) return null
  const scale = Math.min(from.width / to.width, from.height / to.height)
  const dx = from.left + from.width / 2 - (to.left + to.width / 2)
  const dy = from.top + from.height / 2 - (to.top + to.height / 2)
  return `translate(${dx}px, ${dy}px) scale(${scale})`
}

function visibleOrigin(at: number) {
  const element = props.originOf?.(at)
  if (!element?.isConnected) return null
  const rect = element.getBoundingClientRect()
  return rect.width && rect.bottom > 0 && rect.top < innerHeight ? rect : null
}

async function show(at = 0) {
  if (!props.images.length) return
  returnFocus = document.activeElement as HTMLElement | null
  index.value = Math.min(Math.max(at, 0), props.images.length - 1)
  open.value = true
  await nextTick()
  closeButton.value?.focus({ preventScroll: true })
  const img = picture.value
  if (!img || reducedMotion.value === "reduce") return
  const origin = visibleOrigin(index.value)
  if (!origin) return
  // Hidden until decoded, so the first frame of the zoom is never an empty box.
  img.style.opacity = "0"
  await img.decode().catch(() => {})
  if (!open.value || picture.value !== img) return
  img.style.opacity = ""
  const start = fromThumbnail(origin, img.getBoundingClientRect())
  if (!start) return
  img.animate(
    [{ transform: start, opacity: 0.4, borderRadius: "24px" }, { transform: "none", opacity: 1, borderRadius: "12px" }],
    { duration: 340, easing: EASE },
  )
}

function close() {
  if (!open.value) return
  const img = picture.value
  const origin = reducedMotion.value === "reduce" ? null : visibleOrigin(index.value)
  const end = img && origin ? fromThumbnail(origin, img.getBoundingClientRect()) : null
  if (img && end) {
    // The leave transition only fades the backdrop; the photo flies home on its own.
    img.animate([{ transform: "none", opacity: 1 }, { transform: end, opacity: 0 }], { duration: 260, easing: EASE, fill: "forwards" })
    root.value?.classList.add("pillar-lightbox-homing")
  }
  open.value = false
  returnFocus?.focus({ preventScroll: true })
  returnFocus = null
}

function go(step: number) {
  const next = index.value + step
  if (next < 0 || next >= props.images.length) return
  slide.value = step > 0 ? "pillar-lightbox-next" : "pillar-lightbox-prev"
  index.value = next
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    // Stop here, so the Pillar slideover behind stays open.
    event.stopPropagation()
    event.preventDefault()
    close()
  } else if (event.key === "ArrowLeft") go(-1)
  else if (event.key === "ArrowRight") go(1)
  else if (event.key === "Tab") {
    // Keep focus inside: the controls are the only stops.
    const stops = [...(root.value?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])]
    if (!stops.length) return
    const at = stops.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length
    event.preventDefault()
    stops[next]!.focus()
  }
}

// Swipe left or right on touch screens.
let swipeX: number | null = null
function onPointerDown(event: PointerEvent) {
  swipeX = event.pointerType === "mouse" ? null : event.clientX
}
function onPointerUp(event: PointerEvent) {
  if (swipeX === null) return
  const dx = event.clientX - swipeX
  swipeX = null
  if (Math.abs(dx) > 48) go(dx < 0 ? 1 : -1)
}

// A removed photo can leave the index past the end.
watch(() => props.images.length, (length) => {
  if (!length) open.value = false
  else if (index.value >= length) index.value = length - 1
})

defineExpose({ show, close })
</script>

<style scoped>
.pillar-lightbox {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  background: rgb(12 15 25 / 0.88);
  color: var(--ds-snow, #f8f9fb);
  outline: none;
  touch-action: pan-y pinch-zoom;
  user-select: none;
  -webkit-user-select: none;
}
.pillar-lightbox-stage {
  flex: 1;
  display: grid;
  place-items: center;
  padding: max(3.5rem, env(safe-area-inset-top)) 4rem max(2rem, env(safe-area-inset-bottom));
  min-height: 0;
}
.pillar-lightbox-stage > * { grid-area: 1 / 1; }
.pillar-lightbox-image {
  max-width: 100%;
  max-height: calc(100dvh - 5.5rem);
  border-radius: 12px;
  object-fit: contain;
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.45);
  cursor: default;
  -webkit-user-drag: none;
}
.pillar-lightbox-bar {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: max(0.75rem, env(safe-area-inset-top)) 0.75rem 0.75rem 1.25rem;
  pointer-events: none;
}
.pillar-lightbox-bar > * { pointer-events: auto; }
.pillar-lightbox-count { font-size: 0.8rem; font-variant-numeric: tabular-nums; opacity: 0.75; }
.pillar-lightbox-button {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 9999px;
  background: rgb(255 255 255 / 0.12);
  transition: background-color 150ms ease, opacity 150ms ease, transform 150ms ease;
}
.pillar-lightbox-button:hover:enabled { background: rgb(255 255 255 / 0.22); }
.pillar-lightbox-button:active:enabled { transform: scale(0.94); }
.pillar-lightbox-button:disabled { opacity: 0.3; }
.pillar-lightbox-button:focus-visible { outline: 2px solid var(--ds-brand, #a855f7); outline-offset: 2px; }
.pillar-lightbox-prev,
.pillar-lightbox-next { position: absolute; top: 50%; margin-top: -1.25rem; }
.pillar-lightbox-prev { left: 0.75rem; }
.pillar-lightbox-next { right: 0.75rem; }
@media (max-width: 639px) {
  .pillar-lightbox-stage { padding-inline: 0.75rem; }
  .pillar-lightbox-prev,
  .pillar-lightbox-next { top: auto; bottom: max(1rem, env(safe-area-inset-bottom)); margin-top: 0; }
}

/* Backdrop and controls fade; the photo's own zoom runs from script. */
.pillar-lightbox-enter-active,
.pillar-lightbox-leave-active { transition: opacity 220ms ease; }
.pillar-lightbox-enter-from,
.pillar-lightbox-leave-to { opacity: 0; }
/* While the photo flies home, fade only the backdrop and controls, not the photo with them. */
.pillar-lightbox-homing.pillar-lightbox-leave-active { transition: background-color 260ms ease; }
.pillar-lightbox-homing.pillar-lightbox-leave-to { opacity: 1; background-color: transparent; }
.pillar-lightbox-homing .pillar-lightbox-bar,
.pillar-lightbox-homing .pillar-lightbox-button { opacity: 0; transition: opacity 160ms ease; }

@media (prefers-reduced-motion: no-preference) {
  .pillar-lightbox-next-enter-active,
  .pillar-lightbox-next-leave-active,
  .pillar-lightbox-prev-enter-active,
  .pillar-lightbox-prev-leave-active { transition: opacity 220ms ease, transform 260ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-lightbox-next-enter-from,
  .pillar-lightbox-prev-leave-to { opacity: 0; transform: translateX(32px) scale(0.98); }
  .pillar-lightbox-next-leave-to,
  .pillar-lightbox-prev-enter-from { opacity: 0; transform: translateX(-32px) scale(0.98); }
}
@media (prefers-reduced-motion: reduce) {
  .pillar-lightbox-next-enter-active,
  .pillar-lightbox-next-leave-active,
  .pillar-lightbox-prev-enter-active,
  .pillar-lightbox-prev-leave-active { transition: opacity 150ms ease; }
  .pillar-lightbox-next-enter-from,
  .pillar-lightbox-next-leave-to,
  .pillar-lightbox-prev-enter-from,
  .pillar-lightbox-prev-leave-to { opacity: 0; }
}
</style>
