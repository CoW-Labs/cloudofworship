<template>
  <div class="app-root dark:bg-gray-900">
    <NuxtLoadingIndicator
      v-if="!isNdiRenderer"
      color="repeating-linear-gradient(to right, #A855F7 0%, #8946C9 50%, #A855F7 100%)"
    />
    <NuxtLayout :app-version="appVersion">
      <NuxtPage />
      <CowToast v-if="!isNdiRenderer">
        <template #title="{ title }">
          <img
            v-if="title === 'Still not convinced?'"
            class="rounded-lg mb-4 w-[100%] h-36 object-cover"
            src="https://images.ctfassets.net/zkw0qlnf0vqv/psycom_page_fid38375_asset_38354/bae5185f9861ecf68719dae696d3b79d/A_psychological_portrait_of_a_young_confused_female_Black_character__an_anxiety_and_depression_concept__psychotherapy"
          />
          <span
            :class="
              title === 'Still not convinced?' ? 'font-semibold text-lg' : ''
            "
            v-html="title"
          />
        </template>

        <template #description="{ description }">
          <span class="leading-5 text-md" v-html="description" />
        </template>
      </CowToast>
    </NuxtLayout>
  </div>
</template>

<script setup lang="ts">
import mitt from "mitt"
import { useAppStore } from "~/store/app"

const isNdiRenderer = import.meta.client && !!window.cowNdi
const nuxtApp = useNuxtApp()
const emitter = mitt()
const appStore = useAppStore()
const { isTauri, initializeTauri } = useTauri()

if (nuxtApp.$emitter) {
  // nuxtApp.$emitter = emitters
} else {
  nuxtApp.provide("emitter", emitter)
}
appStore.setEmitter(emitter)

// Single source of truth — the release workflow rewrites useAppVersion.ts.
const { appVersion } = useAppVersion()

const warmOfflineRoutes = async () => {
  await Promise.allSettled([
    preloadRouteComponents("/"),
    preloadRouteComponents("/login"),
  ])

  await Promise.allSettled([
    fetch("/", { cache: "reload" }),
    fetch("/login", { cache: "reload" }),
  ])
}

onMounted(() => {
  if (isNdiRenderer) return
  initializeTauri()

  if ("serviceWorker" in navigator) {
    const { checkFlag } = useFeatureFlags()
    // The desktop app already serves its assets from disk and updates itself
    // through Tauri's updater. A service worker on top of that only adds a
    // second cache that can keep serving the previous build after an update.
    if (isTauri || checkFlag("force-sw-unregister")) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister()
        }
      })
    } else {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => warmOfflineRoutes())
        .catch((error) => {
          console.warn("Service worker registration failed", error)
        })
    }
  }
})
</script>

<style>
.text-2xs {
  font-size: 0.7rem;
  line-height: 0.9rem;
}

button:focus-visible {
  /* background: #faf5ff;
  border-radius: 0.375rem; */
  outline: none;
}

/* PAGE AND LAYOUT TRANSITIONS */
.layout-enter-active,
.layout-leave-active {
  transition: all 1s;
  -webkit-transition: all 1s;
  -moz-transition: all 1s;
  -ms-transition: all 1s;
  -o-transition: all 1s;
}
.layout-enter-from,
.layout-leave-to {
  filter: grayscale(1);
}
.page-enter-active,
.page-leave-active {
  transition: all 0.4s;
}
.page-enter-from,
.page-leave-to {
  opacity: 0;
  filter: blur(1rem);
}
</style>
