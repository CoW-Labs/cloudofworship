<template>
  <section
    class="flex cursor-default items-center gap-3 rounded-2xl border border-white/80 bg-white p-3 shadow-[0_8px_30px_rgba(15,23,42,0.12)] dark:border-[#202838] dark:bg-[#171d2b]"
    aria-labelledby="mobile-install-title"
  >
    <div class="min-w-0 flex-1 pl-1">
      <h2 id="mobile-install-title" class="text-sm font-semibold">
        Keep Sunday one tap away
      </h2>
      <p class="text-xs text-gray-500 dark:text-[#9aa3b2]">
        Add the app to your home screen.
      </p>
    </div>
    <CowButton
      size="2xs"
      class="shrink-0 whitespace-nowrap !px-4 !py-2 text-xs"
      :loading="isInstalling"
      @click="install('mobile-card')"
    >
      {{ method === "guide" ? "Show me how" : "Install" }}
    </CowButton>
    <button
      type="button"
      class="-mr-1 grid size-10 shrink-0 place-items-center rounded-full text-gray-500 dark:text-[#8b94a5]"
      aria-label="Don't show this again"
      @click="dismiss"
    >
      <CloseIcon class="size-4" />
    </button>
  </section>
</template>

<script setup lang="ts">
const emit = defineEmits<{ (e: "dismiss"): void }>()
const { method, install, isInstalling } = useInstallApp()

const dismiss = () => {
  usePosthogCapture("INSTALL_PROMPT_DISMISSED", { method: method.value })
  emit("dismiss")
}
</script>
