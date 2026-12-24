<template>
  <div ref="rootRef" class="inline-flex shrink-0">
    <div ref="triggerRef" class="inline-flex" @click="toggle">
      <slot :open="open" :close="close" />
    </div>

    <Teleport v-if="resolvedBoundary" to="body">
      <Transition v-bind="transitionProps">
        <div
          v-if="open"
          ref="panelRef"
          class="cow-popover-panel fixed z-[60] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-gray-200 focus:outline-none dark:bg-[#1a212e] dark:ring-[#30394a]"
          :class="panelClass"
          :style="panelStyle"
          @click.stop
        >
          <slot name="panel" :open="open" :close="close" />
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from "vue"
import { escapePriority } from "~/composables/useEscapeKey"

const props = withDefaults(
  defineProps<{
    open?: boolean
    boundary?: HTMLElement | null
    maxWidth?: number
    maxHeight?: number
    /** Let a bottom panel shrink to its content within the available height. */
    fitContent?: boolean
    offset?: number
    boundaryPadding?: number
    boundaryOverflow?: number
    panelClass?: string
    /** Which side of the trigger the panel opens on. */
    placement?: "bottom" | "top"
    /** A Vue transition name, for a panel that brings its own open and close
     * motion. `--popover-x` / `--popover-y` on the panel point at the trigger. */
    transitionName?: string
  }>(),
  {
    open: false,
    boundary: null,
    maxWidth: 1100,
    maxHeight: 620,
    offset: 8,
    boundaryPadding: 8,
    boundaryOverflow: 0,
    panelClass: "",
    placement: "bottom",
    transitionName: "",
  }
)

const transitionProps = computed(() =>
  props.transitionName
    ? { name: props.transitionName }
    : {
        enterActiveClass: "transition duration-150 ease-out",
        enterFromClass: "translate-y-1 opacity-0",
        enterToClass: "translate-y-0 opacity-100",
        leaveActiveClass: "transition duration-100 ease-in",
        leaveFromClass: "translate-y-0 opacity-100",
        leaveToClass: "translate-y-1 opacity-0",
      }
)

const emit = defineEmits<{
  (e: "update:open", open: boolean): void
}>()

const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const resolvedBoundary = shallowRef<HTMLElement | null>(null)
const panelStyle = ref<CSSProperties>({ visibility: "hidden" })

let boundaryObserver: ResizeObserver | undefined
let positionFrame: number | undefined

const resolveBoundary = () =>
  props.boundary ||
  rootRef.value?.closest<HTMLElement>("[data-cow-popover-boundary]") ||
  null

const getBoundary = () => resolvedBoundary.value || resolveBoundary()

