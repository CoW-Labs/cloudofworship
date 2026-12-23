<template>
  <CowModal
    v-model="guideOpen"
    :ui="{
      rounded: 'rounded-2xl',
      background: 'bg-white dark:bg-[#171d2b]',
      ring: '',
      width: 'w-[94vw] sm:max-w-[400px]',
      overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
    }"
  >
    <div class="cursor-default p-5">
      <h2 class="text-lg font-semibold leading-tight text-gray-900 dark:text-white">
        Add it to your home screen
      </h2>
      <ol class="mt-4 flex flex-col gap-4">
        <li
          v-for="step in steps"
          :key="step.text"
          class="flex items-center gap-3 text-sm text-gray-700 dark:text-[#a7afbd]"
        >
          <span
            class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-400"
          >
            <IconWrapper :name="step.icon" size="5" />
          </span>
          {{ step.text }}
        </li>
      </ol>
      <CowButton block class="mt-5" @click="guideOpen = false">Got it</CowButton>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
const { guideOpen } = useInstallApp()

const steps = [
  { icon: "i-ph-export", text: "Tap Share in your browser" },
  { icon: "i-ph-plus-square", text: "Choose Add to Home Screen" },
  { icon: "i-ph-check-circle", text: "Tap Add, then sign in once more" },
]
</script>
