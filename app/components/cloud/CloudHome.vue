<template>
  <div
    class="cloud-home flex h-full flex-col gap-4 overflow-y-auto px-4 pb-4 pt-1"
    @pointermove.passive="onPointerMove"
    @pointerleave="fill?.tilt(0)"
  >
    <div class="cloud-home__top grid flex-1 items-center gap-x-7 gap-y-4">
      <button
        type="button"
        class="cloud-home__vessel rounded-2xl"
        data-cloud-go="storage"
        aria-label="See your storage"
        @click="emit('go', 'storage')"
      >
        <CloudFill ref="fill" :by-type="byType" :limit="limit" :lifted="lifted" :filled="filled" />
      </button>

      <div>
        <CloudAmount :used="used" :limit="limit" :counting="filled" />
        <ul class="mt-3 flex flex-col gap-1" @pointerleave="lifted = null">
          <li v-for="kind in CLOUD_KINDS" :key="kind.id">
            <button
              type="button"
              class="cloud-kind flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] font-medium"
              :class="{ 'is-lifted': lifted === kind.id }"
              :aria-pressed="lifted === kind.id"
              @pointerenter="onPointAt($event, kind.id)"
              @click="onPick($event, kind.id)"
            >
              <span class="h-3 w-3 shrink-0 rounded-full" :style="{ background: kind.color }" />
              {{ kind.label }}
              <USkeleton v-if="!summary && !failed.storage" class="ml-auto h-4 w-14" />
              <span v-else-if="summary" class="ml-auto font-semibold tabular-nums">
                {{ formatCloudSize(summary.byType[kind.id]) }}
              </span>
            </button>
          </li>
        </ul>
        <CloudProblem v-if="failed.storage" class="mt-3" @retry="loadSummary" />
      </div>
    </div>

    <div class="cloud-home__cards grid gap-3">
      <button type="button" class="cloud-card" data-cloud-go="uploads" @click="emit('go', 'uploads')">
        <span>
          <span class="cloud-card__title">Uploads</span>
          <span v-if="uploadsWaiting" class="cloud-card__wait mt-1 w-20">
            <CowSkeleton variant="block" :count="1" :height="12" />
          </span>
          <span v-else class="cloud-card__note">{{ uploadsNote }}</span>
        </span>
        <span class="cloud-card__peek">
          <template v-if="uploadsWaiting">
            <span v-for="n in 3" :key="n" class="cloud-card__wait cloud-card__thumb overflow-hidden">
              <CowSkeleton variant="block" :count="1" :height="39" />
            </span>
          </template>
          <CloudThumb
            v-for="item in previews"
            v-else
            :key="item.id"
            :url="item.previewUrl"
            skeleton
            class="cloud-card__thumb"
          />
        </span>
      </button>

      <button type="button" class="cloud-card" data-cloud-go="sermons" @click="emit('go', 'sermons')">
        <span>
          <span class="cloud-card__title">Sermons</span>
          <span v-if="sermonsWaiting" class="cloud-card__wait mt-1 w-20">
            <CowSkeleton variant="block" :count="1" :height="12" />
          </span>
          <span v-else class="cloud-card__note">{{ sermonsNote }}</span>
        </span>
        <span class="cloud-card__peek">
          <template v-if="sermonsWaiting">
            <span v-for="n in 3" :key="n" class="cloud-card__wait cloud-card__day overflow-hidden">
              <CowSkeleton variant="block" :count="1" :height="42" />
            </span>
          </template>
          <template v-else>
            <span v-for="day in sermonDays" :key="day.key" class="cloud-card__day">
              <span class="text-base font-semibold leading-none">{{ day.date }}</span>
              <span class="text-[11px] font-medium leading-none text-gray-600 dark:text-[#c3c9d4]">{{ day.month }}</span>
            </span>
          </template>
        </span>
      </button>

      <button type="button" class="cloud-card" data-cloud-go="team" @click="emit('go', 'team')">
        <span>
          <span class="cloud-card__title">Team</span>
          <span class="cloud-card__note">Invite someone</span>
        </span>
        <span class="cloud-card__peek">
          <CowAvatar
            v-for="person in people"
            :key="person._id"
            :person="person"
            size="sm"
            class="cloud-card__face"
          />
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"

defineProps<{ filled: boolean }>()
const emit = defineEmits<{ go: [section: CloudSection] }>()

const authStore = useAuthStore()
const {
  summary,
  usedBytes: used,
  limitBytes: limit,
  allUploads,
  sermons,
  failed,
  loadSummary,
} = useCloud()

// Before the split arrives the whole total shows as one layer.
const byType = computed(() => summary.value?.byType ?? { video: used.value, image: 0, other: 0 })

const uploadsWaiting = computed(() => !allUploads.value && !failed.value.uploads)
const sermonsWaiting = computed(() => !sermons.value && !failed.value.sermons)

