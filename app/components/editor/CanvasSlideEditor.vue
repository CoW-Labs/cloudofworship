<template>
  <div
    ref="root"
    class="canvas-editor absolute inset-0 z-20 outline-none"
    :class="passThrough ? 'pointer-events-none' : ''"
    tabindex="-1"
    @keydown="onKeydown"
    @pointerdown.self="selectedId = null"
  >
    <div
      v-for="box in shown"
      :key="box.id"
      class="canvas-box absolute"
      :class="{
        'is-selected': box.id === selectedId,
        'is-editing': box.id === editingId,
        'is-annotating': box.id === annotatingId,
        // A text slide's own boxes hold a live editor, so only their edge and
        // corners take the pointer; a custom box has nothing to type into.
        'is-pass': passThrough && box.source !== 'custom',
      }"
      :style="boxFrameStyle(box)"
      @pointerdown="onBoxDown($event, box)"
      @dblclick="startEdit(box)"
    >
      <template v-if="passThrough && box.source !== 'custom'">
        <span
          v-for="edge in edges"
          :key="edge"
          class="canvas-edge absolute"
          :class="`edge-${edge}`"
          @pointerdown="onBoxDown($event, box)"
        ></span>
      </template>

      <template v-if="box.id === selectedId && box.id !== editingId && box.id !== annotatingId">
        <span
          v-for="corner in corners"
          :key="corner"
          class="canvas-handle absolute"
          :class="`handle-${corner}`"
          @pointerdown="onHandleDown($event, box, corner)"
        ></span>
      </template>

      <!-- Typing into a custom box. It takes the look of the text it covers, so
           what is typed reads as it will on screen. -->
      <div
        v-if="box.id === editingId"
        :ref="setEditEl"
        class="canvas-edit"
        :style="editStyle"
        contenteditable="plaintext-only"
        spellcheck="false"
        @vue:mounted="seedEdit"
        @pointerdown.stop
        @blur="finishEdit(true)"
        @keydown.enter.exact.prevent="finishEdit(true)"
        @keydown.esc.stop.prevent="finishEdit(false)"
      ></div>
    </div>

    <!-- The words being dragged over -->
    <span
      v-for="(rect, i) in draftRects"
      :key="`w${i}`"
      class="absolute pointer-events-none rounded-sm opacity-50"
      :style="{ ...rect, backgroundColor: annotationColor }"
    ></span>

    <!-- Annotate: opens from the selected box, then turns into its controls -->
    <div
      v-if="selected && canAnnotate(selected) && !editingId && !gesture.active.value"
      class="canvas-popover pointer-events-auto absolute z-30 flex items-center gap-1 whitespace-nowrap rounded-full bg-white p-1 text-xs font-medium text-gray-700 shadow-lg ring-1 ring-gray-200/70 dark:bg-[#171d2b] dark:text-[#d5dae3] dark:ring-white/5"
      :style="popoverStyle"
      @pointerdown.stop
      @dblclick.stop
    >
      <button
        v-if="!annotatingId"
        type="button"
        class="flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#2b3242]"
        @click="startAnnotating(selected)"
      >
        <HighlightIcon class="h-4 w-4" />
        Annotate
      </button>
      <template v-else>
        <button
          v-for="color in annotationColors"
          :key="color.value"
          type="button"
          class="ml-1 h-5 w-5 rounded-full"
          :class="
            color.value === annotationColor
              ? 'ring-2 ring-primary-500 ring-offset-1 dark:ring-offset-[#171d2b]'
              : 'ring-1 ring-inset ring-black/10'
          "
          :style="{ backgroundColor: color.value }"
          :aria-label="color.name"
          :aria-pressed="color.value === annotationColor"
          @click="annotationColor = color.value"
        ></button>
        <span v-if="!hasAnnotations" class="px-2 text-gray-500 dark:text-[#9aa3b2]">
          Drag over words
        </span>
        <button
          v-else
          type="button"
          class="ml-1 rounded-full px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#2b3242]"
          @click="clearAnnotations"
        >
          Clear
        </button>
        <button
          type="button"
          class="rounded-full px-3 py-1.5 text-primary-600 hover:bg-gray-100 dark:text-primary-400 dark:hover:bg-[#2b3242]"
          @click="stopAnnotating"
        >
          Done
        </button>
      </template>
      <!-- The title, reference or credits under the words can be turned off,
           but only in settings, so point there from the box itself. -->
      <button
        v-if="!annotatingId && footnoteSetting"
        type="button"
        class="flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#2b3242]"
        @click="openFootnoteSetting"
      >
        <SettingsIcon class="h-4 w-4" />
        Footnote settings
      </button>
    </div>

    <!-- Guides while a box moves: the slide's centre, always, and any edge or
         centre the box has reached. -->
    <template v-if="gesture.active.value">
      <span
        v-for="x in guideLines.x"
        :key="`x${x}`"
        class="canvas-guide canvas-guide-v"
        :class="{ 'is-lit': gesture.guides.value.x.includes(x) }"
        :style="{ left: `${x * 100}%` }"
      ></span>
      <span
        v-for="y in guideLines.y"
        :key="`y${y}`"
        class="canvas-guide canvas-guide-h"
        :class="{ 'is-lit': gesture.guides.value.y.includes(y) }"
        :style="{ top: `${y * 100}%` }"
      ></span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core"
