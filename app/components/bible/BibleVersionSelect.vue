<template>
  <div class="select-menu-ctn shrink-0" :class="compact ? 'flex items-center gap-2' : 'w-[100px]'">
    <!-- The select only runs its search function when the query changes, so
         re-key it when the list of downloaded versions changes -->
    <CowSelectMenu
      :key="bibleVersionSelectOptions.join()"
      class="w-full max-w-full border-0 shadow-none"
      :searchable="(q: string) => searchBibleVersionIds(bibleVersionSelectOptions, q)"
      searchable-placeholder="Search name or abbreviation"
      :popper="{ strategy: 'fixed' }"
      :select-class="compact
        ? 'min-h-11 justify-center gap-1 rounded-full border-0 bg-[#7e22ce] px-3 text-sm font-semibold text-white shadow-none'
        : 'h-[34px] w-full min-w-0 overflow-hidden bg-white dark:bg-[#171d2b] border-0 shadow-none outline-none rounded-full font-semibold text-gray-900 dark:text-white text-left pl-3 justify-between'"
      :aria-label="compact ? 'Bible version' : undefined"
      size="xs"
      :options="bibleVersionSelectOptions"
      :model-value="bibleVersion"
      variant="none"
      color="gray"
      clear-search-on-close
      :ui="{
        trailing: { padding: { xs: '' } },
        icon: {
          trailing: {
            wrapper: 'bible-version-trailing flex items-center gap-1',
          },
        },
      }"
      :ui-menu="{
        container: 'bible-version-menu',
        width: 'min-w-[280px]',
        input: 'text-sm',
        empty: 'text-xs',
        option: {
          size: 'text-sm',
          padding: 'px-3 py-2.5',
        },
      }"
      @open="onOpen"
      @close="$emit('close')"
      @change="
        $event === '+ More Versions'
          ? useGlobalEmit(appWideActions.openSettings, 'Bible Slide Settings')
          : (bibleVersion = $event)
      "
    >
      <template #trailing>
        <div v-if="!compact" class="w-px h-4 bg-gray-200 dark:bg-white/10"></div>
        <IconWrapper
          name="i-bx-chevron-down"
          :size="compact ? '4' : '5'"
          :class="compact ? 'text-white' : 'text-gray-500 dark:text-[#a7afbd]'"
        />
      </template>
      <template #label>
        <span class="truncate">{{ bibleVersion }}</span>
      </template>
      <template #option="{ option: version }">
        <span
          v-if="version === '+ More Versions'"
          class="text-primary-500 dark:text-primary-400 font-medium"
        >
          Add More
        </span>
        <span v-else class="flex items-center gap-2.5 min-w-0">
          <BibleVersionFlag :version-id="version" />
          <span class="truncate">{{ versionLabel(version) }}</span>
        </span>
      </template>
    </CowSelectMenu>
    <button
      v-if="compact && alternateVersion"
      type="button"
      class="min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-gray-700 hover:bg-gray-200 dark:bg-[#222938] dark:text-[#d5dae3] dark:hover:bg-[#2b3242]"
      @click="bibleVersion = alternateVersion"
    >
      {{ alternateVersion }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import { appWideActions } from "~/utils/constants"

const appStore = useAppStore()
const { currentState } = storeToRefs(appStore)
const props = defineProps({
  compact: Boolean,
  bibleVersionInherited: {
    type: String,
    default: "",
  },
})

const bibleVersion = ref<string>(
  props.bibleVersionInherited || currentState.value.settings.defaultBibleVersion
)
const emit = defineEmits(["change", "open", "close"])

const {
  bibleVersionSelectOptions,
  bibleVersionOptions,
  populateBibleVersionOptions,
  searchBibleVersionIds,
} = useBibleVersionManager()

const alternateVersion = computed(() => {
  const downloaded = bibleVersionSelectOptions.value
  return ["KJV", "WEB", ...downloaded].find((id) =>
    id !== bibleVersion.value && id !== "+ More Versions" && downloaded.includes(id)
  )
})

// Display the full version name with its abbreviation, e.g. "King James Version (KJV)".
// Falls back to the raw id when no matching name is known.
const versionLabel = (id: string) => {
  const name =
    bibleVersionOptions.value.find((v) => v.id === id)?.name ||
    bibleVersionObjects.find((v) => v.id === id)?.name
  return name ? `${name} (${id})` : id
}

const onOpen = async () => {
  await populateBibleVersionOptions()
  emit("open")
}

onMounted(() => {
  populateBibleVersionOptions()
})

watch(
  () => props.bibleVersionInherited,
  () => {
    bibleVersion.value = props.bibleVersionInherited
  }
)

watch(bibleVersion, (newValue, oldValue) => {
  if (newValue === "+ More Versions") {
    useGlobalEmit(appWideActions.openSettings, "Bible Slide Settings")
    bibleVersion.value = oldValue
  }
  emit("change", newValue)
})
</script>

<style>
/* Deliberately global + !important: Nuxt UI's config-merge always tail-merges
   the library's own "absolute inset-y-0 end-0" default for icon.trailing.wrapper
   in AFTER any :ui override (see node_modules/@nuxt/ui/dist/runtime/utils/index.js
   defuTwMerge — it runs the override and the library default through
   tailwind-merge with the library default passed last, so its position utility
   always wins). There is no way to turn that off via the :ui prop, so the
   divider+chevron end up absolutely positioned over the label text instead of
   flowing after it. Forcing position:static here is the only reliable fix. */
.bible-version-trailing {
  position: static !important;
  padding-right: 0 !important;
}

/* Same tail-merge problem as above: uiMenu.container's library default is
   "z-20 group", and any z-* we pass through :ui-menu loses to it in twMerge.
   The dropdown lives in the editor toolbar row, whose sibling
   SlideContentToolbar pill is z-30 — so at z-20 the menu paints underneath it.
   Only the (non-conflicting) class name survives the merge, so the z-index has
   to be applied here. */
.bible-version-menu {
  z-index: 40 !important;
  /* The library's default width is "w-full", which tail-merges in after our
     min-w-[280px] the same way. Under the fixed popper (see :popper above)
     "100%" resolves against the viewport instead of the 100px wrapper, so the
     menu spanned the whole screen. Pin the width explicitly. */
  width: 280px !important;
}
</style>
