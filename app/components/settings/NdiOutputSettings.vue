<template>
  <SettingsGroup
      :title="title"
      :note="offscreen
        ? 'Publish this display to NDI receivers on your local network. No display window or extra monitor is required. NDI 5 or 6 must be installed separately.'
        : 'Publish the live window to NDI receivers on your local network. NDI 5 or 6 must be installed separately.'"
    >
      <SettingsRow
        :label="`Broadcast ${label} over NDI`"
        :description="offscreen
          ? 'Stored on this device only. Each display broadcasts independently.'
          : 'Starts after the live window opens. Stored on this device only.'"
      >
        <CowToggle
          bare
          :label="`Broadcast ${label} over NDI`"
          :model-value="enabled"
          :disabled="ndiBusy"
          @update:model-value="handleNdiToggle"
        />
      </SettingsRow>

      <SettingsRow
        v-if="ndiQualityChoices.length"
        label="NDI quality"
        :description="offscreen
          ? 'The size and frame rate receivers get, rendered independently of connected displays. 4K and 60 fps need a wired gigabit network and a receiver that can keep up. Applies the next time NDI starts.'
          : 'The size and frame rate receivers get, never larger than your live window. 4K and 60 fps need a wired gigabit network and a receiver that can keep up. Applies the next time NDI starts.'"
      >
        <SettingsSelect
          width="w-full sm:w-[140px]"
          :options="ndiQualityChoices"
          :model-value="ndiQualityChoice"
          :disabled="ndiStatus.phase === 'broadcasting' || ndiStatus.phase === 'starting'"
          @change="(label: string) => setNdiQualityChoice(label)"
        />
      </SettingsRow>

      <div
        class="rounded-2xl bg-white dark:bg-[#131a27] ring-1 ring-gray-200 dark:ring-white/10 p-4"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <span
              class="w-2.5 h-2.5 rounded-full shrink-0"
              :class="ndiPhaseDotClass"
            />
            <span class="text-sm font-semibold">{{ ndiPhaseLabel }}</span>
            <span
              v-if="ndiStatus.stalled"
              class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
            >
              Stalled
            </span>
          </div>
          <Icon
            v-if="ndiBusy"
            name="i-ph-circle-notch"
            class="w-4 h-4 animate-spin text-primary-500"
          />
        </div>

        <ul
          class="mt-3 divide-y divide-gray-100 dark:divide-white/5 text-xs"
        >
          <li class="flex items-center gap-2.5 py-2.5">
            <Icon
              name="i-ph-broadcast"
              class="w-4 h-4 shrink-0 text-gray-400 dark:text-[#9aa3b2]"
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">Source</span>
            <span class="ml-auto min-w-0 truncate font-medium">
              {{ ndiStatus.sourceName }}
            </span>
          </li>

          <li class="flex items-center gap-2.5 py-2.5">
            <NdiLogo
              class="w-4 h-4 shrink-0"
              :class="
                runtimeMissing
                  ? 'text-amber-500'
                  : 'text-gray-400 dark:text-[#9aa3b2]'
              "
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">NDI runtime</span>
            <span
              class="ml-auto min-w-0 truncate font-medium"
              :class="runtimeMissing && 'text-amber-600 dark:text-amber-400'"
              :title="ndiStatus.runtimePath || undefined"
            >
              {{
                ndiStatus.runtimeVersion ||
                (runtimeMissing ? "Not installed" : "Not detected")
              }}
            </span>
          </li>

          <li
            v-if="ndiResolution"
            class="flex items-center gap-2.5 py-2.5"
          >
            <Icon
              name="i-ph-monitor"
              class="w-4 h-4 shrink-0 text-gray-400 dark:text-[#9aa3b2]"
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">Output</span>
            <span class="ml-auto font-medium">{{ ndiResolution }}</span>
          </li>

          <li
            v-if="ndiStatus.phase === 'broadcasting'"
            class="flex items-center gap-2.5 py-2.5"
          >
            <Icon
              name="i-ph-users"
              class="w-4 h-4 shrink-0 text-gray-400 dark:text-[#9aa3b2]"
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">Receivers</span>
            <span class="ml-auto font-medium">
              {{ ndiStatus.connectionCount }}
            </span>
          </li>
        </ul>

        <p v-if="ndiStatus.warning" class="mt-3 text-xs text-amber-600 dark:text-amber-400">{{ ndiStatus.warning }}</p>
        <div
          v-if="ndiStatus.error"
          class="mt-3 flex gap-2 rounded-xl bg-red-50 dark:bg-red-900/20 p-3 text-xs text-red-800 dark:text-red-200"
        >
          <Icon name="i-ph-warning-circle" class="w-4 h-4 shrink-0 mt-px" />
          <div>
            <p class="font-semibold">{{ ndiStatus.error.message }}</p>
            <p v-if="ndiStatus.error.hint" class="mt-1 leading-relaxed">
              {{ ndiStatus.error.hint }}
            </p>
          </div>
        </div>

        <div
          v-else-if="showWindowsNetworkHint"
          class="mt-3 flex gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200"
        >
          <Icon name="i-ph-info" class="w-4 h-4 shrink-0 mt-px" />
          <p>
            No receiver is connected. If your NDI receiver cannot find this
            source, allow Cloud of Worship on Windows Firewall and confirm the
            network is marked Private.
          </p>
        </div>

        <div
          v-if="showNdiActions"
          class="mt-3 flex flex-wrap items-center justify-end gap-2"
        >
          <CowButton
            v-if="runtimeMissing"
            size="2xs"
            class="!px-3.5 !py-1.5 text-xs"
            @click="useOpenExternal('https://ndi.video/tools/')"
          >
            <Icon name="i-ph-arrow-square-out" class="w-3.5 h-3.5" />
            Get NDI Tools
          </CowButton>
          <CowButton
            v-if="ndiStatus.error?.recoverable && enabled"
            variant="secondary"
            size="2xs"
            class="!px-3.5 !py-1.5 text-xs"
            :loading="ndiBusy"
            @click="retryNdi"
          >
            <Icon name="i-ph-arrow-clockwise" class="w-3.5 h-3.5" />
            {{ runtimeMissing ? "Check again" : "Retry" }}
          </CowButton>
          <CowButton
            v-if="capturePermissionNeeded"
            variant="secondary"
            size="2xs"
            class="!px-3.5 !py-1.5 text-xs"
            @click="openNdiCaptureSettings"
          >
            <Icon name="i-ph-gear" class="w-3.5 h-3.5" />
            Screen Recording settings
          </CowButton>
        </div>
      </div>
    </SettingsGroup>

