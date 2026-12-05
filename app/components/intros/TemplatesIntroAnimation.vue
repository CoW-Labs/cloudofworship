<template>
  <!-- One verse keeps its words while it takes a new look: plain, then three
       starter designs. Backgrounds, colours and box positions are the
       starters' own (keys "verse", "glow-verse", "poster-verse" in
       utils/templates/starters.ts), copied here so the intro doesn't pull the
       lazily loaded starters into the Quick Actions bundle. -->
  <div
    class="relative w-full overflow-hidden bg-black"
    style="aspect-ratio: 16 / 9; container-type: inline-size"
    aria-hidden="true"
  >
    <div
      v-for="(look, i) in LOOKS"
      :key="look.key"
      class="intro-look absolute inset-0"
      :class="step === i ? 'opacity-100' : 'opacity-0'"
      :style="{ background: look.background }"
    >
      <p
        class="absolute leading-[1.15]"
        :style="{ ...look.verse, fontFamily: look.font }"
      >
        {{ VERSE }}
      </p>
      <p
        class="absolute font-bold uppercase tracking-wide"
        :style="{ ...look.ref, fontSize: '2.4cqw' }"
      >
        {{ REFERENCE }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
const VERSE = "Be still, and know that I am God."
const REFERENCE = "Psalm 46:10"

const DISPLAY = "'Bricolage Grotesque Condensed', sans-serif"
const NIGHT = "#0c0f19"
const box = (x: number, y: number, w: number) => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${w * 100}%`,
})

const LOOKS = [
  {
    // Before: a plain verse slide, white on black.
    key: "plain",
    background: "#000",
    font: undefined,
    verse: { ...box(0.1, 0.3, 0.8), color: "#fff", fontSize: "5cqw", fontWeight: 700, textAlign: "center" as const },
    ref: { ...box(0.3, 0.66, 0.4), color: "#fff", textAlign: "center" as const },
  },
  {
    key: "verse",
    background: "url(/templates/bg/verse.svg) center / cover",
    font: DISPLAY,
    verse: { ...box(0.1, 0.16, 0.8), color: NIGHT, fontSize: "8.5cqw", fontWeight: 800 },
    ref: { ...box(0.5, 0.83, 0.4), color: "#8a41c9", textAlign: "right" as const },
  },
  {
    key: "glow-verse",
    background: "url(/templates/bg/glowverse.svg) center / cover",
    font: undefined,
    verse: { ...box(0.1, 0.3, 0.8), color: "#f5e9d8", fontSize: "5.4cqw", fontWeight: 700, textAlign: "center" as const },
    ref: { ...box(0.3, 0.78, 0.4), color: "#e8b067", textAlign: "center" as const },
  },
  {
    key: "poster-verse",
    background: "url(/templates/bg/posterverse.svg) center / cover",
    font: DISPLAY,
    verse: { ...box(0.08, 0.14, 0.84), color: NIGHT, fontSize: "8.5cqw", fontWeight: 800 },
    ref: { ...box(0.08, 0.82, 0.5), color: NIGHT },
  },
]

// Beats: plain verse, then each look. Reduced motion rests on "Verse on a page".
const { step } = useIntroLoop([1800, 2200, 2200, 2200], 1)
</script>

<style scoped>
.intro-look {
  transition: opacity 0.7s cubic-bezier(0.65, 0, 0.35, 1);
}
</style>