const uploadsNote = computed(() => {
  if (!allUploads.value) return "Couldn't load"
  const count = allUploads.value.total
  return count ? `${count.toLocaleString()} ${count === 1 ? "file" : "files"}` : "Nothing yet"
})
const sermonsNote = computed(() => {
  if (!sermons.value) return "Couldn't load"
  return sermons.value.length ? `${sermons.value.length} saved` : "None yet"
})
const previews = computed(() => allUploads.value?.items.filter((item) => item.previewUrl).slice(0, 3) ?? [])
// The latest days with a sermon, newest first. Two on one Sunday are one day.
const sermonDays = computed(() => {
  const days = new Map<string, { key: string; date: number; month: string }>()
  for (const { startedAt } of sermons.value ?? []) {
    const at = new Date(startedAt)
    const key = at.toDateString()
    if (!days.has(key)) {
      days.set(key, { key, date: at.getDate(), month: at.toLocaleDateString("en-GB", { month: "short" }) })
    }
    if (days.size === 4) break
  }
  return [...days.values()]
})
const people = computed(() => authStore.church?.users?.slice(0, 5) ?? [])

const lifted = ref<CloudKind | null>(null)
const onPointAt = (event: PointerEvent, kind: CloudKind) => {
  if (event.pointerType !== "touch") lifted.value = kind
}
// A mouse has already lifted it by pointing; a tap or a key press toggles.
const onPick = (event: MouseEvent, kind: CloudKind) => {
  const isMouse = (event as PointerEvent).pointerType === "mouse"
  lifted.value = !isMouse && lifted.value === kind ? null : kind
}

const fill = ref<{ tilt: (x: number, kick?: number) => void; stop: () => void } | null>(null)
const onPointerMove = (event: PointerEvent) => {
  if (event.pointerType === "touch") return
  fill.value?.tilt((event.clientX / window.innerWidth) * 2 - 1)
}
defineExpose({
  splash: () => fill.value?.tilt(0, 0.7),
  settle: () => fill.value?.stop(),
})
</script>

<style scoped>
.cloud-home__top {
  grid-template-columns: 1.35fr 1fr;
}
.cloud-home__vessel {
  transition: transform 0.3s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.cloud-home__vessel:hover {
  transform: scale(1.02);
}
.cloud-kind {
  transition:
    transform 0.2s cubic-bezier(0.2, 0.7, 0.2, 1),
    background-color 0.15s;
}
.cloud-kind.is-lifted {
  transform: translateX(4px);
  background-color: #f1f3f6;
}
.cloud-home__cards {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.cloud-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.5rem;
  min-width: 0;
  height: 128px;
  padding: 0.875rem 1rem;
  border-radius: 1rem;
  text-align: left;
  background: #f1f3f6;
  transition: transform 0.2s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.cloud-card:hover {
  transform: translateY(-4px);
}
.cloud-card__title {
  display: block;
  font-size: 1rem;
  font-weight: 600;
}
.cloud-card__note {
  font-size: 0.8125rem;
  color: var(--ds-ink-muted);
}
/* A skeleton takes its place's size, without its own gap above. */
.cloud-card__wait {
  display: block;
}
.cloud-card__wait > :deep(*) {
  margin-top: 0;
}
.cloud-card__peek {
  display: flex;
  align-items: center;
  height: 42px;
}
.cloud-card__thumb,
.cloud-card__face {
  box-shadow: 0 0 0 2px #f1f3f6;
}
.cloud-card__thumb,
.cloud-card__day,
.cloud-card__face {
  flex: none;
  transition: transform 0.25s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.cloud-card__thumb {
  width: 62px;
  border-radius: 0.5rem;
  margin-right: -16px;
}
/* Small calendar pages, in the card's own greys. */
.cloud-card__day {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 44px;
  height: 42px;
  margin-right: 6px;
  border-radius: 0.625rem;
  background: #fff;
}
.cloud-card__wait.cloud-card__day {
  display: block;
}
.cloud-card__face {
  margin-right: -5px;
}
.cloud-card:hover .cloud-card__peek > :nth-child(2) {
  transform: translateX(10px);
}
.cloud-card:hover .cloud-card__peek > :nth-child(3) {
  transform: translateX(20px);
}
.cloud-card:hover .cloud-card__peek > :nth-child(4) {
  transform: translateX(30px);
}
.cloud-card:hover .cloud-card__peek > :nth-child(5) {
  transform: translateX(40px);
}
@media (max-width: 767px) {
  .cloud-home__top,
  .cloud-home__cards {
    grid-template-columns: minmax(0, 1fr);
  }
  .cloud-home__top {
    flex: none;
  }
  .cloud-card {
    height: 88px;
    flex: none;
    flex-direction: row;
    align-items: center;
  }
  .cloud-card__peek {
    padding-right: 16px;
  }
}
</style>

<style>
html.dark .cloud-kind.is-lifted,
html.dark .cloud-card {
  background-color: #222938;
}
html.dark .cloud-card__thumb,
html.dark .cloud-card__face {
  box-shadow: 0 0 0 2px #222938;
}
html.dark .cloud-card__day {
  background: #333c4f;
}
</style>
