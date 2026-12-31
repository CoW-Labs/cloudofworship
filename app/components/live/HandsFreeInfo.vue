<template>
  <UPopover
    v-model:open="open"
    :popper="{ placement: 'bottom-end' }"
    :ui="{
      rounded: 'rounded-xl',
      background: 'bg-white dark:bg-[#171d2b]',
      ring: 'ring-1 ring-gray-200 dark:ring-[#2b3344]',
    }"
    @update:open="onOpenChange"
  >
    <span class="whitespace-nowrap text-xs text-gray-600 dark:text-gray-300" @click.stop>
      Hands-free
    </span>
    <template #panel>
      <div class="w-72 max-w-[calc(100vw-2rem)] p-4 text-left">
        <p class="text-sm font-semibold text-gray-900 dark:text-white">Hands-free transcription</p>
        <p class="mt-1 text-xs text-gray-600 dark:text-[#a7afbd]">
          Automatically open detected Bible references and respond to voice commands while transcribing.
        </p>
        <CowButton class="mt-3" variant="primary" size="xs" @click="open = false; onOpenChange(false)">
          Got it
        </CowButton>
      </div>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
const storageKey = "hands-free-transcription-info-seen"
const open = ref(false)

const onOpenChange = (isOpen: boolean) => {
  if (isOpen) return
  try {
    localStorage.setItem(storageKey, "true")
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

onMounted(() => {
  try {
    if (!localStorage.getItem(storageKey)) open.value = true
  } catch {
    // Storage may be unavailable in private browsing.
  }
})
</script>
