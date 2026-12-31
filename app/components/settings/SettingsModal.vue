<template>
  <CowModal
    fullscreen
    v-model="settingsModalOpen"
    @close="$emit('close-modal')"
    :ui="{
      rounded: 'rounded-2xl',
      background: 'bg-transparent dark:bg-transparent',
      ring: '',
      shadow: 'shadow-none',
      base: 'relative text-left rtl:text-right flex flex-col overflow-hidden',
      inner: 'fixed inset-0 overflow-hidden',
      fullscreen:
        'w-[94vw] sm:w-[92vw] lg:w-[80vw] max-w-[900px] h-[85vh] max-h-[680px] rounded-2xl',
      overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
    }"
  >
    <AppSection heading="App Settings" heading-styles="text-lg font-semibold">
      <template #heading-suffix>
        <span
          class="ml-2 shrink-0 text-xs font-normal text-gray-500 dark:text-[#7b8496]"
        >
          {{ appVersion }}
        </span>
      </template>
      <template #actions>
        <button
          class="grid h-8 w-8 place-items-center rounded-lg leading-none transition-colors hover:bg-gray-100 dark:hover:bg-[#222938]"
          aria-label="Close settings"
          @click="$emit('close-modal')"
        >
          <CloseIcon
            class="block h-4 w-4 text-gray-600 dark:text-[#a7afbd]"
          />
        </button>
      </template>

      <div class="flex flex-col lg:flex-row gap-3 w-full h-full">
        <div
          class="lhs w-full lg:w-[230px] shrink-0 flex flex-col gap-1.5 h-auto lg:h-full min-h-0 rounded-2xl bg-[#f1f3f6] dark:bg-[#1b212e] p-1.5"
        >
          <UInput
            ref="searchInputRef"
            v-model="searchQuery"
            placeholder="Search settings"
            size="sm"
            class="cow-search-input shrink-0"
            input-class="!rounded-xl"
            aria-label="Search settings"
            autocomplete="off"
            @keydown="onSearchKeydown"
            @blur="onSearchBlur"
          >
            <template #leading>
              <SearchIcon class="w-4 h-4 text-gray-400 dark:text-[#9aa3b2]" />
            </template>
            <template v-if="searchQuery" #trailing>
              <button
                type="button"
                class="pointer-events-auto grid place-items-center"
                aria-label="Clear search"
                @mousedown.prevent
                @click="searchQuery = ''"
              >
                <CloseIcon class="w-3.5 h-3.5 text-gray-400 dark:text-[#9aa3b2]" />
              </button>
            </template>
          </UInput>

          <!-- SEARCH RESULTS -->
          <div
            v-if="searchQuery.trim()"
            class="flex flex-col gap-0.5 min-h-0 max-h-[40vh] lg:max-h-none lg:flex-1 overflow-y-auto"
            role="listbox"
            aria-label="Settings search results"
          >
            <button
              v-for="(result, index) in searchResults"
              :key="`${result.tab}:${result.label}`"
              type="button"
              role="option"
              :aria-selected="index === highlightedResult"
              class="w-full rounded-xl px-3 py-2 text-left transition-colors"
              :class="
                index === highlightedResult
                  ? 'bg-white dark:bg-[#222938]'
                  : 'hover:bg-white dark:hover:bg-[#222938]'
              "
              @mousedown.prevent
              @mouseenter="highlightedResult = index"
              @click="selectResult(result, index)"
            >
              <span
                class="block truncate text-sm font-medium text-gray-800 dark:text-white"
              >
                {{ result.label }}
              </span>
              <span
                class="block truncate text-xs text-gray-500 dark:text-[#7b8496]"
              >
                {{ tabLabel(result.tab) }}
              </span>
            </button>
            <p
              v-if="!searchResults.length"
              class="px-3 py-3 text-xs text-gray-500 dark:text-[#9aa3b2]"
            >
              Nothing called “{{ searchQuery.trim() }}” in here. Try another word.
            </p>
          </div>

          <div
            v-else
            class="flex flex-row lg:flex-col gap-1 min-h-0 lg:flex-1 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto"
          >
            <button
              v-for="tab in tabs"
              :key="tab.name"
              class="settings-tab w-auto lg:w-full shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors"
              :class="
                activeTab === tab.name
                  ? 'bg-primary-500 text-white shadow-sm'
                  : 'text-gray-600 hover:bg-white dark:text-[#a7afbd] dark:hover:bg-[#222938]'
              "
              @click="activeTab = tab.name"
            >
              {{ tab?.label || tab?.name }}
            </button>
          </div>
        </div>
        <div
          class="rhs relative flex-1 min-w-0 min-h-0 rounded-2xl px-1 sm:px-3 lg:px-5 pt-1 h-full overflow-clip"
        >
          <div
            id="settings-modal-device-action"
            class="pointer-events-none absolute bottom-6 right-6 z-50"
          ></div>
          <div class="flex h-full min-h-0 flex-col">
            <!-- SUB-SETTINGS HEADER -->
            <h3
              class="shrink-0 font-semibold text-lg mb-4 text-gray-900 dark:text-white"
            >
              {{ activeTabLabel }}
            </h3>
            <div ref="contentRef" class="min-h-0 flex-1 overflow-clip">
              <Transition name="fade-sm">
                <!-- ACCOUNT & PROFILE SETTINGS -->
                <ProfileSettings
                  v-if="activeTab === 'Account/Profile Settings'"
                />
                <!-- SUBSCRIPTION SETTINGS -->
                <SubscriptionSettings
                  v-else-if="activeTab === 'Subscription Settings'"
                />
                <!-- DISPLAY SETTINGS -->
                <DisplaySettings v-else-if="activeTab === 'Display Settings'" />
                <!-- LIVE STREAM SETTINGS -->
                <StreamSettings
                  v-else-if="activeTab === 'Live Stream Settings'"
                />
                <!-- CAMERA & MIC SETTINGS -->
                <CameraAndMicSettings
                  v-else-if="activeTab === 'Audio/Video Settings'"
                />
                <!-- SLIDE SETTINGS -->
                <SlideSettings
                  v-else-if="activeTab === 'Slide Settings'"
                  @select-active-tab="activeTab = $event"
                />
                <!-- BACKGROUND SETTINGS -->
                <BackgroundSettings
                  v-else-if="activeTab === 'Slide Background Settings'"
                />
                <!-- BLANK SETTINGS -->
                <BlankSettings
                  v-else-if="activeTab === 'Blank Settings'"
                />
                <!-- BIBLE SLIDE SETTINGS -->
                <BibleVersionSettings
                  v-else-if="activeTab === 'Bible Slide Settings'"
                />
                <!-- STORAGE SETTINGS -->
                <StorageSettings v-else-if="activeTab === 'Storage Settings'" />

                <!-- PERFORMANCE SETTINGS -->
                <PerformanceSettings
                  v-else-if="activeTab === 'Performance Settings'"
                />

                <!-- OTHER SETTINGS -->
                <OtherSettings v-else-if="activeTab === 'Other Settings'" />
              </Transition>
            </div>
          </div>
        </div>
      </div>
    </AppSection>
  </CowModal>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import {
  settingsSearchIndex,
  type SettingsSearchEntry,
} from "~/utils/settingsSearchIndex"

