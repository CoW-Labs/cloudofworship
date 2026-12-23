<template>
  <div ref="panel" class="add-song-main mb-4">
    <CowTeamsPreviewNotice
      v-if="!hasAccessToFeature(appWideActions.newOverlay)"
      :feature="appWideActions.newOverlay"
      class="mt-3 mb-5"
    />

    <!-- Saving or loading failed: say plainly that the list lives on this
         computer only, so nobody is surprised when another device lacks it. -->
    <div
      v-if="overlayStore.saveFailed || overlayStore.error"
      class="mb-4 flex items-start gap-2.5 rounded-2xl bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 ring-1 ring-inset ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
      role="status"
    >
      <UIcon name="i-ph-cloud-slash" class="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        Your overlays aren't reaching your account right now, so they're kept on
        this computer only.
      </span>
    </div>

    <!-- LIBRARY: the church's overlays, most recently used first. A click puts
         one up or takes it down; the live dot says which are on screen. -->
    <div
      v-if="listed.length"
      class="rounded-xl bg-[#f1f3f6] dark:bg-[#222938] p-1.5 mb-5"
    >
      <div class="flex items-center justify-between px-2 py-1.5 mb-2">
        <h2 class="text-sm font-medium text-gray-700 dark:text-[#a7afbd]">
          Your overlays
        </h2>
        <span class="text-xs tabular-nums text-gray-500 dark:text-[#7d8695]">
          {{ liveOverlays.length }} of {{ MAX_LIVE_OVERLAYS }} on screen
        </span>
      </div>

      <div
        v-bind="containerProps"
        class="max-h-[260px] overflow-y-auto rounded-lg bg-white dark:bg-[#171d2b]"
      >
        <div v-bind="wrapperProps">
          <div
            v-for="{ data: overlay } in rows"
            :key="overlay.id"
            class="overlay-row h-[56px] group flex items-center gap-3 px-2.5 py-2 border-b border-gray-100 dark:border-[#202838] last:border-0"
            :class="{
              'is-live': isLive(overlay.id),
              'is-editing': editing?.id === overlay.id,
            }"
          >
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-3 text-left"
              :aria-label="
                isLive(overlay.id)
                  ? `Hide ${overlayTitle(overlay)}`
                  : `Show ${overlayTitle(overlay)}`
              "
              @click="toggleLive(overlay)"
            >
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md"
                :class="
                  overlay.type === 'logo' && overlay.content.imageUrl
                    ? 'logo-tile'
                    : 'bg-[#e6e9ee] text-gray-700 dark:bg-[#2a3244] dark:text-[#c3cad6]'
                "
              >
                <OverlayThumbnail
                  v-if="overlay.type === 'logo' && overlay.content.imageUrl"
                  :src="overlay.content.imageUrl"
                  :video="overlayLogoIsVideo(overlay.content)"
                />
                <UIcon v-else :name="typeIcon(overlay.type)" class="h-4 w-4" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">
                  {{ overlayTitle(overlay) }}
                </span>
                <span
                  class="mt-0.5 flex items-center gap-1 text-xs text-gray-600 dark:text-[#9aa3b2]"
                >
                  <template v-if="isLive(overlay.id)">
                    <span class="font-semibold tracking-wide text-[#f04438]"
                      >LIVE</span
                    >
                    <span aria-hidden="true">·</span>
                  </template>
                  <span class="truncate">{{ rowDetail(overlay) }}</span>
                </span>
              </span>
            </button>

            <div class="overlay-row__menu flex shrink-0 items-center">
              <UTooltip text="Edit" :popper="{ placement: 'top' }">
                <UButton
                  variant="ghost"
                  color="gray"
                  size="xs"
                  square
                  icon="i-ph-pencil-simple"
                  aria-label="Edit overlay"
                  @click="startEdit(overlay)"
                />
              </UTooltip>
              <UTooltip text="Delete" :popper="{ placement: 'top' }">
                <UButton
                  variant="ghost"
                  color="gray"
                  size="xs"
                  square
                  icon="i-bx-trash"
                  aria-label="Delete overlay"
                  @click="remove(overlay)"
                />
              </UTooltip>
            </div>
          </div>
        </div>
      </div>

      <div v-if="liveOverlays.length" class="px-1 pt-3 pb-2">
        <CowButton variant="secondary" size="sm" block @click="clearAll()">
          Clear all from live
        </CowButton>
      </div>
    </div>

    <!-- EDITOR -->
    <div ref="editorHeading" class="flex items-center justify-between">
      <h2 class="text-sm font-medium text-gray-700 dark:text-[#a7afbd]">
        {{ isNew ? "New overlay" : "Edit overlay" }}
      </h2>
      <UButton
        v-if="!isNew"
        variant="ghost"
        color="gray"
        size="xs"
        @click="startNew(draft.type)"
      >
        New instead
      </UButton>
    </div>

    <div
      class="mt-3 grid grid-cols-5 gap-1.5"
      role="radiogroup"
      aria-label="Overlay type"
    >
      <button
        v-for="option in OVERLAY_TYPES"
        :key="option.type"
        type="button"
        role="radio"
        :aria-checked="draft.type === option.type"
        :disabled="!isNew"
        class="type-chip flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2.5 text-[11px] font-medium"
        :class="{ 'is-selected': draft.type === option.type }"
        :title="option.hint"
        @click="startNew(option.type)"
      >
        <UIcon :name="option.icon" class="h-5 w-5" />
        {{ option.label }}
      </button>
    </div>

    <form class="flex flex-col gap-5 mt-5" @submit.prevent>
      <!-- What it says -->
      <template v-if="draft.type === 'clock'">
        <CowInput
          v-model="draft.content.label"
          label="Label (optional)"
          maxlength="40"
        />
      </template>
      <template v-else-if="draft.type === 'countdown'">
        <CowInput
          v-model="draft.content.label"
          label="Label (optional)"
          maxlength="40"
        />
        <div class="flex items-center gap-3">
          <CowInput
            v-model="countdownMinutes"
            label="Minutes"
            type="number"
            min="1"
            max="1440"
            class="flex-1"
          />
        </div>
      </template>
      <template v-else-if="draft.type === 'logo'">
        <!-- The logo, beside the same dropzone Add Media uses. The two stretch
             to one height so the row reads as a single block. -->
        <div class="flex items-stretch gap-3">
          <div
            class="flex w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#f1f3f6] p-2 dark:bg-[#222938] dark:ring-1 dark:ring-inset dark:ring-white/10"
            :class="{ 'logo-checker': draft.content.removeBg && !uploading }"
          >
            <UIcon
              v-if="uploading"
              name="i-bx-loader-alt"
              class="h-6 w-6 animate-spin text-gray-400 dark:text-[#9BA3B2]"
            />
            <!-- With a background removed, the preview shows the result on a
                 checkerboard, so what went see-through is plain to see. -->
            <KeyedMedia
              v-else-if="draft.content.imageUrl && draft.content.removeBg"
              :key="draft.content.imageUrl"
              :src="draft.content.imageUrl"
              :is-video="overlayLogoIsVideo(draft.content)"
              :mode="draft.content.removeBg"
              class="logo-preview-media"
            />
            <video
              v-else-if="
                draft.content.imageUrl && overlayLogoIsVideo(draft.content)
              "
              :src="draft.content.imageUrl"
              class="max-h-full max-w-full object-contain"
              autoplay
              loop
              muted
              playsinline
            />
            <img
              v-else-if="draft.content.imageUrl"
              :src="draft.content.imageUrl"
              alt=""
              class="max-h-full max-w-full object-contain"
            />
            <UIcon
              v-else
              name="i-ph-image-square"
              class="h-7 w-7 text-gray-400 dark:text-[#9BA3B2]"
            />
          </div>
          <FileDropzone
            class="min-w-0 flex-1"
            upload-layout="row"
            hide-icon
            :title="
              uploading
                ? 'Uploading…'
                : draft.content.imageUrl
                ? 'Replace logo'
                : 'Upload logo'
            "
            caption="Image, GIF or video"
            :multiple="false"
            :accept="OVERLAY_LOGO_ACCEPT"
            :max-file-size="OVERLAY_LOGO_MAX_MB.image"
            :max-video-file-size="OVERLAY_LOGO_MAX_MB.video"
            @change="uploadLogo"
          />
        </div>

        <!-- Makes one colour of the logo see-through, live on the outputs.
             Auto reads the colour around the logo's edges. -->
        <UFormGroup
          v-if="draft.content.imageUrl"
          size="lg"
          label="Remove background"
        >
          <div
            class="grid grid-cols-5 gap-1.5"
            role="radiogroup"
            aria-label="Remove background"
          >
            <button
              v-for="option in OVERLAY_KEY_OPTIONS"
              :key="option.value"
              type="button"
              role="radio"
              class="type-chip flex items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-xs font-medium"
              :class="{
                'is-selected':
                  (draft.content.removeBg ?? 'off') === option.value,
              }"
              :aria-checked="(draft.content.removeBg ?? 'off') === option.value"
              @click="setRemoveBg(option.value)"
            >
              <span
                v-if="option.swatch"
                class="key-swatch"
                :style="{ background: option.swatch }"
                aria-hidden="true"
              />
              {{ option.label }}
            </button>
          </div>
          <p class="mt-2 text-xs text-gray-500 dark:text-[#7d8695]">
            Works best on a plain background. The preview shows what's removed.
          </p>
        </UFormGroup>
      </template>
      <template v-else>
        <CowTextarea
          v-model="draft.content.text"
          :label="draft.type === 'alert' ? 'Your alert' : 'Your text'"
          :rows="3"
          autoresize
          :maxlength="OVERLAY_TEXT_MAX"
        />
        <p
          v-if="draft.type === 'text'"
          class="-mt-3 text-xs text-gray-500 dark:text-[#7d8695]"
        >
          New line for smaller text under it, like a name and role.
        </p>
      </template>

      <!-- Alert look: folded away, with the current choices as its summary. -->
      <CowAccordion
        v-if="draft.type === 'alert'"
        :items="[
          {
            label: 'Edge, speed and colour',
            description: alertSummary,
            slot: 'alert-look',
          },
        ]"
      >
        <template #alert-look>
          <div class="flex flex-col gap-5">
            <!-- Alerts run along the top or bottom edge, so the place is a
             two-way toggle beside the speed, not the position grid. -->
            <div class="grid grid-cols-[auto_1fr] items-end gap-4">
              <UFormGroup size="lg" label="Edge">
                <div
                  class="flex gap-1 rounded-lg bg-[#f1f3f6] p-1 dark:bg-[#222938]"
                  role="radiogroup"
                  aria-label="Alert edge"
                >
                  <button
                    v-for="edge in ALERT_EDGES"
                    :key="edge.zone"
                    type="button"
                    role="radio"
                    class="edge-chip flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                    :class="{ 'is-selected': draft.zone === edge.zone }"
                    :aria-checked="draft.zone === edge.zone"
                    @click="draft.zone = edge.zone"
                  >
                    <UIcon :name="edge.icon" class="h-3.5 w-3.5" />
                    {{ edge.label }}
                  </button>
                </div>
              </UFormGroup>
              <UFormGroup size="lg" label="Speed">
                <div class="flex h-[38px] items-center gap-2.5">
                  <span class="text-xs text-gray-500 dark:text-[#7d8695]"
                    >Slow</span
                  >
                  <CoWSlider
                    v-model="alertSpeed"
                    :min="0.5"
                    :max="5"
                    :step="0.25"
                    class="flex-1"
                    aria-label="Alert speed"
                  />
                  <span class="text-xs text-gray-500 dark:text-[#7d8695]"
                    >Fast</span
                  >
                </div>
              </UFormGroup>
            </div>

            <UFormGroup size="lg" label="Alert colour">
              <!-- One row of the deep tones: strong enough to carry white words
               across the screen. Same surface as the other pickers here. -->
              <BgColorSelection
                background-panel
                fill
                :rows="[2]"
                color-purpose="alert"
                class="!bg-[#f1f3f6] !shadow-none !ring-0 dark:!bg-[#222938]"
                :value="draft.content.background"
                @select="draft.content.background = $event.color"
              />
            </UFormGroup>
          </div>
        </template>
      </CowAccordion>

      <!-- How it looks. A logo is shown as it is (always the plain style),
           so it has no style to pick. -->
      <UFormGroup
        v-if="draft.type !== 'alert' && draft.type !== 'logo'"
        size="lg"
        label="Style"
      >
        <!-- Each style drawn as it will look on screen: a small slide with
             this overlay on it, through the same component the outputs use. -->
        <div class="grid grid-cols-3 gap-1.5">
          <button
            v-for="option in OVERLAY_STYLES"
            :key="option.style"
            type="button"
            class="style-tile"
            :class="{ 'is-selected': draft.style === option.style }"
            :aria-pressed="draft.style === option.style"
            :aria-label="`${option.label} style`"
            :title="option.label"
            @click="draft.style = option.style"
          >
            <span
              v-if="draft.style === option.style"
              class="style-tile__check"
              aria-hidden="true"
            >
              <UIcon name="i-ph-check-bold" class="h-3 w-3" />
            </span>
            <span class="style-tile__screen" style="aspect-ratio: 16 / 9">
              <span class="style-tile__stage">
                <OverlayItem :overlay="stylePreview(option.style)" still />
              </span>
            </span>
          </button>
        </div>
      </UFormGroup>

      <!-- Where it goes (alerts pick their edge above). Folded away: the
           defaults fit most overlays, and the summary says what they are. -->
      <CowAccordion
        v-if="draft.type !== 'alert'"
        :items="[
          {
            label: 'Size and position',
            description: placementSummary,
            slot: 'placement',
          },
        ]"
      >
        <template #placement>
          <div class="flex items-start gap-4">
            <div
              class="zone-grid grid shrink-0 grid-cols-3 gap-1 rounded-lg p-1.5"
              role="radiogroup"
              aria-label="Position on screen"
            >
              <button
                v-for="zone in OVERLAY_ZONES"
                :key="zone"
                type="button"
                role="radio"
                class="zone-cell"
                :class="{ 'is-selected': draft.zone === zone }"
                :aria-checked="draft.zone === zone"
                :aria-label="zoneLabel(zone)"
                @click="draft.zone = zone"
              />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-xs text-gray-500 dark:text-[#7d8695]">
                Size {{ draft.scale }}%
              </p>
              <CoWSlider
                v-model="draft.scale"
                :min="50"
                :max="200"
                :step="5"
                class="mt-2"
                aria-label="Overlay size"
              />
            </div>
          </div>
        </template>
      </CowAccordion>

      <CowAccordion
        :items="[
          { label: 'Show on', description: outputsSummary, slot: 'outputs' },
        ]"
      >
        <template #outputs>
          <div class="flex flex-col gap-2">
            <CowToggle
              v-for="option in OVERLAY_OUTPUTS"
              :key="option.output"
              :label="
                option.hint
                  ? `${option.label} (${option.hint.toLowerCase()})`
                  : option.label
              "
              :model-value="draft.outputs.includes(option.output)"
              @update:model-value="setOutput(option.output, $event)"
            />
          </div>
        </template>
      </CowAccordion>

      <CowDropdown
        label="Hide by itself"
        :model-value="autoHideLabel"
        :options="AUTO_HIDE_OPTIONS.map((o) => o.label)"
        @update:model-value="setAutoHide"
      />

      <div class="mt-2 flex gap-2">
        <CowButton
          variant="primary"
          size="lg"
          class="flex-1"
          :disabled="!canSave"
          @click="saveAndShow"
        >
          {{ isLive(draft.id) ? "Update on screen" : "Show on screen" }}
        </CowButton>
        <CowButton
          variant="secondary"
          size="lg"
          :disabled="!canSave"
          @click="saveOnly"
        >
          Save
        </CowButton>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import type {
  LiveOverlay,
  Overlay,
  OverlayKeyColor,
  OverlayOutput,
  OverlayStyle,
  OverlayType,
  OverlayZone,
} from "~/types"
import { useVirtualList } from "@vueuse/core"
import { useOverlayStore } from "~/store/overlay"
import {
  MAX_LIVE_OVERLAYS,
  OVERLAY_OUTPUTS,
  OVERLAY_STYLES,
  OVERLAY_TEXT_MAX,
  OVERLAY_TYPES,
  OVERLAY_ZONES,
  OVERLAY_LOGO_ACCEPT,
  OVERLAY_LOGO_MAX_MB,
  newOverlay,
  overlayLogoIsVideo,
  overlayHasContent,
  overlayTextFromLine,
  overlayTitle,
  overlayTypeLabel,
} from "~/utils/overlays"