import type { Slide, SlideStyle, TextBox } from "~/types"
import type { CanvasSelection } from "~/composables/useCanvasEditor"
import { useBoxGesture, type BoxHandle } from "~/composables/useBoxGesture"
import {
  claimCanvasEditor,
  publishCanvasEditor,
  releaseCanvasEditor,
} from "~/composables/useCanvasEditor"
import { useAppStore } from "~/store/app"
import {
  addAnnotation,
  annotationColors,
  nearestWord,
  readWords,
  shownAnnotations,
  type AnnotationWord,
} from "~/utils/annotations"
import { cancelLayoutJob, scheduleLayoutJob, type LayoutJob } from "~/utils/layoutBatch"
import {
  boxFrameStyle,
  boxesFromRects,
  canAddBox,
  clampBox,
  htmlToText,
  newCustomBox,
  roundBox,
  slotOfBlock,
  stripInline,
  textBoxesOf,
  textToHtml,
} from "~/utils/textBoxes"

const props = defineProps<{
  slide: Slide
  /**
   * The slide's text is edited in place by an editor inside each box (a text
   * slide), so a click inside a box must reach it. Only the box's edge and
   * corners move it.
   */
  passThrough?: boolean
}>()

const emit = defineEmits<{
  (e: "update-style", style: SlideStyle): void
}>()

const corners: BoxHandle[] = ["nw", "ne", "sw", "se"]
const edges = ["top", "right", "bottom", "left"] as const

const root = ref<HTMLElement | null>(null)
const selectedId = ref<string | null>(null)

// A slide that still follows its layout has no boxes of its own. Its blocks
// are measured off the screen so they can be grabbed, and are saved only when
// one is first changed, so opening a schedule never writes anything.
const stored = computed(() => textBoxesOf(props.slide))
const measured = ref<TextBox[]>([])
const current = computed<TextBox[]>(() => stored.value ?? measured.value)

const gesture = useBoxGesture({
  frame: () => root.value,
  boxes: () => current.value,
  onCommit: (box, handle) => {
    commit(current.value.map((other) => (other.id === box.id ? box : other)))
    usePosthogCapture(
      handle === "move" ? "CANVAS_BOX_MOVED" : "CANVAS_BOX_RESIZED",
      { slideType: props.slide.type }
    )
  },
})

const shown = computed(() =>
  gesture.draft.value
    ? current.value.map((box) =>
        box.id === gesture.draft.value!.id ? gesture.draft.value! : box
      )
    : current.value
)

const selected = computed(
  () => current.value.find((box) => box.id === selectedId.value) ?? null
)

// The centre is always shown while a box moves; the rest appear as the box
// reaches them.
const guideLines = computed(() => ({
  x: [...new Set([0.5, ...gesture.guides.value.x])],
  y: [...new Set([0.5, ...gesture.guides.value.y])],
}))

const commit = (boxes: TextBox[]) =>
  emit("update-style", { ...props.slide.slideStyle, textBoxes: boxes })

// ── Measuring the layout the slide has today ────────────────────────────────
// The element each measured box was read from, so a box that has not been saved
// yet can still carry its text along while it moves.
const measuredBlocks = new Map<string, HTMLElement>()

