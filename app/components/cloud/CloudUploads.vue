<template>
  <div ref="root">
    <div v-if="filters.length" class="cloud-filters" role="group" aria-label="Show">
      <button
        v-for="option in filters"
        :key="option.id ?? 'all'"
        type="button"
        class="cloud-filter"
        :class="{ 'is-on': uploadKind === option.id }"
        :aria-pressed="uploadKind === option.id"
        @click="pick(option.id)"
      >
        {{ option.label }}
        <span class="tabular-nums opacity-70">{{ option.count.toLocaleString() }}</span>
      </button>
    </div>

    <CloudProblem v-if="!uploads && failed.uploads" @retry="loadUploads()" />
    <div v-else-if="!uploads" class="cloud-grid">
      <CowSkeleton variant="grid" :count="8" />
    </div>
    <EmptyState
      v-else-if="!uploads.length && !nextUploadsPage"
      icon="i-bx-cloud-upload"
      sub="Nothing here yet"
      desc="Pictures, videos and presentations you add to slides will show up here."
    />

    <p v-if="uploads?.length && !filters.length" class="mb-3 text-sm text-gray-600 dark:text-[#a7afbd]">
      {{ uploadsTotal.toLocaleString() }} {{ uploadsTotal === 1 ? "upload" : "uploads" }}
    </p>
    <section v-for="group in days" :key="group.day" class="mb-6">
      <h3 class="mb-2 text-[15px] font-semibold">{{ group.day }}</h3>
      <div class="cloud-grid">
        <div v-for="item in group.items" :key="item.id" class="cloud-tile" :data-id="item.id">
          <div class="relative">
            <span v-if="item.pages" class="cloud-tile__stack" aria-hidden="true" />
            <button
              type="button"
              class="cloud-tile__open"
              :aria-label="`Preview ${item.name}`"
              @click="preview(item)"
            >
              <CloudThumb v-bind="thumbOf(item)" class="rounded-xl" />
            </button>
            <span v-if="tagOf(item)" class="cloud-tile__tag">{{ tagOf(item) }}</span>

            <div v-if="asking !== item.id" class="cloud-tile__corner">
              <CowTooltip text="Delete">
                <button
                  type="button"
                  class="cloud-tile__delete"
                  :aria-label="`Delete ${item.name}`"
                  @click="ask(item)"
                >
                  <DeleteIcon class="h-4 w-4" />
                </button>
              </CowTooltip>
            </div>

            <div v-if="asking === item.id" class="cloud-tile__ask" role="group" @keydown.esc.stop="closeAsk(item)">
              <template v-if="item.inUse">
                <span>{{ inUseText(item) }}</span>
                <CowButton variant="secondary" size="xs" flat data-first @click="closeAsk(item)">OK</CowButton>
              </template>
              <template v-else>
                <span>Delete for good?</span>
                <span class="flex gap-2">
                  <CowButton
                    variant="secondary"
                    size="xs"
                    flat
                    data-first
                    :disabled="deleting === item.id"
                    @click="closeAsk(item)"
                  >
                    Keep
                  </CowButton>
                  <CowButton variant="danger" size="xs" flat :loading="deleting === item.id" @click="remove(item)">
                    Delete
                  </CowButton>
                </span>
              </template>
            </div>
          </div>
          <p class="mt-2 truncate text-sm font-medium" :title="item.name">{{ item.name }}</p>
          <p class="truncate text-[13px] text-gray-600 dark:text-[#a7afbd]">
            {{ formatCloudSize(item.size) }}
          </p>
        </div>
      </div>
    </section>

    <CloudProblem v-if="moreUploadsFailed" class="mt-4" @retry="loadMoreUploads" />
    <div v-else-if="nextUploadsPage" :key="nextUploadsPage" ref="more" class="cloud-grid mt-4">
      <CowSkeleton variant="grid" :count="4" />
    </div>

    <!-- On the panel, not in here: this scrolls. -->
    <Teleport v-if="previewing && panel" :to="panel">
      <CloudPreview
        ref="viewer"
        :thumb="(id) => tileOf(id)?.querySelector<HTMLElement>('.cloud-tile__open') ?? null"
        :item="previewing"
        :has-previous="previewIndex > 0"
        :has-next="previewIndex < (uploads?.length ?? 0) - 1"
        @step="stepPreview"
        @close="closePreview()"
        @delete="closePreview(true)"
      />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { useIntersectionObserver } from "@vueuse/core"

const props = defineProps<{
  /** Where a deleted file floats to: the little cloud in the header. */
  meter: () => HTMLElement | null
}>()

const {
  uploads,
  uploadsTotal,
  nextUploadsPage,
  moreUploadsFailed,
  uploadKind,
  uploadCounts,
  failed,
  loadUploads,
  loadMoreUploads,
  filterUploads,
  clearUploadFilter,
  deleteUpload,
} = useCloud()
const toast = useToast()

const root = ref<HTMLElement | null>(null)
const more = ref<HTMLElement | null>(null)
useIntersectionObserver(more, ([entry]) => entry?.isIntersecting && loadMoreUploads(), {
  rootMargin: "400px",
})