const props = defineProps<{
  /** Open on this type, e.g. "alert" from the Banners/Alert quick action. */
  initialType?: OverlayType
  /** Where the panel was opened from, for analytics. */
  source?: string
  /** A transcript line to start a text overlay with. A new object each time,
   *  so sending the same line twice still fills it in. */
  prefill?: { text: string }
}>()
defineEmits(["close"])

const { hasAccessToFeature, requireFeatureAccess } = useSubscription()
const library = useOverlayLibrary()
const overlayStore = useOverlayStore()
const { liveOverlays, isLive, toggle, hide, clearAll, show, refresh } =
  useLiveOverlays()
const toast = useToast()

const ALERT_EDGES: Array<{ zone: OverlayZone; label: string; icon: string }> = [
  { zone: "top-middle", label: "Top", icon: "i-ph-arrow-line-up" },
  { zone: "bottom-middle", label: "Bottom", icon: "i-ph-arrow-line-down" },
]

const AUTO_HIDE_OPTIONS = [
  { label: "Never", sec: 0 },
  { label: "15 seconds", sec: 15 },
  { label: "30 seconds", sec: 30 },
  { label: "1 minute", sec: 60 },
  { label: "2 minutes", sec: 120 },
  { label: "5 minutes", sec: 300 },
]

