<template>
  <div />
</template>

<script setup lang="ts">
/**
 * Old address of the "Mobile is a Teams feature" wall, which is gone: `/mobile`
 * is open to every plan now (see middleware/mobile.global.ts). The middleware
 * redirects before this renders; the page only exists so the route still
 * matches for old links and installed home-screen shortcuts.
 */
definePageMeta({
  layout: "auth",
  authVariant: "centered",
})

navigateTo({ path: "/mobile", query: useRoute().query }, { replace: true })
</script>
