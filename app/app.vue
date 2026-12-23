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
import { isPhoneDevice } from "~/composables/useGuestMode"
import { appShellUrls } from "~/utils/appShellUrls"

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

useStatusBarTheme()

// Single source of truth — the release workflow rewrites useAppVersion.ts.
const { appVersion } = useAppVersion()

/** Resolves once the service worker is handling this page's requests. */
const serviceWorkerInControl = () =>
  new Promise<void>((resolve) => {
    if (navigator.serviceWorker.controller) return resolve()
    navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
      once: true,
    })
    // A hard refresh never gets a controller; don't wait on it forever.
    setTimeout(resolve, 10_000)
  })

const warmOfflineRoutes = async (startedUncontrolled: boolean) => {
  await serviceWorkerInControl()

  // A phone is always sent on to /mobile, so that is the console it needs.
  const home = isPhoneDevice() ? "/mobile" : "/"
  await Promise.allSettled([
    preloadRouteComponents(home),
    preloadRouteComponents("/login"),
  ])

  await Promise.allSettled([
    fetch("/", { cache: "reload" }),
    fetch("/login", { cache: "reload" }),
  ])

  // On a first visit the page's own files loaded before the service worker
  // existed, so it never saw them. Ask again (the browser cache answers) so
  // the app opens offline from the very next launch.
  if (startedUncontrolled) {
    await Promise.allSettled(
      appShellUrls(
        performance.getEntriesByType("resource").map((entry) => entry.name),
        window.location.origin
      ).map((url) => fetch(url))
    )
  }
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
      const startedUncontrolled = !navigator.serviceWorker.controller
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => warmOfflineRoutes(startedUncontrolled))
        .catch((error) => {
          console.warn("Service worker registration failed", error)
        })
    }
  }
})
</script>

<style>
/* Newer iPhones tint the status bar from the page background rather than the
   theme-color tag, so the operator shell paints both the same. Scoped to the
   shell: the livestream page must stay transparent for OBS. */
html.app-shell-locked,
html.app-shell-locked body {
  background-color: #f3f4f6;
}
html.dark.app-shell-locked,
html.dark.app-shell-locked body {
  background-color: #111722;
}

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