const listed = computed(() => overlayStore.overlays)
const { list: rows, containerProps, wrapperProps } = useVirtualList(listed, {
  itemHeight: 56,
  overscan: 2,
})

const draft = ref<Overlay>(newOverlay(props.initialType ?? "text", useID()))
const editing = ref<Overlay | null>(null)
const isNew = computed(() => !editing.value)
const uploading = ref(false)
// Whether the overlay being made started from a transcript line, for analytics.
const fromTranscript = ref(false)

const startNew = (type: OverlayType) => {
  editing.value = null
  fromTranscript.value = false
  draft.value = newOverlay(type, useID())
}

const startEdit = (overlay: Overlay) => {
  editing.value = overlay
  draft.value = JSON.parse(JSON.stringify(overlay))
}

onMounted(() => {
  library.load()
  usePosthogCapture("OVERLAY_PANEL_OPENED", {
    source: props.source || "quick_action",
  })
})

const countdownMinutes = computed({
  get: () => String(Math.round((draft.value.content.durationSec ?? 300) / 60)),
  set: (value: string) => {
    const minutes = Math.min(1440, Math.max(1, Number(value) || 1))
    draft.value.content.durationSec = minutes * 60
  },
})
const alertSpeed = computed({
  get: () => draft.value.content.speed ?? 1,
  set: (value: number) => (draft.value.content.speed = value),
})

