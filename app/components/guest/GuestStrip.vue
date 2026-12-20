<template>
  <div
    class="guest-strip shrink-0 flex items-center justify-center gap-3 px-4 py-1.5 text-[13px] bg-primary-500/10 text-primary-800 dark:text-primary-200"
  >
    <IconWrapper name="i-bx-laptop" size="4" class="shrink-0" />
    <span class="truncate">Trying it out. Your work stays on this computer.</span>
    <CowButton size="2xs" @click="signUp">Get started for free</CowButton>
  </div>
</template>

<script setup lang="ts">
const signUp = () => useGlobalEmit(appWideActions.showGuestSignup, { reason: "save" })
</script>