const props = defineProps<{
  isOpen: boolean
  page: string
  /** Label of a setting on that page to scroll to and flash. */
  setting?: string
}>()

const appStore = useAppStore()
const { appVersion } = useAppVersion()
const { fetchUserSettings, saveSettingsLocally, debouncedSaveSettings } =
  useUserSettings()
const settingsModalOpen = ref(props.isOpen)
const { isTauri } = useTauri()
const { isGuest } = useGuestMode()
// `name` is the tab's id: openSettings callers pass it and SETTINGS_TAB_SWITCHED
// reports it, so a rename changes only `label` and keeps that history whole.
const tabs = computed<{ name: string; label?: string; active: boolean }[]>(() => [
  ...(isGuest.value
    ? []
    : [
        { name: "Account/Profile Settings", active: false },
        { name: "Subscription Settings", active: false },
      ]),
  { name: "Display Settings", active: false },
  ...(isTauri
    ? [{ name: "Live Stream Settings", label: "NDI / Live Stream Settings", active: false }]
    : []),
  { name: "Audio/Video Settings", active: false },
  { name: "Slide Settings", active: false },
  { name: "Slide Background Settings", active: false },
  { name: "Blank Settings", active: false },
  { name: "Bible Slide Settings", active: false },
  { name: "Storage Settings", active: false },
  { name: "Performance Settings", active: false },
  { name: "Other Settings", active: false },
])
const guestHiddenTabs = ["Account/Profile Settings", "Subscription Settings"]
const activeTab = ref(
  (isGuest.value && guestHiddenTabs.includes(props.page) ? "" : props.page) ||
    "Slide Settings"
)
const activeTabLabel = computed(
  () => tabs.value.find((tab) => tab.name === activeTab.value)?.label || activeTab.value
)