const measureJob: LayoutJob = {
  read: () => {
    const frame = root.value
    const stage = frame?.parentElement
    // Not mid-drag: a block that is being carried reports its carried position.
    if (!frame || !stage || stored.value || gesture.active.value) return
    const frameRect = frame.getBoundingClientRect()
    const blocks = Array.from(
      stage.querySelectorAll(".slide-layout-ctn > *")
    ).filter(
      (block): block is HTMLElement =>
        block instanceof HTMLElement &&
        !block.classList.contains("bible-overlay-scrim")
    )
    const range = document.createRange()
    const read = blocks.map((block, index) => {
      range.selectNodeContents(block)
      const words = range.getBoundingClientRect()
      return {
        block,
        slot: slotOfBlock(block, index, props.slide.layout),
        rect: block.getBoundingClientRect(),
        text: { left: words.left, width: words.width },
      }
    })
    measuredBlocks.clear()
    read.forEach(({ slot, block }) => measuredBlocks.set(`slot-${slot}`, block))
    const next = boxesFromRects(frameRect, read)
    // Verse navigation re-measures on every step, and the blocks usually sit
    // where they were. Keep the old array then, so nothing re-renders.
    if (!sameBoxes(measured.value, next)) measured.value = next
  },
}

const sameBoxes = (a: TextBox[], b: TextBox[]) =>
  a.length === b.length &&
  a.every(
    (box, i) =>
      box.id === b[i]!.id &&
      box.x === b[i]!.x &&
      box.y === b[i]!.y &&
      box.w === b[i]!.w &&
      box.h === b[i]!.h
  )

const measureSoon = useDebounceFn(() => scheduleLayoutJob(measureJob), 120)

watch(
  () => [
    props.slide.id,
    props.slide.layout,
    props.slide.contents?.join("|"),
    props.slide.slideStyle?.fontSize,
    props.slide.slideStyle?.fontSizePercent,
    props.slide.slideStyle?.font,
    props.slide.slideStyle?.alignment,
    props.slide.slideStyle?.theme,
    props.slide.slideStyle?.autoFitLines,
    props.slide.slideStyle?.lineSpacing,
    props.slide.slideStyle?.windowPadding?.top,
    props.slide.slideStyle?.windowPadding?.right,
    props.slide.slideStyle?.windowPadding?.bottom,
    props.slide.slideStyle?.windowPadding?.left,
    !!stored.value,
  ],
  () => {
    if (!stored.value) measureSoon()
  },
  { flush: "post" }
)
watch(
  () => props.slide.id,
  () => {
    selectedId.value = null
    editingId.value = null
    measured.value = []
  }
)

// ── Interaction ─────────────────────────────────────────────────────────────
const claimFocus = () => root.value?.focus({ preventScroll: true })

const onBoxDown = (event: PointerEvent, box: TextBox) => {
  // A press on a text slide's own box that is not on its edge belongs to the
  // editor inside it. (The edge strips and custom boxes land here.)
  if (editingId.value === box.id) return
  if (annotatingId.value === box.id) return beginHighlight(event, box)
  selectedId.value = box.id
  claimFocus()
  gesture.begin(event, box, "move")
}
const onHandleDown = (event: PointerEvent, box: TextBox, corner: BoxHandle) =>
  gesture.begin(event, box, corner)

// Clicking into a text slide's box puts the caret in its editor, which never
// touches the canvas, so selection follows focus instead.
const onFocusIn = (event: FocusEvent) => {
  const id = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-box]")
    ?.dataset.box
  if (id && current.value.some((box) => box.id === id)) selectedId.value = id
}

const addBox = () => {
  if (!canAddBox(current.value)) return
  const box = newCustomBox(current.value)
  commit([...current.value, box])
  selectedId.value = box.id
  pendingEdit.value = box.id
  usePosthogCapture("CANVAS_BOX_ADDED", { slideType: props.slide.type })
}

const removeBox = () => {
  const box = selected.value
  if (!box || box.source !== "custom") return
  commit(current.value.filter((other) => other.id !== box.id))
  selectedId.value = null
  usePosthogCapture("CANVAS_BOX_DELETED", { slideType: props.slide.type })
}

