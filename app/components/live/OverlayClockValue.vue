<template>{{ clock }}</template>

<script setup lang="ts">
// The clock is shared by the whole tab and ticks once a minute; only a clock
// overlay mounts this, so other overlays start no timer.
const clock = useLiveClock()
</script>