const tagOf = (item: CloudUpload) =>
  item.pages ? `${item.pages} pages` : item.kind === "video" ? "Video" : item.kind === "other" ? "File" : ""

const inUseText = (item: CloudUpload) => {
  if (!item.slideCount) return "Still in use, so it stays."
  return `Still on ${item.slideCount} ${item.slideCount === 1 ? "slide" : "slides"}, so it stays.`
}

const days = computed(() => uploadsByDay(uploads.value ?? []))

// Only types this church has. With one type there is nothing to choose.
const filters = computed(() => {
  const counts = uploadCounts.value
  if (!counts) return []
  const kinds = CLOUD_UPLOAD_FILTERS.map((filter) => ({ ...filter, count: counts[filter.id] })).filter(
    ({ count }) => count
  )
  if (kinds.length < 2) return []
  const total = kinds.reduce((sum, { count }) => sum + count, 0)
  return [{ id: null, label: "All", count: total }, ...kinds]
})
const pick = (kind: CloudUploadKind | null) => {
  if (kind === uploadKind.value) return
  asking.value = null
  root.value?.closest(".cloud-body")?.scrollTo({ top: 0 })
  filterUploads(kind)
  usePosthogCapture("CLOUD_UPLOADS_FILTERED", { fileType: kind ?? "all" })
}
// The last one of a type was deleted, and its filter went with it.
watch(filters, (options) => {
  if (uploadKind.value && !options.some(({ id }) => id === uploadKind.value)) filterUploads(null)
})
onBeforeUnmount(clearUploadFilter)

const thumbOf = (item: CloudUpload) =>
  item.kind === "video" ? { url: item.urls?.[0] ?? null, video: true } : { url: item.previewUrl }

const previewId = ref<string | null>(null)
const viewer = ref<{ leave: () => Promise<void> } | null>(null)
let closing = false
const panel = shallowRef<HTMLElement | null>(null)
const previewIndex = computed(() => uploads.value?.findIndex((item) => item.id === previewId.value) ?? -1)
const previewing = computed(() => uploads.value?.[previewIndex.value] ?? null)

// Its file left the list, so it must not open again if the file comes back.
watch(previewing, (item) => {
  if (!item) previewId.value = null
})

const preview = (item: CloudUpload) => {
  asking.value = null
  panel.value = root.value?.closest<HTMLElement>(".cloud-panel") ?? null
  previewId.value = item.id
  usePosthogCapture("CLOUD_FILE_PREVIEWED", { fileType: item.kind })
}
const stepPreview = (by: 1 | -1) => {
  const next = uploads.value?.[previewIndex.value + by]
  if (next) previewId.value = next.id
  if (!moreUploadsFailed.value && previewIndex.value > (uploads.value?.length ?? 0) - 6) {
    loadMoreUploads()
  }
}
/** Back to the grid at the file that was open, asking about it if it's to go. */
const closePreview = async (thenAsk = false) => {
  const item = previewing.value
  if (!item || closing) return
  closing = true
  const tile = tileOf(item.id)
  // In place before the preview shrinks into it.
  tile?.scrollIntoView({ block: "nearest" })
  await viewer.value?.leave()
  previewId.value = null
  closing = false
  await nextTick()
  if (thenAsk) ask(item)
  else tile?.querySelector<HTMLElement>(".cloud-tile__open")?.focus({ preventScroll: true })
}

const asking = ref<string | null>(null)
const deleting = ref<string | null>(null)
const tileOf = (id: string) => root.value?.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? null

const ask = async (item: CloudUpload) => {
  asking.value = item.id
  await nextTick()
  tileOf(item.id)?.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true })
}
const closeAsk = async (item: CloudUpload) => {
  asking.value = null
  await nextTick()
  tileOf(item.id)?.querySelector<HTMLElement>(".cloud-tile__delete")?.focus({ preventScroll: true })
}

/** The file floats up into the cloud, then the rest close the gap. */
const floatAway = (tile: HTMLElement) => {
  const meter = props.meter()
  const thumb = tile.querySelector<HTMLElement>(".rounded-xl")
  if (!meter || !thumb || motionReduced()) return
  const from = thumb.getBoundingClientRect()
  const to = meter.getBoundingClientRect()
  const ghost = document.createElement("canvas")
  const picture = thumb.querySelector("canvas")
  ghost.width = 160
  ghost.height = 100
  const context = ghost.getContext("2d")
  if (picture?.width) context?.drawImage(picture, 0, 0, 160, 100)
  else if (context) {
    context.fillStyle = getComputedStyle(thumb).backgroundColor
    context.fillRect(0, 0, 160, 100)
  }
  Object.assign(ghost.style, {
    position: "fixed",
    zIndex: "60",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    borderRadius: "12px",
    pointerEvents: "none",
  })
  document.body.append(ghost)
  const x = to.left + to.width / 2 - from.left - from.width / 2
  const y = to.top + to.height / 2 - from.top - from.height / 2
  const flight = ghost.animate(
    [
      { transform: "none", opacity: 1 },
      { transform: `translate(${x * 0.35}px, ${y * 0.6 - 30}px) scale(0.6) rotate(-5deg)`, opacity: 0.95, offset: 0.5 },
      { transform: `translate(${x}px, ${y}px) scale(0.08)`, opacity: 0.2 },
    ],
    { duration: 520, easing: EASE_OUT }
  )
  flight.onfinish = flight.oncancel = () => ghost.remove()
}