const resetLayout = () => {
  const { textBoxes: _boxes, ...rest } = props.slide.slideStyle ?? {}
  selectedId.value = null
  editingId.value = null
  emit("update-style", rest)
  usePosthogCapture("CANVAS_LAYOUT_RESET", { slideType: props.slide.type })
}

// Size and alignment of the selected box come from the toolbars.
// A template's words carry inline styles of their own. They are only a
// starting point, so a change from the toolbar replaces them instead of being
// outranked by them.
const INLINE_FOR: Partial<Record<keyof TextBox, string>> = {
  bold: "font-weight",
  fontSizePercent: "font-size",
  color: "color",
  font: "font-family",
}
const withoutInlineStyles = (box: TextBox, patch: Partial<TextBox>) => {
  if (!box.html) return patch
  const props = (Object.keys(patch) as (keyof TextBox)[])
    .map((key) => INLINE_FOR[key])
    .filter((p): p is string => !!p)
  return props.length ? { ...patch, html: stripInline(box.html, props) } : patch
}

const patchSelected = (patch: Partial<TextBox>) => {
  const box = selected.value
  if (!box) return
  commit(
    current.value.map((other) =>
      other.id === box.id
        ? roundBox(clampBox({ ...other, ...withoutInlineStyles(other, patch) }))
        : other
    )
  )
  usePosthogCapture("CANVAS_BOX_STYLED", {
    slideType: props.slide.type,
    property: Object.keys(patch)[0],
  })
}

const NUDGE = 0.005

// Moves the selected box one step, the same way a drag does. Returns whether
// the key was an arrow.
const nudge = (event: KeyboardEvent) => {
  const box = selected.value
  if (!box || annotatingId.value) return false
  const step = event.shiftKey ? NUDGE * 4 : NUDGE
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const move = moves[event.key]
  if (!move) return false
  event.preventDefault()
  commit(
    current.value.map((other) =>
      other.id === box.id
        ? roundBox(clampBox({ ...other, x: box.x + move[0], y: box.y + move[1] }))
        : other
    )
  )
  usePosthogCapture("CANVAS_BOX_MOVED", { slideType: props.slide.type, method: "keyboard" })
  return true
}

const onKeydown = (event: KeyboardEvent) => {
  const box = selected.value
  if (!box || editingId.value) return
  if (annotatingId.value) {
    if (event.key === "Escape") stopAnnotating()
    return
  }
  // Keys on the popover's button belong to the button.
  if ((event.target as HTMLElement | null)?.closest(".canvas-popover")) return
  if (nudge(event)) return
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault()
    removeBox()
  } else if (event.key === "Escape") {
    selectedId.value = null
  } else if (event.key === "Enter") {
    event.preventDefault()
    startEdit(box)
  }
}

// While a box is selected the arrows belong to it wherever the focus is (after
// a toolbar click, say), not to verse navigation, which steps aside. Typing
// keeps its arrows, and the other keys stay with the canvas itself.
const onWindowKeydown = (event: KeyboardEvent) => {
  if (!selected.value || editingId.value || event.defaultPrevented) return
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (root.value?.contains(target)) return
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  )
    return
  nudge(event)
}

// A press anywhere outside this slide's editor (the schedule, the Live Output,
// another panel) lets go of the box, so the arrow keys go back to moving
// verses and slides. The toolbars sit inside the editor, so using them to style
// the box keeps it selected.
const onWindowPointerDown = (event: PointerEvent) => {
  if (!selectedId.value || editingId.value) return
  const editor = root.value?.closest("[data-cow-popover-boundary]") ?? root.value
  const target = event.target as Node | null
  if (target && editor?.contains(target)) return
  selectedId.value = null
}

// ── Moving the text with the box ────────────────────────────────────────────
// While a box moves, the text itself follows the pointer. It is moved with the
// `translate` property, which the browser does on the compositor with no layout
// and no re-wrapping, and which composes with any transform the text already
// has (a rotated Bible label). Nothing is saved until the drop, so no other
// window, teammate or store hears about it. Resizing re-wraps the text, so that
// stays an outline until release.
let dragBlock: HTMLElement | null = null
let dragOrigin: TextBox | null = null
let dragFrame = { width: 1, height: 1 }
let releaseTimer: ReturnType<typeof setTimeout> | undefined

const blockFor = (id: string) =>
  (stored.value ? realBlock(id) : measuredBlocks.get(id)) ?? null

