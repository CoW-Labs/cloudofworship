<template>
  <!-- A camera feed for intro animations: a short silent loop of someone
       speaking at a podium (public/intros/speaker.mp4, 6s, ~60 KB). The still
       frame shows while it loads, and stays when motion is reduced. -->
  <div class="intro-camera-feed absolute inset-0 overflow-hidden bg-[#2a2433]">
    <video
      v-if="!reduceMotion"
      class="intro-camera-feed__video"
      src="/intros/speaker.mp4"
      poster="/intros/speaker.jpg"
      autoplay
      muted
      loop
      playsinline
      disablepictureinpicture
      preload="auto"
    />
    <img v-else class="intro-camera-feed__video" src="/intros/speaker.jpg" alt="" />
  </div>
</template>

<script setup lang="ts">
// Same check as useIntroLoop: read once when the intro opens.
const reduceMotion =
  import.meta.client && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
</script>

<style scoped>
.intro-camera-feed__video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  /* Keep the speaker in frame when a pair layout crops the feed narrow. */
  object-position: 24% 40%;
  pointer-events: none;
  user-select: none;
}
</style>