const autoHideLabel = computed(
  () =>
    AUTO_HIDE_OPTIONS.find((o) => o.sec === draft.value.autoHideSec)?.label ??
    "Never"
)
const setAutoHide = (label: string) => {
  draft.value.autoHideSec =
    AUTO_HIDE_OPTIONS.find((o) => o.label === label)?.sec ?? 0
}

const alertSummary = computed(() => {
  const edge = draft.value.zone.startsWith("top") ? "Top" : "Bottom"
  const speed = alertSpeed.value
  const pace = speed < 1 ? "slow" : speed > 2 ? "fast" : "normal speed"
  return `${edge}, ${pace}`
})

const placementSummary = computed(
  () => `${zoneLabel(draft.value.zone)}, ${draft.value.scale}%`
)

const setOutput = (output: OverlayOutput, on: boolean) => {
  const outputs = new Set(draft.value.outputs)
  if (on) outputs.add(output)
  else outputs.delete(output)
  draft.value.outputs = OVERLAY_OUTPUTS.map((o) => o.output).filter((o) =>
    outputs.has(o)
  )
}

// What the style tiles draw: the overlay being made, with stand-in words
// until something is typed, so every tile shows a real overlay.
const PREVIEW_SAMPLE: Partial<Record<OverlayType, Overlay["content"]>> = {
  text: { text: "Speaker name\nSunday service" },
  clock: { label: "" },
  countdown: { label: "Starts in", durationSec: 300 },
}
const stylePreview = (style: OverlayStyle): LiveOverlay => {
  const base = draft.value
  const content = overlayHasContent(base)
    ? base.content
    : { ...base.content, ...PREVIEW_SAMPLE[base.type] }
  return {
    ...base,
    content,
    style,
    zone: "middle",
    scale: 230,
    autoHideSec: 0,
    shownAt: Date.now(),
  }
}