const releaseDragBlock = () => {
  clearTimeout(releaseTimer)
  if (dragBlock) {
    dragBlock.style.translate = ""
    dragBlock.style.willChange = ""
  }
  dragBlock = null
  dragOrigin = null
}

watch(
  () => gesture.draft.value,
  (draft) => {
    if (draft && gesture.handle.value === "move") {
      if (!dragBlock) {
        dragBlock = blockFor(draft.id)
        dragOrigin = current.value.find((box) => box.id === draft.id) ?? null
        const rect = root.value?.getBoundingClientRect()
        dragFrame = { width: rect?.width || 1, height: rect?.height || 1 }
        if (dragBlock) dragBlock.style.willChange = "translate"
      }
      if (dragBlock && dragOrigin) {
        dragBlock.style.translate = `${(draft.x - dragOrigin.x) * dragFrame.width}px ${
          (draft.y - dragOrigin.y) * dragFrame.height
        }px`
      }
      return
    }
    if (draft || !dragBlock) return
    // A click or a cancelled drag changes nothing, so the text goes straight
    // back. A drop is saved a moment later; the text stays where it was dropped
    // until the slide has drawn the new position, so it never jumps back first.
    if (!gesture.committed.value) releaseDragBlock()
    else releaseTimer = setTimeout(releaseDragBlock, 400)
  },
  { flush: "sync" }
)
watch(
  current,
  () => {
    if (!gesture.active.value) releaseDragBlock()
  },
  { flush: "post" }
)

// ── Typing into a custom box ────────────────────────────────────────────────
// The real text is hidden while it is edited and a plain editable element
// takes its place, dressed in the text's own computed style (read once, when
// editing starts). What is typed is plain text; size, alignment and the rest
// come from the toolbars like any other box.
const editingId = ref<string | null>(null)
const editStyle = ref<Record<string, string>>({})
const pendingEdit = ref<string | null>(null)
let editEl: HTMLElement | null = null
let hidden: HTMLElement | null = null
const setEditEl = (el: unknown) => {
  editEl = el instanceof HTMLElement ? el : null
}

const realBlock = (id: string) =>
  root.value?.parentElement?.querySelector<HTMLElement>(`[data-box="${CSS.escape(id)}"]`) ?? null

const startEdit = (box: TextBox) => {
  if (box.source !== "custom" || editingId.value || annotatingId.value) return
  const block = realBlock(box.id)
  if (!block) return
  const style = getComputedStyle(block)
  editStyle.value = {
    fontSize: style.fontSize,
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    color: style.color,
    textAlign: style.textAlign,
    textTransform: style.textTransform,
    textShadow: style.textShadow,
  }
  hidden = block
  block.style.visibility = "hidden"
  selectedId.value = box.id
  editingId.value = box.id
}