</template>
<script setup lang="ts">
import { useAppStore } from "@/store/app"
import NdiLogo from "@/components/svgs/NdiLogo.vue"
import type { NdiSource } from "~/composables/useNdiBroadcast"

const props = defineProps<{ source: NdiSource }>()
const { enabled: offscreen, check: offscreenOn } = useNdiOffscreenOutputs()
const label = computed(() => offscreen.value
  ? ({ live: "live display", stage: "stage display", slides: "slides-only display" })[props.source]
  : "live output")
const title = computed(() => `NDI ${label.value}`)
const appStore = useAppStore()
const { hasAccessToFeature } = useSubscription()
const { enabled: extraEnabled } = useNdiOutputPreference(props.source)
const enabled = computed(() => props.source === "live" ? appStore.currentState.settings.ndiEnabled ?? false : extraEnabled.value)
const {
  status: ndiStatus, isInvoking: ndiBusy, initialize: initializeNdi,
  start: startNdi, stop: stopNdi, retry: retryNdiCommand, openCaptureSettings,
  qualityChoices: ndiQualityChoices, qualityChoice: ndiQualityChoice,
  setQualityChoice: setNdiQualityChoice,
} = useNdiBroadcast(props.source)
onMounted(() => { void initializeNdi() })

const ndiPhaseLabel = computed(() => {
  if (ndiStatus.value.stalled) return "Broadcasting last frame"
  return {
    idle: runtimeMissing.value ? "Can't broadcast yet" : "Not broadcasting",
    starting: "Starting",
    broadcasting: "Broadcasting",
    error: "Needs attention",
    unsupported: "Unsupported on this system",
  }[ndiStatus.value.phase]
})

const ndiPhaseDotClass = computed(() => ({
  "bg-gray-400": ndiStatus.value.phase === "idle",
  "bg-amber-500 animate-pulse": ndiStatus.value.phase === "starting",
  "bg-green-500": ndiStatus.value.phase === "broadcasting" && !ndiStatus.value.stalled,
  "bg-amber-500": ndiStatus.value.phase === "broadcasting" && ndiStatus.value.stalled,
  "bg-red-500": ndiStatus.value.phase === "error",
  "bg-gray-500": ndiStatus.value.phase === "unsupported",
}))

const ndiResolution = computed(() =>
  ndiStatus.value.width && ndiStatus.value.height
    ? `${ndiStatus.value.width} × ${ndiStatus.value.height} · ${ndiStatus.value.fps} fps`
    : ""
)
const runtimeMissing = computed(
  () => ndiStatus.value.error?.code === "runtimeNotInstalled"
)
const capturePermissionNeeded = computed(() =>
  ["required", "denied"].includes(ndiStatus.value.capturePermission)
)
const showWindowsNetworkHint = computed(
  () =>
    import.meta.client &&
    navigator.userAgent.includes("Windows") &&
    ndiStatus.value.phase === "broadcasting" &&
    ndiStatus.value.connectionCount === 0
)
const showNdiActions = computed(
  () =>
    Boolean(ndiStatus.value.error?.recoverable) ||
    runtimeMissing.value ||
    capturePermissionNeeded.value
)

const reportError = (title: string, error: any) => useToast().add({
  title, description: error?.message, icon: "i-ph-warning-circle", color: "red",
})

// Window-capture NDI (flag off) needs the live window open to start.
const liveWindowIsOpen = async () => {
  const { getAllWebviewWindows } = await import("@tauri-apps/api/webviewWindow")
  return (await getAllWebviewWindows()).some((window) => window.label === "live-output")
}

const handleNdiToggle = async (enabled: boolean) => {
  if (enabled && props.source === "stage" && !hasAccessToFeature("open-stage-display")) {
    useGlobalEmit(appWideActions.showUpgradeModal, { feature: "open-stage-display" })
    return
  }
  if (props.source === "live") appStore.setNdiEnabled(enabled)
  else extraEnabled.value = enabled
  if (enabled && !offscreenOn() && !(await liveWindowIsOpen())) {
    useToast().add({ title: "NDI will start with the live window", icon: "i-ph-check-circle" })
    return
  }
  try {
    if (enabled) await startNdi()
    else await stopNdi()
  } catch (error) { reportError("NDI could not update", error) }
}
const retryNdi = async () => {
  if (!offscreenOn() && !(await liveWindowIsOpen())) {
    useToast().add({ title: "Open the live window before retrying NDI", icon: "i-ph-info", color: "amber" })
    return
  }
  try { await retryNdiCommand() }
  catch (error) { reportError("NDI retry failed", error) }
}
const openNdiCaptureSettings = async () => {
  try { await openCaptureSettings() }
  catch (error) { reportError("Could not open Screen Recording settings", error) }
}

</script>