const canSave = computed(
  () => overlayHasContent(draft.value) && draft.value.outputs.length > 0
)

// The collapsed "Show on" header says where the overlay goes without opening it.
const outputsSummary = computed(() => {
  const on = OVERLAY_OUTPUTS.filter((o) =>
    draft.value.outputs.includes(o.output)
  )
  if (!on.length) return "Nowhere yet"
  if (on.length === OVERLAY_OUTPUTS.length) return "Everywhere"
  return on.map((o) => o.label).join(", ")
})

const typeIcon = (type: OverlayType) =>
  OVERLAY_TYPES.find((t) => t.type === type)?.icon ?? "i-ph-square"
const zoneLabel = (zone: OverlayZone) =>
  zone === "middle"
    ? "Middle"
    : zone.replace("-", " ").replace(/^\w/, (c) => c.toUpperCase())
const rowDetail = (overlay: Overlay) => {
  const where =
    overlay.outputs.length === OVERLAY_OUTPUTS.length
      ? "Everywhere"
      : overlay.outputs
          .map((o) => OVERLAY_OUTPUTS.find((x) => x.output === o)?.label)
          .join(", ")
  return `${overlayTypeLabel(overlay.type)} · ${where}`
}

// Settings an edit changed, for OVERLAY_CHANGED. Words are never sent.
const changedSettings = (before: Overlay, after: Overlay) => {
  const changed: string[] = []
  if (before.zone !== after.zone) changed.push("position")
  if (before.scale !== after.scale) changed.push("size")
  if (before.style !== after.style) changed.push("style")
  if (before.outputs.join() !== after.outputs.join()) changed.push("outputs")
  if (before.autoHideSec !== after.autoHideSec) changed.push("auto_hide")
  const { removeBg: beforeKey, ...beforeContent } = before.content
  const { removeBg: afterKey, ...afterContent } = after.content
  if (beforeKey !== afterKey) changed.push("remove_bg")
  if (JSON.stringify(beforeContent) !== JSON.stringify(afterContent))
    changed.push("content")
  return changed
}

