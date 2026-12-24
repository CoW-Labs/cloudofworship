<template>
  <CowModal
    :model-value="modelValue"
    :style="originStyle"
    :ui="modalUi"
    :aria-label="title"
    @update:model-value="emit('update:modelValue', $event)"
    @after-leave="from?.focus({ preventScroll: true })"
  >
    <div class="cloud-panel text-gray-900 dark:text-white" :class="{ 'is-in': section, 'is-narrow': narrow }">
      <!-- The same frame as Settings: heading, crumbs, border and close button. -->
      <AppSection
        :heading="section ? 'Cloud' : title"
        :sub-heading="section ? CLOUD_SECTION_TITLES[section] : undefined"
        :trail="section === 'sermons' ? sermonTitle : undefined"
        heading-styles="text-lg font-semibold"
        slot-ctn-styles="!p-0"
        @header-click="back"
        @sub-header-click="sermons?.back()"
      >
        <template #actions>
          <button
            class="grid h-8 w-8 place-items-center rounded-lg leading-none transition-colors hover:bg-gray-100 dark:hover:bg-[#222938]"
            aria-label="Close"
            @click="emit('update:modelValue', false)"
          >
            <CloseIcon class="block h-4 w-4 text-gray-600 dark:text-[#a7afbd]" />
          </button>
          <span ref="meter" class="cloud-meter flex items-center gap-2 text-sm font-medium">
            <CloudMini :used="usedBytes" :limit="limitBytes" fill="var(--ds-purple-700)" class="text-gray-400" />
            <span :class="{ 'text-red-700 dark:text-red-300': usedBytes > limitBytes }">
              {{ formatCloudSize(Math.abs(limitBytes - usedBytes)) }}
              {{ usedBytes > limitBytes ? "over" : "left" }}
            </span>
          </span>
        </template>

        <div ref="stage" class="cloud-stage relative min-h-0 flex-1 overflow-hidden">
          <CloudHome ref="home" class="cloud-layer cloud-layer--home" :filled="filled" :inert="!!section" @go="go" />

          <div class="cloud-layer cloud-layer--section" :inert="!section">
            <div ref="grow" class="cloud-grow" />
            <div ref="body" class="cloud-body px-4 pb-5 pt-1" tabindex="-1">
              <CloudStorage v-if="shown === 'storage'" @go="go" />
              <CloudUploads v-else-if="shown === 'uploads'" :meter="() => meter" />
              <CloudSermons
                v-else-if="shown === 'sermons'"
                ref="sermons"
                :scroller="() => body"
                @opened="sermonTitle = $event"
              />
              <CloudTeam v-else-if="shown === 'team'" />
            </div>
          </div>
        </div>
      </AppSection>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"

/**
 * Your church's cloud: storage, uploads, sermons and the team.
 *
 * Mounted the first time the Cloud button is used, never before, so it costs
 * nothing to a church that doesn't open it. Everything that moves here moves by
 * transform and opacity, bar the panel's width as it fits the section, and
 * nothing runs once it has settled or closed.
 */
const props = defineProps<{
  modelValue: boolean
  /** Opens straight at a section, such as Team from "Invite to Workspace". */
  startAt?: CloudSection | null
  /** The button it grows out of. */
  from?: HTMLElement | null
}>()
const emit = defineEmits<{ "update:modelValue": [value: boolean] }>()

const authStore = useAuthStore()
const title = computed(() => cloudTitle(authStore.church?.name))
const { usedBytes, limitBytes, refresh, followPlan } = useCloud()
const { getStorageLimit } = useSubscription()

const MOVE_MS = 420
const section = ref<CloudSection | null>(null)
// Stays through the closing move, then lets the section go.
const shown = ref<CloudSection | null>(null)
const filled = ref(false)
// Only Uploads fills the full width. The rest are one column, so the panel
// closes in around them.
const narrow = ref(false)

const stage = ref<HTMLElement | null>(null)
const meter = ref<HTMLElement | null>(null)
const grow = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)
const home = ref<{ splash: () => void; settle: () => void } | null>(null)
const sermons = ref<{ back: () => void } | null>(null)
// The open sermon, as the last crumb in the heading.
const sermonTitle = ref<string | undefined>()