const tabLabel = (name: string) =>
  tabs.value.find((tab) => tab.name === name)?.label || name

// SETTINGS SEARCH
type SearchResult = SettingsSearchEntry & { isTab?: boolean }

const searchInputRef = ref()
const contentRef = ref<HTMLElement | null>(null)
const searchQuery = ref("")
const highlightedResult = ref(0)
let lastNoResultsQuery = ""

const normalise = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

// Every tab is a result too, so "storage" lands on the Storage tab itself.
const searchEntries = computed<SearchResult[]>(() => {
  const tabNames = new Set(tabs.value.map((tab) => tab.name))
  const indexedTabs = new Map(
    settingsSearchIndex.filter((entry) => entry.tab === entry.label).map((entry) => [entry.tab, entry])
  )
  const tabEntries: SearchResult[] = tabs.value.map((tab) => ({
    tab: tab.name,
    label: tab.label || tab.name,
    keywords: indexedTabs.get(tab.name)?.keywords,
    isTab: true,
  }))
  const settingEntries = settingsSearchIndex.filter(
    (entry) => tabNames.has(entry.tab) && entry.tab !== entry.label
  )
  return [...tabEntries, ...settingEntries]
})

const searchResults = computed<SearchResult[]>(() => {
  const query = normalise(searchQuery.value)
  if (!query) return []
  const words = query.split(" ")

  return searchEntries.value
    .map((entry, order) => {
      const label = normalise(entry.label)
      const haystack = `${label} ${normalise(entry.keywords || "")} ${normalise(
        tabLabel(entry.tab)
      )}`
      if (!words.every((word) => haystack.includes(word))) return null
      const score = label.startsWith(query)
        ? 0
        : label.includes(query)
          ? 1
          : words.every((word) => label.includes(word))
            ? 2
            : 3
      return { entry, score, order }
    })
    .filter((match) => match !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, 30)
    .map((match) => match.entry)
})

watch(searchQuery, () => {
  highlightedResult.value = 0
})

const onSearchKeydown = (event: KeyboardEvent) => {
  const count = searchResults.value.length
  if (event.key === "ArrowDown" && count) {
    event.preventDefault()
    highlightedResult.value = (highlightedResult.value + 1) % count
  } else if (event.key === "ArrowUp" && count) {
    event.preventDefault()
    highlightedResult.value = (highlightedResult.value - 1 + count) % count
  } else if (event.key === "Enter" && count) {
    event.preventDefault()
    const index = Math.min(highlightedResult.value, count - 1)
    selectResult(searchResults.value[index]!, index)
  } else if (event.key === "Escape" && searchQuery.value) {
    // First Escape clears the search; the next one closes the modal as usual.
    event.preventDefault()
    event.stopPropagation()
    searchQuery.value = ""
  }
}