const commitDraft = async (shown: boolean) => {
  if (!canSave.value) return null
  if (!requireFeatureAccess(appWideActions.newOverlay)) return null
  const overlay: Overlay = JSON.parse(JSON.stringify(draft.value))
  if (editing.value) {
    changedSettings(editing.value, overlay).forEach((setting) =>
      usePosthogCapture("OVERLAY_CHANGED", { type: overlay.type, setting })
    )
  } else {
    usePosthogCapture("OVERLAY_CREATED", {
      type: overlay.type,
      style: overlay.style,
      ...(fromTranscript.value ? { from: "transcript" } : {}),
      ...(overlay.type === "logo"
        ? { removeBg: overlay.content.removeBg ?? "off" }
        : {}),
    })
  }
  editing.value = overlay
  // Cue first, even when the network says it is online but is stalling.
  const wentLive = shown && show(overlay, "panel")
  if (!shown) refresh(overlay)
  const saved = await library.save(overlay, { shown: wentLive })
  if (saved === null || (shown && saved)) return
  toast.add(
    !saved
      ? {
          icon: "i-bx-error-circle",
          title: "Saved on this computer only",
          description: "Your other devices won't see it yet.",
          color: "amber",
        }
      : { icon: "i-ph-check", title: "Saved to your overlays" }
  )
}

const saveAndShow = () => commitDraft(true)
const saveOnly = () => commitDraft(false)

const toggleLive = (overlay: Overlay) => {
  const wentUp = toggle(overlay, "library")
  if (wentUp) library.save(overlay, { shown: true })
}

const remove = async (overlay: Overlay) => {
  if (isLive(overlay.id)) hide(overlay.id, "deleted")
  if (editing.value?.id === overlay.id) startNew(overlay.type)
  await library.remove(overlay.id)
  usePosthogCapture("OVERLAY_DELETED", { type: overlay.type })
  toast.add({ icon: "i-bx-trash", title: "Overlay deleted" })
}

