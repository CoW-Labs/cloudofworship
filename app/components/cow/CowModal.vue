<template>
  <UModal
    v-bind="$attrs"
    :model-value="modelValue"
    :prevent-close="preventClose || !isTop"
    @update:model-value="emit('update:modelValue', $event)"
    @close="emit('close')"
    @close-prevented="onClosePrevented"
    @after-leave="emit('after-leave')"
  >
    <CowModalProbe @notify="entry.notify = $event">
      <slot :isTop="isTop" />
    </CowModalProbe>
  </UModal>
</template>

<script setup lang="ts">
import { escapePriority } from "~/composables/useEscapeKey"

// Drop-in for UModal: same props, slot and events, but stacked modals no
// longer close each other. Only the top open modal answers Escape or a click
// outside it (see useModalStack).
//
// A `prevent-close` modal ignores outside clicks, as with UModal. Escape on it
// emits `escape` so its parent decides what that means (close, or refuse and
// say why); with no listener, Escape does nothing.
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    preventClose?: boolean
  }>(),
  { modelValue: false, preventClose: false }
)

const emit = defineEmits<{
  "update:modelValue": [value: boolean]
  close: []
  "close-prevented": []
  "after-leave": []
  escape: []
}>()

const { entry, isTop, push, remove, linkToParent } = useModalStack()

// Own provide table, so linking this modal beneath another one (see
// useModalStack) never leaks into sibling components that share the parent's.
provide(Symbol("cow-modal"), true)
const provides = (getCurrentInstance() as any).provides

// Sync, so the link is in place before the dialog below is created on open.
let releaseEscape: (() => void) | null = null
const onEscape = () => {
  if (!props.modelValue || !isTop.value) return false
  if (props.preventClose) {
    emit("close-prevented")
    emit("escape")
    return true
  }
  emit("update:modelValue", false)
  emit("close")
  return true
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) {
      releaseEscape?.()
      releaseEscape = null
      return remove()
    }
    push()
    linkToParent(provides)
    // Only an open modal holds an Escape layer. Rows that carry a closed
    // confirm dialog each (slides, songs, schedules) add nothing to the list
    // that every Escape press copies and sorts. Opened later means higher in
    // the order, so the newest modal answers first.
    releaseEscape ??= useEscapeKey(onEscape, { priority: escapePriority.modal })
  },
  { immediate: true, flush: "sync" }
)
onUnmounted(() => releaseEscape?.())

// A covered modal is also told to refuse closing, which would otherwise raise
// `close-prevented` on every click in the modal above it.
const onClosePrevented = () => {
  if (isTop.value) emit("close-prevented")
}
</script>