const seedEdit = () => {
  const el = editEl
  const box = current.value.find((other) => other.id === editingId.value)
  if (!el || !box) return
  el.innerText = htmlToText(box.html)
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

const finishEdit = (save: boolean) => {
  const id = editingId.value
  if (!id) return
  const text = (editEl?.innerText ?? "").replace(/\n+$/, "")
  editingId.value = null
  if (hidden) hidden.style.visibility = ""
  hidden = null
  const box = current.value.find((other) => other.id === id)
  if (save && box && text.trim() && textToHtml(text) !== box.html) {
    commit(
      current.value.map((other) =>
        other.id === id ? { ...other, html: textToHtml(text) } : other
      )
    )
  }
  claimFocus()
}

// A new box starts out being typed into, once the slide has drawn it.
watch(
  current,
  () => {
    const id = pendingEdit.value
    if (!id) return
    nextTick(() => {
      const box = current.value.find((other) => other.id === id)
      if (!box || !realBlock(id)) return
      pendingEdit.value = null
      startEdit(box)
    })
  },
  { flush: "post" }
)

// ── Annotating ──────────────────────────────────────────────────────────────
// Words are highlighted by dragging over them (or clicking one), and a click on
// a highlight removes it. The words are measured once, when the press starts.
const appStore = useAppStore()
const annotatingId = ref<string | null>(null)
const annotationColor = ref<string>(annotationColors[0].value)
const draftRects = ref<Record<string, string>[]>([])
let endHighlight: (() => void) | null = null

// A text slide's own boxes hold a live editor, and a countdown or clock
// changes its text by itself.
const canAnnotate = (box: TextBox) =>
  box.source === "custom" ||
  (!props.passThrough &&
    props.slide.layout !== slideLayoutTypes.countdown &&
    props.slide.layout !== slideLayoutTypes.time)

// The setting behind the selected box, when it is the one under the lyrics or
// verse. Without that box (full text layout) slot 1 holds the lyrics.
const footnoteSetting = computed(() => {
  if (selected.value?.source !== 1 || props.slide.layout !== slideLayoutTypes.bible)
    return null
  switch (props.slide.type) {
    case slideTypes.song:
    case slideTypes.songSetlist:
    case slideTypes.hymn:
      return "Song/hymn title and artistes"
    case slideTypes.bible:
      return "Footnotes and credits"
    default:
      return null
  }
})

const openFootnoteSetting = () => {
  const setting = footnoteSetting.value
  if (!setting) return
  // Let go of the box, or the arrow keys would move it behind the settings.
  selectedId.value = null
  useGlobalEmit(appWideActions.openSettings, {
    page: "Slide Settings",
    setting,
    source: "text-box",
  })
}

const boxKey = (box: TextBox) =>
  box.source === "custom" ? box.id : String(box.source)

const annotations = computed(() => props.slide.slideStyle?.annotations)
const isLive = () => appStore.currentState.liveSlideId === props.slide.id

// What the box shows right now, read again when the words or highlights change.
const boxText = ref("")
watch(
  () => [annotatingId.value, props.slide.contents?.join("|"), annotations.value],
  () => {
    const block = annotatingId.value ? blockFor(annotatingId.value) : null
    boxText.value = block ? readWords(block).text : ""
  },
  { flush: "post" }
)
const annotationsHere = (box: TextBox, text: string) =>
  shownAnnotations(annotations.value, boxKey(box), text)
const hasAnnotations = computed(
  () => !!selected.value && annotationsHere(selected.value, boxText.value).length > 0
)

const saveAnnotations = (next: NonNullable<SlideStyle["annotations"]>) =>
  emit("update-style", { ...props.slide.slideStyle, annotations: next })

const startAnnotating = (box: TextBox) => {
  annotatingId.value = box.id
  claimFocus()
  usePosthogCapture("ANNOTATE_OPENED", { slideType: props.slide.type })
}
const stopAnnotating = () => {
  endHighlight?.()
  annotatingId.value = null
  claimFocus()
}
// Selecting another box, or none, leaves annotating.
watch(selectedId, (id) => {
  if (annotatingId.value && annotatingId.value !== id) {
    endHighlight?.()
    annotatingId.value = null
  }
})

const beginHighlight = (event: PointerEvent, box: TextBox) => {
  if (event.button !== 0) return
  event.preventDefault()
  claimFocus()
  endHighlight?.()
  const block = blockFor(box.id)
  const frame = root.value?.getBoundingClientRect()
  if (!block?.isConnected || !frame) return
  const { text, words } = readWords(block)
  const slideId = props.slide.id
  const from = nearestWord(words, event.clientX, event.clientY)
  if (from < 0) return
  let to = from

  const covered = (): AnnotationWord[] =>
    words.slice(Math.min(from, to), Math.max(from, to) + 1)
  const draw = () => {
    draftRects.value = covered().flatMap((word) =>
      word.rects.map((r) => ({
        left: `${((r.left - frame.left) / frame.width) * 100}%`,
        top: `${((r.top - frame.top) / frame.height) * 100}%`,
        width: `${(r.width / frame.width) * 100}%`,
        height: `${(r.height / frame.height) * 100}%`,
      }))
    )
  }
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== event.pointerId) return
    const next = nearestWord(words, move.clientX, move.clientY)
    if (next === to) return
    to = next
    draw()
  }
  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== event.pointerId) return
    endHighlight?.()
    if (props.slide.id !== slideId) return
    const picked = covered()
    const start = picked[0]!.start
    const end = picked[picked.length - 1]!.end
    const pressed =
      from === to
        ? annotationsHere(box, text).find((mark) => mark.start < end && start < mark.end)
        : undefined
    if (pressed) {
      saveAnnotations((annotations.value ?? []).filter((mark) => mark !== pressed))
      usePosthogCapture("ANNOTATION_REMOVED", {
        slideType: props.slide.type,
        method: "click",
        isLive: isLive(),
      })
      return
    }
    saveAnnotations(
      addAnnotation(annotations.value, {
        box: boxKey(box),
        start,
        end,
        quote: text.slice(start, end),
        length: text.length,
        color: annotationColor.value,
      })
    )
    usePosthogCapture("ANNOTATION_ADDED", {
      slideType: props.slide.type,
      color: annotationColors.find((c) => c.value === annotationColor.value)?.name.toLowerCase(),
      wordCount: picked.length,
      isLive: isLive(),
    })
  }
  const cancel = () => endHighlight?.()
  endHighlight = () => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", cancel)
    draftRects.value = []
    endHighlight = null
  }
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", cancel)
  draw()
}