// Logo: an ordinary upload, so it counts against the church's storage.
const setRemoveBg = (value: OverlayKeyColor | "off") => {
  if (value === "off") delete draft.value.content.removeBg
  else draft.value.content.removeBg = value
}

const uploadLogo = async (files: FileList | File[]) => {
  const file = Array.from(files || [])[0]
  if (!file || uploading.value) return
  if (!requireFeatureAccess(appWideActions.newOverlay)) return
  const isVideo = file.type.startsWith("video/")
  const maxMb = isVideo ? OVERLAY_LOGO_MAX_MB.video : OVERLAY_LOGO_MAX_MB.image
  if (file.size > maxMb * 1024 * 1024) {
    toast.add({
      icon: "i-bx-error-circle",
      title: `That ${
        isVideo ? "video" : "file"
      } is over ${maxMb} MB. Try a shorter or smaller one.`,
      color: "red",
    })
    return
  }
  uploading.value = true
  try {
    const res = await useUploadFile(file)
    const firstLogo = !draft.value.content.imageUrl
    draft.value.content.imageUrl = res?.file?.url
    // A fresh logo starts on Auto; a replaced one keeps the operator's pick.
    if (firstLogo && draft.value.content.imageUrl)
      draft.value.content.removeBg = "auto"
    if (isVideo) draft.value.content.mediaType = "video"
    else delete draft.value.content.mediaType
    usePosthogCapture("OVERLAY_LOGO_UPLOADED", {
      media: isVideo ? "video" : file.type === "image/gif" ? "gif" : "image",
    })
  } catch (error: any) {
    toast.add({
      icon: "i-bx-error-circle",
      title: error?.message || "That logo didn't upload. Try again.",
      color: "red",
    })
  } finally {
    uploading.value = false
  }
}

// Reopening the panel on another type (the alert quick action while it is
// already open) starts a new overlay of that type.
watch(
  () => props.initialType,
  (type) => {
    if (type && isNew.value && draft.value.type !== type) startNew(type)
  }
)

// A transcript line fills the text. A new text overlay already being set up
// keeps its style and place; anything else gives way to a fresh one.
const panel = ref<HTMLElement | null>(null)
const editorHeading = ref<HTMLElement | null>(null)
const applyPrefill = async (prefill?: { text: string }) => {
  if (!prefill) return
  if (!isNew.value || draft.value.type !== "text") startNew("text")
  draft.value.content.text = overlayTextFromLine(prefill.text)
  fromTranscript.value = true
  // A long library can push the editor out of sight. Only the panel scrolls:
  // scrollIntoView would also shift the columns while it slides in.
  await nextTick()
  if (panel.value && editorHeading.value)
    panel.value.scrollTop +=
      editorHeading.value.getBoundingClientRect().top -
      panel.value.getBoundingClientRect().top
}
watch(() => props.prefill, applyPrefill)
onMounted(() => applyPrefill(props.prefill))
</script>