// The point the modal grows from, measured from the panel's own corner.
const originStyle = ref<Record<string, string>>({})
const setOrigin = () => {
  const button = props.from?.getBoundingClientRect()
  if (!button?.width) {
    originStyle.value = {}
    return
  }
  // Keep in step with .cloud-panel below.
  const share = window.innerWidth < 640 ? 0.94 : window.innerWidth < 1024 ? 0.92 : 0.8
  const width = Math.min(narrow.value ? 620 : 900, window.innerWidth * share)
  const height = Math.min(680, window.innerHeight * 0.85)
  const x = button.left + button.width / 2 - (window.innerWidth - width) / 2
  const y = button.top + button.height / 2 - (window.innerHeight - height) / 2
  originStyle.value = { "--cloud-x": `${Math.round(x)}px`, "--cloud-y": `${Math.round(y)}px` }
}

const modalUi = {
  rounded: "",
  background: "bg-transparent dark:bg-transparent",
  ring: "",
  shadow: "shadow-none",
  width: "w-auto sm:max-w-none",
  margin: "",
  padding: "p-0",
  container: "flex min-h-full items-center justify-center text-center",
  // No blur behind it: that would redraw the whole app under the modal on
  // every frame it moves.
  overlay: { background: "bg-gray-900/50" },
  transition: {
    enter: "cloud-enter",
    enterFrom: "cloud-away",
    enterTo: "cloud-here",
    leave: "cloud-leave",
    leaveFrom: "cloud-here",
    leaveTo: "cloud-away",
  },
}

/** The card a section grows out of, and shrinks back into. */
const cardOf = (name: CloudSection) =>
  stage.value?.querySelector<HTMLElement>(`[data-cloud-go="${name}"]`) ?? null

const placeGrow = (name: CloudSection) => {
  const card = cardOf(name)
  // Measured on the home view, which keeps its full width when the panel narrows.
  const layer = card?.closest<HTMLElement>(".cloud-layer--home")
  if (!card || !layer || !grow.value) return
  // Offsets, not getBoundingClientRect: the home view may be mid-move.
  let x = 0
  let y = 0
  let node: HTMLElement | null = card
  while (node && node !== layer.offsetParent) {
    x += (node === layer ? 0 : node.offsetLeft) - (node === card ? 0 : node.scrollLeft)
    y += (node === layer ? 0 : node.offsetTop) - (node === card ? 0 : node.scrollTop)
    node = node.offsetParent as HTMLElement | null
  }
  grow.value.style.transform = `translate(${x}px, ${y}px) scale(${card.offsetWidth / layer.offsetWidth}, ${card.offsetHeight / layer.offsetHeight})`
}

let origin: CloudSection = "storage"
let clearTimer: ReturnType<typeof setTimeout> | undefined

const go = async (name: CloudSection) => {
  clearTimeout(clearTimer)
  home.value?.settle()
  if (!section.value) {
    origin = name
    if (grow.value && !motionReduced()) {
      grow.value.style.transition = "none"
      placeGrow(name)
      void grow.value.offsetWidth
      grow.value.style.transition = ""
    }
  }
  sermonTitle.value = undefined
  section.value = name
  narrow.value = name !== "uploads"
  shown.value = name
  markCloudOpened(name)
  usePosthogCapture("CLOUD_SECTION_OPENED", { section: name })
  if (name === "team") usePosthogCapture("OPEN_INVITE_MODAL", { location: "cloud" })
  await nextTick()
  body.value?.scrollTo({ top: 0 })
  body.value?.focus({ preventScroll: true })
}

const back = async () => {
  placeGrow(origin)
  section.value = null
  narrow.value = false
  sermonTitle.value = undefined
  clearTimer = setTimeout(() => (shown.value = null), MOVE_MS)
  await nextTick()
  cardOf(origin)?.focus({ preventScroll: true })
}

watch(
  () => props.modelValue,
  async (isOpen) => {
    clearTimeout(clearTimer)
    if (!isOpen) {
      home.value?.settle()
      return
    }
    section.value = shown.value = null
    filled.value = false
    narrow.value = !!props.startAt && props.startAt !== "uploads"
    setOrigin()
    await nextTick()
    await nextTick()
    if (props.startAt) go(props.startAt)
    // One frame with the cloud empty, so it has somewhere to fill from.
    requestAnimationFrame(() => {
      if (!props.modelValue) return
      filled.value = true
      if (!props.startAt) home.value?.splash()
      refresh()
    })
  },
  { immediate: true }
)
// Paying for more room happens on top of the Cloud, so the limit can change while it's open.
watch(getStorageLimit, followPlan)