const clearAnnotations = () => {
  const box = selected.value
  if (!box) return
  const here = annotationsHere(box, boxText.value)
  saveAnnotations((annotations.value ?? []).filter((mark) => !here.includes(mark)))
  usePosthogCapture("ANNOTATION_REMOVED", {
    slideType: props.slide.type,
    method: "clear",
    isLive: isLive(),
  })
}

// Under the box where there is room, above it for a box low on the slide, and
// along the slide's bottom edge for one that fills it. The top is left to the
// toolbar that floats there.
const popoverStyle = computed(() => {
  const box = selected.value
  if (!box) return {}
  const left = `clamp(8.5rem, ${(box.x + box.w / 2) * 100}%, calc(100% - 8.5rem))`
  if (box.y + box.h < 0.86)
    return { left, top: `calc(${(box.y + box.h) * 100}% + 10px)`, transform: "translateX(-50%)" }
  if (box.y > 0.35)
    return { left, top: `calc(${box.y * 100}% - 10px)`, transform: "translate(-50%, -100%)" }
  return { left, bottom: "8px", transform: "translateX(-50%)" }
})

// ── What the toolbars see ───────────────────────────────────────────────────
// What the selected box actually draws, read from the page once per change.
// A box that sets no style of its own follows the slide and the template, so
// its own fields alone cannot say whether it is bold or which font it uses.
const toHex = (rgb: string) => {
  const parts = rgb.match(/\d+(\.\d+)?/g)?.map(Number)
  if (!parts || parts.length < 3) return undefined
  return `#${parts
    .slice(0, 3)
    .map((n) => Math.round(n).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase()
}
const shownStyle = (id: string): CanvasSelection["shown"] => {
  const block = realBlock(id)
  if (!block) return undefined
  // The words sit inside the box, so read the first text element in it.
  const text = block.querySelector<HTMLElement>("p, span, strong, em") ?? block
  const style = getComputedStyle(text)
  const align = getComputedStyle(block).textAlign
  return {
    bold: Number(style.fontWeight) >= 600,
    italic: style.fontStyle === "italic",
    alignment: align === "center" ? "center" : align === "right" || align === "end" ? "right" : "left",
    font: style.fontFamily.split(",")[0]?.trim().replace(/^["']|["']$/g, ""),
    color: toHex(style.color),
  }
}

watch(
  () => [
    selected.value?.id,
    selected.value?.alignment,
    selected.value?.fontSizePercent,
    selected.value?.color,
    selected.value?.bold,
    selected.value?.italic,
    selected.value?.source,
    selected.value?.uppercase,
    selected.value?.outlined,
    selected.value?.linesBackground,
    selected.value?.font,
    current.value.length,
    !!stored.value,
    // A box that sets nothing follows the slide, so the slide's own styles
    // change what it shows too.
    props.slide.slideStyle?.font,
    props.slide.slideStyle?.textBold,
    props.slide.slideStyle?.textColor,
    props.slide.slideStyle?.alignment,
  ],
  () =>
    publishCanvasEditor({
      selected: selected.value
        ? {
            id: selected.value.id,
            source: selected.value.source,
            italic: selected.value.italic,
            alignment: selected.value.alignment,
            fontSizePercent: selected.value.fontSizePercent,
            color: selected.value.color,
            bold: selected.value.bold,
            uppercase: selected.value.uppercase,
            outlined: selected.value.outlined,
            linesBackground: selected.value.linesBackground,
            font: selected.value.font,
            shown: shownStyle(selected.value.id),
          }
        : null,
      canAdd: canAddBox(current.value),
      hasLayout: !!stored.value,
    }),
  // After the DOM has the new styles, so what is read is what is drawn.
  { immediate: true, flush: "post" }
)

let observer: ResizeObserver | null = null
let focusStage: HTMLElement | null = null
onMounted(() => {
  claimCanvasEditor(props.slide.id, {
    add: addBox,
    reset: resetLayout,
    patchSelected,
  })
  scheduleLayoutJob(measureJob)
  document.fonts?.ready.then(() => measureSoon())
  if (root.value && typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => !stored.value && measureSoon())
    observer.observe(root.value)
  }
  focusStage = root.value?.parentElement ?? null
  focusStage?.addEventListener("focusin", onFocusIn)
  window.addEventListener("keydown", onWindowKeydown)
  window.addEventListener("pointerdown", onWindowPointerDown, true)
})

// The bridge follows the open slide.
watch(
  () => props.slide.id,
  (id, previous) => {
    if (previous) releaseCanvasEditor(previous)
    claimCanvasEditor(id, { add: addBox, reset: resetLayout, patchSelected })
  }
)

onBeforeUnmount(() => {
  endHighlight?.()
  releaseDragBlock()
  if (hidden) hidden.style.visibility = ""
  cancelLayoutJob(measureJob)
  observer?.disconnect()
  focusStage?.removeEventListener("focusin", onFocusIn)
  window.removeEventListener("keydown", onWindowKeydown)
  window.removeEventListener("pointerdown", onWindowPointerDown, true)
  releaseCanvasEditor(props.slide.id)
})
</script>

<style scoped>
.canvas-box {
  /* The root passes pointers through on a text slide, and this property is
     inherited, so a box has to take them back. */
  pointer-events: auto;
  border: 1px dashed rgba(255, 255, 255, 0.45);
  border-radius: 4px;
  cursor: move;
  touch-action: none;
  transition: border-color 120ms ease, background-color 120ms ease;
}
.canvas-box:hover {
  border-color: rgba(255, 255, 255, 0.85);
  background-color: rgba(255, 255, 255, 0.05);
}
.canvas-box.is-selected {
  border: 2px solid rgb(168, 85, 247); /* purple-500 */
  background-color: rgba(168, 85, 247, 0.08);
}
/* Clicks go through to the editor inside; the edge strips and corners remain. */
.canvas-box.is-pass {
  pointer-events: none;
  cursor: text;
}
/* The words are what is grabbed now, not the box. */
.canvas-box.is-annotating {
  cursor: text;
  background-color: transparent;
}
.canvas-box.is-editing {
  display: flex;
  flex-direction: column;
  justify-content: center;
  cursor: text;
}

.canvas-edge {
  pointer-events: auto;
  cursor: move;
  touch-action: none;
}
.edge-top { left: 0; right: 0; top: -5px; height: 10px; }
.edge-bottom { left: 0; right: 0; bottom: -5px; height: 10px; }
.edge-left { top: 0; bottom: 0; left: -5px; width: 10px; }
.edge-right { top: 0; bottom: 0; right: -5px; width: 10px; }

.canvas-handle {
  pointer-events: auto;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: #fff;
  border: 2px solid rgb(168, 85, 247);
  touch-action: none;
}
.handle-nw { left: -6px; top: -6px; cursor: nwse-resize; }
.handle-ne { right: -6px; top: -6px; cursor: nesw-resize; }
.handle-sw { left: -6px; bottom: -6px; cursor: nesw-resize; }
.handle-se { right: -6px; bottom: -6px; cursor: nwse-resize; }

.canvas-edit {
  outline: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
}

/* One line each way: faint until the box reaches it, then lit. */
.canvas-guide {
  position: absolute;
  pointer-events: none;
  background: rgba(255, 255, 255, 0.35);
}
.canvas-guide-v { top: 0; bottom: 0; width: 1px; }
.canvas-guide-h { left: 0; right: 0; height: 1px; }
.canvas-guide.is-lit {
  background: rgb(216, 180, 254); /* purple-300 */
  box-shadow: 0 0 0 0.5px rgba(168, 85, 247, 0.9);
}
</style>