const onSearchBlur = () => {
  const query = searchQuery.value.trim()
  if (query && !searchResults.value.length && query !== lastNoResultsQuery) {
    lastNoResultsQuery = query
    usePosthogCapture("SETTINGS_SEARCH_NO_RESULTS", {
      queryLength: query.length,
    })
  }
}

const selectResult = (result: SearchResult, position: number) => {
  usePosthogCapture("SETTINGS_SEARCH_RESULT_SELECTED", {
    tab: result.tab,
    kind: result.isTab ? "tab" : result.group ? "section" : "setting",
    position,
    resultCount: searchResults.value.length,
  })
  searchQuery.value = ""
  activeTab.value = result.tab
  if (!result.isTab) revealSetting(result.label)
}

// Scroll to the row or section heading and flash it. The tab may still be
// fading in (or loading), so look for it for a little while before giving up.
const revealSetting = (label: string) => {
  const target = normalise(label)
  const startedAt = performance.now()

  const find = () => {
    const root = contentRef.value
    if (!root) return null
    const candidates = root.querySelectorAll<HTMLElement>(
      ".settings-row__label, .settings-group h3"
    )
    for (const el of candidates) {
      if (el.closest(".fade-sm-leave-active")) continue
      if (normalise(el.textContent || "").startsWith(target)) {
        return el.closest<HTMLElement>(".settings-row, .settings-group") || el
      }
    }
    return null
  }

  const attempt = () => {
    const el = find()
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      el.classList.remove("settings-search-hit")
      void el.offsetWidth // restart the animation if it's the same element
      el.classList.add("settings-search-hit")
      setTimeout(() => el.classList.remove("settings-search-hit"), 1800)
    } else if (performance.now() - startedAt < 1500) {
      requestAnimationFrame(attempt)
    }
  }
  nextTick(() => requestAnimationFrame(attempt))
}

watch(
  () => props.isOpen,
  async () => {
    settingsModalOpen.value = props.isOpen
    if (props.isOpen) {
      searchQuery.value = ""
      lastNoResultsQuery = ""
      activeTab.value =
        (isGuest.value && guestHiddenTabs.includes(props.page) ? "" : props.page) ||
        "Slide Settings"
      if (props.setting) revealSetting(props.setting)

      // Fetch latest user settings when modal opens.
      // fetchUserSettings will skip the update if there was a recent local save,
      // preventing stale server data from overwriting in-progress user edits.
      await fetchUserSettings()
    }
  }
)

// Tab switches made inside the open modal (the opening page is on OPEN_SETTINGS_MODAL)
watch(activeTab, (page, previous) => {
  if (settingsModalOpen.value && previous && page !== previous) {
    usePosthogCapture("SETTINGS_TAB_SWITCHED", { page, from: previous })
  }
})

// Watch for changes in settings and save
watch(
  () => appStore.currentState.settings,
  (newSettings) => {
    if (settingsModalOpen.value) {
      // Save locally immediately so the change is never lost
      saveSettingsLocally(newSettings)
      // Debounce the online save to once every 3 seconds
      debouncedSaveSettings()
    }
  },
  { deep: true }
)
</script>

<style>
/* Flash on the row a settings search jumped to. Unscoped so it reaches the
   rows inside each settings tab. */
.settings-search-hit {
  animation: settings-search-hit 1.8s ease-out;
}

@keyframes settings-search-hit {
  0%,
  40% {
    box-shadow: inset 0 0 0 2px rgb(var(--color-primary-500) / 0.9);
    border-radius: 1rem;
  }
  100% {
    box-shadow: inset 0 0 0 2px rgb(var(--color-primary-500) / 0);
    border-radius: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .settings-search-hit {
    animation-duration: 0.01s;
    box-shadow: inset 0 0 0 2px rgb(var(--color-primary-500) / 0.9);
  }
}
</style>