// The app's one-key shortcuts listen on the window, where an arrow or B would
// change what's on the projector. While the Cloud is open they stop here, after
// anything inside it has had its turn. On the document, since focus can fall
// back to the page itself. Escape and Tab still belong to the dialog.
const keepKeysHere = (event: KeyboardEvent) => {
  if (!props.modelValue || event.ctrlKey || event.metaKey) return
  if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation()
}
onMounted(() => document.addEventListener("keydown", keepKeysHere))
onBeforeUnmount(() => {
  document.removeEventListener("keydown", keepKeysHere)
  clearTimeout(clearTimer)
})
defineExpose({ go })
</script>

<style>
/* Not scoped: the transition classes land on Nuxt UI's own dialog panel. */
.cloud-panel {
  --cloud-share: 94vw;
  --cloud-full: min(900px, var(--cloud-share));
  position: relative;
  width: var(--cloud-full);
  height: min(680px, 85vh);
  border-radius: 1rem;
  contain: layout paint;
  transition: width 0.42s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.cloud-panel.is-narrow {
  width: min(620px, var(--cloud-share));
}
@media (min-width: 640px) {
  .cloud-panel {
    --cloud-share: 92vw;
  }
}
@media (min-width: 1024px) {
  .cloud-panel {
    --cloud-share: 80vw;
  }
}
.cloud-enter,
.cloud-leave {
  transform-origin: var(--cloud-x, 50%) var(--cloud-y, 50%);
}
.cloud-enter {
  transition:
    transform 0.42s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.16s;
}
.cloud-leave {
  transition:
    transform 0.28s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.16s 0.08s;
}
.cloud-away {
  opacity: 0;
  transform: scale(0.05);
}
.cloud-here {
  opacity: 1;
  transform: none;
}

.cloud-panel :focus-visible:not(input, .cloud-body) {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: 3px;
}

.cloud-body:focus {
  outline: none;
}

.cloud-meter {
  transition: opacity 0.25s;
}
.cloud-panel:not(.is-in) .cloud-meter {
  visibility: hidden;
  opacity: 0;
}

.cloud-layer {
  position: absolute;
  inset: 0;
}
/* Always as wide as the full panel (less its border) and centred, so the cards
   don't reflow while the panel narrows around them. */
.cloud-layer--home {
  right: auto;
  left: 50%;
  width: calc(var(--cloud-full) - 2px);
  margin-left: calc((var(--cloud-full) - 2px) / -2);
  transition:
    transform 0.42s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.24s;
}
/* Hidden only once it has faded, but back at once, so focus can return to it. */
.is-in .cloud-layer--home {
  transition:
    transform 0.42s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.24s,
    visibility 0s 0.42s;
  visibility: hidden;
  opacity: 0;
  transform: scale(0.97);
}
.cloud-layer--section {
  visibility: hidden;
  transition: visibility 0s 0.42s;
}
.is-in .cloud-layer--section {
  visibility: visible;
  transition-delay: 0s;
}
.cloud-grow {
  position: absolute;
  inset: 0;
  border-radius: 1rem;
  background: #fff;
  transform-origin: 0 0;
  opacity: 0;
  transition:
    transform 0.42s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.16s 0.24s;
}
html.dark .cloud-grow {
  background: #171d2b;
}
.is-in .cloud-grow {
  opacity: 1;
  transform: none !important;
  transition-delay: 0s;
}
.cloud-body {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  opacity: 0;
  transition: opacity 0.12s;
}
.is-in .cloud-body {
  opacity: 1;
  transition: opacity 0.2s 0.1s;
}

/* At rest for anyone who asked for less movement, or a laptop that did. */
html.cow-reduce-effects .cloud-enter,
html.cow-reduce-effects .cloud-leave,
html.cow-reduce-effects .cloud-panel,
html.cow-reduce-effects .cloud-panel *,
html.cow-reduce-effects .cloud-panel *::after {
  transition: none !important;
  animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .cloud-enter,
  .cloud-leave,
  .cloud-panel,
  .cloud-panel *,
  .cloud-panel *::after {
    transition: none !important;
    animation: none !important;
  }
}
</style>