const remove = async (item: CloudUpload) => {
  if (deleting.value) return
  deleting.value = item.id
  const tiles = [...(root.value?.querySelectorAll<HTMLElement>(".cloud-tile") ?? [])]
  const index = uploads.value?.findIndex((row) => row.id === item.id) ?? -1
  const gone = tiles[index]
  // Read every place before anything moves, and only for tiles near the screen.
  const near = tiles
    .slice(Math.max(0, index), index + 24)
    .map((tile) => [tile, tile.getBoundingClientRect()] as const)

  const result = await deleteUpload(item)
  deleting.value = null
  if (result === "failed") {
    toast.add({ title: "Couldn't delete that. Try again.", icon: "i-bx-error", color: "red" })
    return
  }
  // It turned out to be in use: the tile now says so.
  if (result === "in-use") return

  asking.value = null
  if (gone?.isConnected) floatAway(gone)
  await nextTick()
  if (!motionReduced()) {
    const moves = near
      .filter(([tile]) => tile.isConnected)
      .map(([tile, before]) => [tile, before, tile.getBoundingClientRect()] as const)
    for (const [tile, before, after] of moves) {
      const x = before.left - after.left
      const y = before.top - after.top
      if (x || y) {
        tile.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
          duration: 380,
          easing: EASE_OUT,
        })
      }
    }
  }
  const title = result === "gone" ? "Already deleted" : `${formatCloudSize(result.freedBytes)} back`
  toast.add({ title, icon: "i-bx-check", color: "green" })
  const next = uploads.value?.[Math.min(index, (uploads.value?.length ?? 1) - 1)]
  if (next) tileOf(next.id)?.querySelector<HTMLElement>(".cloud-tile__delete")?.focus({ preventScroll: true })
}
</script>

<style scoped>
.cloud-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 1rem 0.875rem;
  padding-top: 6px;
}
/* A church can have thousands of uploads: ones off screen cost no layout. */
.cloud-tile {
  min-width: 0;
  content-visibility: auto;
  contain-intrinsic-size: auto 176px;
  /* Clear of the filters when a closing preview scrolls back to it. */
  scroll-margin: 64px 0 16px;
  /* Room for the stack's edge and the focus ring, which this would clip. */
  padding: 6px 4px 4px;
  margin: -6px -4px -4px;
}
.cloud-tile__open {
  position: relative;
  display: block;
  width: 100%;
  border-radius: 0.75rem;
}
/* Stays put while the gallery scrolls. One row, sideways on a phone. */
.cloud-filters {
  position: sticky;
  top: -4px;
  z-index: 2;
  display: flex;
  gap: 0.5rem;
  margin: 0 -1rem 0.25rem;
  padding: 6px 1rem 12px;
  overflow-x: auto;
  scrollbar-width: none;
  background: #fff;
}
.cloud-filter {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.5rem;
  min-height: 36px;
  padding: 0 1rem;
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--ds-purple-800);
  background: var(--ds-lilac-100);
  transition: background-color 0.15s;
}
.cloud-filter:hover,
.cloud-filter.is-on {
  color: #fff;
  background: var(--ds-purple-700);
}
.cloud-tile__stack {
  position: absolute;
  inset: -5px 10px auto;
  height: 30px;
  border-radius: 0.75rem;
  background: #cfd3db;
}
.cloud-tile__tag {
  position: absolute;
  left: 8px;
  bottom: 8px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 13px;
  color: #fff;
  background: rgb(12 15 25 / 85%);
  pointer-events: none;
}
.cloud-tile__ask {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.5rem;
  border-radius: 0.75rem;
  text-align: center;
  font-size: 0.875rem;
  font-weight: 500;
  color: #fff;
  background: rgb(12 15 25 / 92%);
}
/* Out of the way until the tile is pointed at or tabbed to. */
.cloud-tile__corner {
  position: absolute;
  top: 6px;
  right: 6px;
}
.cloud-tile__delete {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 0.625rem;
  color: #fff;
  background: rgb(12 15 25 / 85%);
  transition: opacity 0.15s;
}
.cloud-tile__delete:hover {
  background: #b91c1c;
}
@media (hover: hover) {
  .cloud-tile:not(:hover, :focus-within) .cloud-tile__delete {
    opacity: 0;
  }
}
@media (max-width: 767px) {
  .cloud-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

<style>
html.dark .cloud-filters {
  background: #171d2b;
}
html.dark .cloud-filter:not(.is-on, :hover) {
  color: var(--ds-purple-200);
  background: var(--ds-purple-950);
}
html.dark .cloud-tile__stack {
  background: #3a4456;
}
</style>