<style scoped>
.logo-checker {
  background-color: #fff;
  background-image: linear-gradient(45deg, #e5e7eb 25%, transparent 25%),
    linear-gradient(-45deg, #e5e7eb 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e5e7eb 75%),
    linear-gradient(-45deg, transparent 75%, #e5e7eb 75%);
  background-size: 12px 12px;
  background-position: 0 0, 0 6px, 6px -6px, -6px 0;
}
html.dark .logo-checker {
  background-color: #1b2130;
  background-image: linear-gradient(45deg, #2a3244 25%, transparent 25%),
    linear-gradient(-45deg, #2a3244 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #2a3244 75%),
    linear-gradient(-45deg, transparent 75%, #2a3244 75%);
}
.logo-preview-media {
  max-width: 100%;
  max-height: 72px;
}

.edge-chip {
  color: #4b5263;
  transition: background-color 0.15s ease, color 0.15s ease;
}
html.dark .edge-chip {
  color: #a7afbd;
}
.edge-chip.is-selected,
html.dark .edge-chip.is-selected {
  background: #fff;
  color: #7e22ce;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
}
html.dark .edge-chip.is-selected {
  background: #2f3850;
  color: #d8b4fe;
}

.key-swatch {
  height: 12px;
  width: 12px;
  flex-shrink: 0;
  border-radius: 4px;
}

.type-chip {
  background: #f1f3f6;
  color: #4b5263;
  transition: background-color 0.15s ease, color 0.15s ease;
}
html.dark .type-chip {
  background: #222938;
  color: #a7afbd;
}
.type-chip:hover:not(:disabled) {
  background: #e6e7eb;
}
html.dark .type-chip:hover:not(:disabled) {
  background: #2a3244;
}
.type-chip.is-selected {
  background: rgba(168, 85, 247, 0.14);
  color: #7e22ce;
  box-shadow: inset 0 0 0 1.5px #a855f7;
}
html.dark .type-chip.is-selected {
  color: #d8b4fe;
}
.type-chip:disabled:not(.is-selected) {
  opacity: 0.45;
}

.style-tile {
  --tile-ring: rgb(0 0 0 / 0.08);
  position: relative;
  display: block;
  border-radius: 10px;
  padding: 3px;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--tile-ring);
  transition: box-shadow 0.15s ease, background-color 0.15s ease;
}
html.dark .style-tile {
  --tile-ring: rgb(255 255 255 / 0.08);
}
.style-tile:hover {
  --tile-ring: rgb(168 85 247 / 0.45);
}
/* Selected: a solid purple ring, a soft purple wash and a check, so the
   pick reads at a glance in light and dark. Set through the variable so the
   dark-mode rule above can never outrank it. */
.style-tile.is-selected,
html.dark .style-tile.is-selected {
  --tile-ring: #a855f7;
  box-shadow: inset 0 0 0 2px var(--tile-ring);
  background: rgb(168 85 247 / 0.14);
}
.style-tile:focus-visible {
  outline: 2px solid #a855f7;
  outline-offset: 2px;
}
.style-tile__check {
  position: absolute;
  top: 9px;
  right: 9px;
  z-index: 1;
  display: flex;
  height: 20px;
  width: 20px;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: #a855f7;
  color: #fff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
}
/* A stand-in slide: a soft photo-like gradient, so the dark styles and the
   light card both read against it the way they will on a real background. */
.style-tile__screen {
  position: relative;
  display: block;
  width: 100%;
  overflow: hidden;
  border-radius: 7px;
  background: radial-gradient(120% 90% at 20% 15%, #6d5a8c 0%, transparent 60%),
    radial-gradient(100% 80% at 85% 90%, #2f4a63 0%, transparent 65%), #1c2130;
}
.style-tile__stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  container-type: size;
  pointer-events: none;
}
.style-tile__stage :deep(.overlay-item) {
  max-width: 88cqw;
}

.zone-grid {
  width: 104px;
  aspect-ratio: 16 / 9;
}
/* A tiny screen: light grey in light mode, near black in dark. */
.zone-grid {
  background: #e6e8ee;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.05);
}
html.dark .zone-grid {
  background: #0d1119;
  box-shadow: none;
}
.zone-cell {
  border-radius: 3px;
  background: rgb(255 255 255 / 0.9);
  transition: background-color 0.15s ease;
}
html.dark .zone-cell {
  background: rgb(255 255 255 / 0.12);
}
.zone-cell:hover:not(:disabled),
html.dark .zone-cell:hover:not(:disabled) {
  background: rgb(168 85 247 / 0.35);
}
.zone-cell.is-selected,
html.dark .zone-cell.is-selected {
  background: #a855f7;
}
.zone-cell:disabled {
  opacity: 0.35;
}

.overlay-row.is-live {
  background-color: rgba(168, 85, 247, 0.12);
}
html.dark .overlay-row.is-live {
  background-color: rgba(168, 85, 247, 0.2);
}
/* The logo fills its tile edge to edge, with no frame round it. */
.logo-tile {
  background-color: transparent;
}
.overlay-row.is-editing {
}
.overlay-row__menu {
  opacity: 0;
  transition: opacity 0.2s ease;
}
.overlay-row:hover .overlay-row__menu,
.overlay-row:focus-within .overlay-row__menu {
  opacity: 1;
}
@media (hover: none) {
  .overlay-row__menu {
    opacity: 1;
  }
}
</style>
