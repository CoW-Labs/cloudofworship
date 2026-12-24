<template>
  <span class="cow-inline">
    <span v-if="editing" class="cow-inline__box" :data-value="`${draft || placeholder} `">
      <textarea
        ref="field"
        v-model="draft"
        rows="1"
        class="cow-inline__field"
        :aria-label="label"
        :placeholder="placeholder"
        :maxlength="maxlength"
        :readonly="saving"
        @keydown.enter="onEnter"
        @keydown.esc.stop.prevent="cancel"
        @blur="commit"
      />
    </span>
    <button
      v-else
      ref="trigger"
      type="button"
      class="cow-inline__text"
      :class="{ 'is-empty': !modelValue }"
      :aria-label="`${label}: ${modelValue || 'none yet'}. Edit`"
      @click="edit"
    >
      {{ modelValue || placeholder }}
    </button>
    <!-- Pressed, not clicked: a click would blur the field and save too early. -->
    <span v-if="editing && matches.length" class="cow-inline__matches">
      <button
        v-for="option in matches"
        :key="option"
        type="button"
        tabindex="-1"
        class="cow-inline__match"
        @mousedown.prevent
        @click="choose(option)"
      >
        {{ option }}
      </button>
    </span>
  </span>
</template>

<script setup lang="ts">
/**
 * Text that turns into its own field when tapped, in the same type and place.
 * Enter or leaving it saves, Esc puts it back. If saving fails the field stays
 * open with what was typed.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    label: string
    placeholder: string
    maxlength?: number
    /** Earlier answers to pick from while typing. */
    options?: string[]
    /** Resolves false when it couldn't be saved. */
    save: (value: string) => Promise<boolean>
  }>(),
  { maxlength: 120, options: () => [] }
)

const MAX_MATCHES = 4
const editing = ref(false)
const saving = ref(false)
const draft = ref("")
const field = ref<HTMLTextAreaElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)

const matches = computed(() => {
  // Everyone to begin with, then only names that fit what's typed.
  const typed = draft.value === props.modelValue ? "" : draft.value.trim().toLowerCase()
  return props.options
    .filter((option) => option !== draft.value && option.toLowerCase().includes(typed))
    .slice(0, MAX_MATCHES)
})

const edit = async () => {
  draft.value = props.modelValue
  editing.value = true
  await nextTick()
  field.value?.focus({ preventScroll: true })
  field.value?.select()
}

const close = async (keepFocus: boolean) => {
  editing.value = false
  await nextTick()
  if (keepFocus) trigger.value?.focus({ preventScroll: true })
}

const cancel = () => {
  if (!saving.value) close(true)
}

const commit = async () => {
  if (!editing.value || saving.value) return
  const value = draft.value.replace(/\s+/g, " ").trim()
  const hadFocus = document.activeElement === field.value
  if (value === props.modelValue) return close(hadFocus)
  saving.value = true
  const saved = await props.save(value)
  saving.value = false
  if (saved) return close(hadFocus && document.activeElement === field.value)
}

const onEnter = (event: KeyboardEvent) => {
  // Enter also accepts a word on some keyboards.
  if (event.isComposing) return
  event.preventDefault()
  commit()
}
const choose = (option: string) => {
  draft.value = option
  commit()
}
</script>

<style scoped>
.cow-inline {
  display: block;
}
.cow-inline__text,
.cow-inline__box {
  max-width: calc(100% + 1rem);
  margin: -0.25rem -0.5rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.625rem;
  text-align: left;
  overflow-wrap: anywhere;
}
.cow-inline__text {
  display: inline-block;
  cursor: text;
  transition: background-color 0.15s;
}
.cow-inline__text.is-empty {
  color: #64748b;
}
.cow-inline__text:hover,
.cow-inline__box {
  background: #f1f3f6;
}
/* The hidden copy of the text gives the field its size, so nothing jumps. */
.cow-inline__box {
  display: inline-grid;
  vertical-align: top;
}
.cow-inline__box::after {
  content: attr(data-value);
  visibility: hidden;
  white-space: pre-wrap;
}
.cow-inline__box::after,
.cow-inline__field {
  grid-area: 1 / 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.cow-inline__field {
  width: 100%;
  padding: 0;
  border: 0;
  resize: none;
  overflow: hidden;
  font: inherit;
  letter-spacing: inherit;
  color: inherit;
  background: transparent;
  outline: none !important;
  box-shadow: none !important;
}
.cow-inline__field::placeholder {
  color: #64748b;
  opacity: 1;
}
.cow-inline__matches {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin-top: 0.625rem;
}
.cow-inline__match {
  min-height: 32px;
  padding: 0 0.75rem;
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 500;
  background: #f1f3f6;
  transition: background-color 0.15s;
}
.cow-inline__match:hover {
  background: #e2e5ea;
}
</style>

<style>
html.dark .cow-inline__text.is-empty,
html.dark .cow-inline__field::placeholder {
  color: #a7afbd;
}
html.dark .cow-inline__text:hover,
html.dark .cow-inline__box,
html.dark .cow-inline__match {
  background: #222938;
}
html.dark .cow-inline__match:hover {
  background: #333c4f;
}
</style>
