<template>
  <div class="select-menu-ctn w-[120px]">
    <CowSelectMenu
      class="border-0 shadow-none"
      :class="inline ? 'w-full' : 'absolute top-[6px]'"
      select-class="border-0 shadow-none outline-none text-center w-[120px] rounded-full bg-gray-100 dark:bg-[#222938] dark:text-white"
      size="md"
      :options="['1', '2', '3', '4', '5', '6']"
      :popper="{ strategy: 'fixed' }"
      v-model.number="lines"
      variant="none"
      color="gray"
      clear-search-on-close
      :ui-menu="{
        width: 'w-[120px]',
        input: 'text-xs',
        empty: 'text-xs',
        option: {
          size: 'text-xs',
        },
      }"
      :disabled="disabled"
      @open="$emit('open')"
      @close="$emit('close')"
      @change="$emit('change', Number($event))"
    >
      <template #label>
        <IconWrapper name="i-tabler-list-numbers" size="4"> </IconWrapper>
        <span v-if="lines" class="truncate"
          >{{ lines }} {{ lines > 1 ? "lines" : "line" }}</span
        >
        <span v-else class="truncate whitespace-nowrap">Lines per slide</span>
      </template>
      <template #option="{ option: lines }">
        <span v-if="lines" class="truncate" :class="useURLFriendlyString(lines)"
          >{{ lines }} {{ lines > 1 ? "lines" : "line" }}</span
        >
        <span v-else class="truncate whitespace-nowrap">Lines per slide</span>
      </template>
    </CowSelectMenu>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"

const props = defineProps<{
  inline?: boolean
  size?: string
  selectedLine?: number
  disabled?: boolean
}>()

/**
 * Declared so the parent's `@change` / `@open` / `@close` bind as *component*
 * events. Without a declaration they stay in `$attrs` and, because this
 * component's root is a real element, Vue also attaches them to that root as
 * native DOM listeners — so the searchable menu's own `<input>` bubbled a
 * native `change` straight into the parent handler alongside the real
 * selection. PostHog caught the result: a DOM `Event` arriving where a font
 * name was expected (see `utils/fontFamily.ts`).
 *
 * The options are strings, so the menu's own payload is `"3"`. Every consumer
 * chunks verses with it, so it is coerced in the template rather than left for
 * each of them to remember.
 */
defineEmits<{
  change: [linesPerSlide: number]
  open: []
  close: []
}>()

const appStore = useAppStore()
const { currentState } = storeToRefs(appStore)
const lines = ref<number>(
  props.selectedLine ||
    currentState.value.settings.slideStyles.linesPerSlide ||
    4
)

watch(
  () => props.selectedLine,
  (newVal, _oldVal) => {
    if (newVal) {
      lines.value = newVal
    }
  }
)
</script>