const updatePosition = () => {
  if (!props.open || !triggerRef.value) return

  const boundary = getBoundary()
  if (!boundary) return

  const boundaryRect = boundary.getBoundingClientRect()
  const triggerRect = triggerRef.value.getBoundingClientRect()
  const viewportWidth = document.documentElement.clientWidth
  const viewportHeight = document.documentElement.clientHeight
  const minimumLeft = Math.max(
    props.boundaryPadding,
    boundaryRect.left - props.boundaryOverflow
  )
  const maximumRight = Math.min(
    viewportWidth - props.boundaryPadding,
    boundaryRect.right + props.boundaryOverflow
  )
  const availableWidth = Math.max(0, maximumRight - minimumLeft)
  const width = Math.min(props.maxWidth, availableWidth)
  let top: number
  let height: number
  if (props.placement === "top") {
    // Grow upward from just above the trigger, for triggers pinned to the
    // bottom of the boundary.
    const minimumTop = Math.max(
      props.boundaryPadding,
      boundaryRect.top - props.boundaryOverflow
    )
    const bottom = triggerRect.top - props.offset
    height = Math.min(props.maxHeight, Math.max(0, bottom - minimumTop))
    top = bottom - height
  } else {
    top = Math.max(
      boundaryRect.top + props.boundaryPadding,
      triggerRect.bottom + props.offset
    )
    const maximumBottom = Math.min(
      viewportHeight - props.boundaryPadding,
      boundaryRect.bottom + props.boundaryOverflow
    )
    height = Math.min(props.maxHeight, Math.max(0, maximumBottom - top))
  }
  const preferredLeft = triggerRect.left + triggerRect.width / 2 - width / 2
  const maximumLeft = Math.max(minimumLeft, maximumRight - width)
  const left = Math.min(Math.max(preferredLeft, minimumLeft), maximumLeft)

  panelStyle.value = {
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`,
    ...(props.fitContent && props.placement === "bottom"
      ? { maxHeight: `${height}px` }
      : { height: `${height}px` }),
    visibility: "visible",
    "--popover-x": `${triggerRect.left + triggerRect.width / 2 - left}px`,
    "--popover-y": `${triggerRect.top + triggerRect.height / 2 - top}px`,
  }
}

const queuePositionUpdate = () => {
  if (positionFrame !== undefined) return
  positionFrame = requestAnimationFrame(() => {
    positionFrame = undefined
    updatePosition()
  })
}

const onScroll = (event: Event) => {
  // Scrolling the panel's own content never moves its trigger.
  if (event.target instanceof Node && panelRef.value?.contains(event.target)) return
  queuePositionUpdate()
}

const observeBoundary = () => {
  boundaryObserver?.disconnect()

  const boundary = getBoundary()
  if (boundary && typeof ResizeObserver !== "undefined") {
    boundaryObserver = new ResizeObserver(queuePositionUpdate)
    boundaryObserver.observe(boundary)
  }
}

const close = () => emit("update:open", false)
const toggle = () => emit("update:open", !props.open)

const stopPositionTracking = () => {
  boundaryObserver?.disconnect()
  if (positionFrame !== undefined) cancelAnimationFrame(positionFrame)
  positionFrame = undefined
  window.removeEventListener("resize", queuePositionUpdate)
  window.removeEventListener("scroll", onScroll, true)
  document.removeEventListener("pointerdown", onPointerDown)
}

const onPointerDown = (event: PointerEvent) => {
  if (
    props.open &&
    event.target instanceof Node &&
    !rootRef.value?.contains(event.target) &&
    !panelRef.value?.contains(event.target)
  ) {
    close()
  }
}

// Escape closes the popover before it reaches anything underneath it.
useEscapeKey(
  () => {
    if (!props.open) return false
    close()
    return true
  },
  { priority: escapePriority.popover }
)

const startPositionTracking = async () => {
  panelStyle.value = { visibility: "hidden" }
  await nextTick()
  if (!props.open || !rootRef.value) return
  updatePosition()
  observeBoundary()
  window.addEventListener("resize", queuePositionUpdate)
  window.addEventListener("scroll", onScroll, true)
  document.addEventListener("pointerdown", onPointerDown)
}

watch(() => props.open, (open) => {
  if (open) void startPositionTracking()
  else stopPositionTracking()
})

watch(
  () => props.boundary,
  async () => {
    resolvedBoundary.value = resolveBoundary()
    if (!props.open) return
    await nextTick()
    updatePosition()
    observeBoundary()
  }
)

watch(
  () => [props.maxWidth, props.maxHeight, props.boundaryOverflow, props.fitContent],
  async () => {
    if (!props.open) return
    await nextTick()
    updatePosition()
  }
)

onMounted(() => {
  resolvedBoundary.value = resolveBoundary()
  if (props.open) void startPositionTracking()
})

onBeforeUnmount(stopPositionTracking)
</script>

<style scoped>
.cow-popover-panel {
  contain: layout paint;
  will-change: left, width, height;
  transform-origin: top center;
  transition:
    width 280ms cubic-bezier(0.22, 1, 0.36, 1),
    height 280ms cubic-bezier(0.22, 1, 0.36, 1),
    left 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

@media (prefers-reduced-motion: reduce) {
  .cow-popover-panel {
    transition-duration: 1ms;
  }
}
</style>
