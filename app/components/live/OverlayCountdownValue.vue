<template>{{ value }}</template>

<script setup lang="ts">
import type { LiveOverlay } from "~/types"
import { countdownRemainingMs } from "~/utils/overlays"

const props = defineProps<{ overlay: LiveOverlay }>()

// Only countdowns subscribe to the one-second tick; a clock or a lower third
// costs no timer at all.
const now = useOverlayTick()

const value = computed(() => {
  const total = Math.ceil(countdownRemainingMs(props.overlay, now.value) / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
})
</script>
