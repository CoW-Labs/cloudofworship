<template>
  <span class="pillar-face" :class="{ 'pillar-face--spark': spark }">
    <span class="pillar-face__crop">
      <img :src="src" :alt="alt" draggable="false" />
    </span>
    <span v-if="spark" class="pillar-face__spark" aria-hidden="true">
      <UIcon name="i-ph-sparkle-fill" class="block h-2 w-2" />
    </span>
  </span>
</template>

<script setup lang="ts">
// Pillar drawn as an avatar: the mascot on a lilac face inside a violet ring.
// The ring is what marks it as the assistant rather than a person. Size comes
// from the parent (`size-8`, `size-10`), and the crop scales with it. `src`
// lets the navbar swap in the animated URL; everywhere else it stays still.
withDefaults(
  defineProps<{ src?: string; alt?: string; spark?: boolean }>(),
  { src: "/images/pillar-mascot.svg", alt: "", spark: false }
)
</script>

<style scoped>
/* The face is a fixed light lilac in both themes (not the theme-aware
   brand-soft), so the mascot looks the same on a dark surface as on a light
   one. The ring is a border-box gradient behind a padding-box fill, so it
   stays round and needs no extra element. */
.pillar-face {
  position: relative;
  display: inline-block;
  flex: none;
  border: 2px solid transparent;
  border-radius: 9999px;
  background:
    linear-gradient(var(--ds-lilac-100), var(--ds-lilac-100)) padding-box,
    linear-gradient(135deg, var(--ds-brand), var(--ds-violet-mist)) border-box;
}

/* The mascot is cropped to its capital and face, so the eyes are big enough to
   read. The artwork is shown at 189% of the circle, with the face (the top
   third of the column) moved to the middle. Percentages, so it holds at any
   size. */
.pillar-face__crop {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 9999px;
}

.pillar-face__crop img {
  position: absolute;
  left: 50%;
  top: 50%;
  max-width: none;
  width: 189%;
  height: 189%;
  transform: translate(-50%, -31.25%);
  pointer-events: none;
}

.pillar-face__spark {
  position: absolute;
  right: -3px;
  bottom: -3px;
  display: grid;
  place-items: center;
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 9999px;
  background: var(--ds-brand);
  color: var(--ds-ink-on-brand);
  box-shadow: 0 0 0 2px var(--ds-surface);
}
</style>
