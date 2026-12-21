<template>
  <div
    class="settings-ctn h-[100%] flex flex-col gap-8 overflow-y-auto mb-[2.5%] p-1.5 pb-[10%]"
  >
    <template v-if="ndiOffscreen">
    <SettingsGroup title="NDI display windows">
      <SettingsRow label="NDI only when I go live" description="Go Live starts enabled NDI feeds without opening display windows. Online streaming still uses the live window.">
        <CowToggle bare label="NDI only when I go live" v-model="ndiOnly" />
      </SettingsRow>
    </SettingsGroup>
    <CowTabs :items="ndiTabs">
      <template #default="{ item }">
        <span class="flex items-center gap-2">
          <span
            v-if="item.broadcasting"
            class="h-2 w-2 shrink-0 rounded-full bg-green-500"
            aria-label="Broadcasting"
          />
          {{ item.label }}
        </span>
      </template>
      <template #item="{ item }">
        <NdiOutputSettings :source="item.source" class="mt-4" />
      </template>
    </CowTabs>
    </template>
    <NdiOutputSettings v-else source="live" />

    <SettingsGroup
      title="Live stream"
      note="Broadcast your live output (slides/lyrics) and audio online. Going live streams the live output window automatically."
    >
      <template #badge>
        <span
          class="shrink-0 text-[9px] font-bold leading-none tracking-wide border border-primary-500 text-primary-600 dark:text-primary-400 rounded px-1.5 py-[2px]"
        >
          BETA
        </span>
      </template>

      <CowTeamsPreviewNotice
        v-if="!canStream"
        class="mb-3"
        :feature="DIRECT_STREAMING"
        :tier="isStreamingPlusOnly ? 'teams_plus' : 'teams'"
        :title="
          isStreamingPlusOnly
            ? 'Streaming straight from the app is part of Teams Plus. OBS and vMix still work on Teams.'
            : 'Streaming straight from the app is part of Teams.'
        "
      />

      <SettingsRow
        label="Stream to"
        description="Where your stream goes. Pick Other for any RTMP server."
      >
        <SettingsSelect
          width="w-full sm:w-[160px]"
          :options="destinationChoices"
          :model-value="streamDestinationDetails.label"
          :disabled="isStreaming"
          @change="setDestinationChoice"
        />
      </SettingsRow>

      <SettingsRow
        v-if="streamDestination === 'custom'"
        label="Server URL"
        description="Starts with rtmp:// or rtmps://. Your platform lists it next to the stream key."
        stacked
      >
        <CowInput
          v-model="customServer"
          class="stream-key-input w-full mt-3"
          label="Paste the server URL"
          placeholder="rtmps://live.example.com/app"
          :disabled="isStreaming"
        />
        <p
          v-if="customServer.trim() && !serverIsValid"
          class="mt-1.5 text-xs text-amber-600 dark:text-amber-400"
        >
          That doesn't look like an RTMP address. It should start with rtmp:// or rtmps://.
        </p>
      </SettingsRow>

      <SettingsRow
        label="Stream key"
        stacked
      >
        <template #description>
          {{ streamDestinationDetails.keyHelp }} It stays on this device.
          <a
            v-if="streamDestinationDetails.keyHelpUrl"
            :href="streamDestinationDetails.keyHelpUrl"
            target="_blank"
            rel="noopener"
            class="border-b border-primary-200 text-primary-900 dark:text-primary-100 hover:text-primary-700 dark:hover:text-primary-300"
            >How to find your key</a
          >
        </template>
        <CowInput
          v-model="streamKey"
          class="stream-key-input w-full mt-3"
          label="Paste your key"
          type="password"
          :placeholder="streamDestinationDetails.keyPlaceholder"
          :disabled="isStreaming || !serverIsValid"
        />
      </SettingsRow>

      <SettingsRow
        label="Stream when I go live"
        description="When on, clicking Go Live opens the live window and starts the stream automatically, in one action."
      >
        <CowToggle
          bare
          label="Stream when I go live"
          :model-value="streamOnGoLive"
          :disabled="isStreaming"
          @update:model-value="(on) => (streamOnGoLive = on)"
        />
      </SettingsRow>

      <SettingsRow
        label="Audio source"
        description="The audio sent to the broadcast. For clean sound, pick your mixer or soundboard input, not the built-in mic."
      >
        <SettingsSelect
          width="w-full sm:w-[160px]"
          :options="streamAudioChoices"
          :model-value="streamAudioChoice"
          :disabled="isStreaming"
          @change="(label: string) => setAudioChoice(label)"
        />
      </SettingsRow>

      <SettingsRow
        v-if="streamQualityChoices.length"
        label="Stream quality"
        :description="streamQualityNote"
      >
        <SettingsSelect
          width="w-full sm:w-[300px]"
          :options="streamQualityChoices"
          :model-value="streamQualityChoice"
          :disabled="isStreaming"
          @change="(label: string) => setQualityChoice(label)"
        />
      </SettingsRow>

      <SettingsRow
        label="Check before streaming"
        :description="`Before each stream, test your upload speed, your connection to ${platformName} and your audio level.`"
      >
        <CowToggle
          bare
          label="Check before streaming"
          :model-value="streamCheckFirst"
          @update:model-value="(on) => (streamCheckFirst = on)"
        />
      </SettingsRow>

      <SettingsRow
        label="Send a test pattern instead"
        :description="`Broadcasts color bars and a tone instead of your live output. Handy for checking ${platformName} works before Sunday.`"
      >
        <CowToggle
          bare
          label="Send a test pattern instead"
          :model-value="streamSource === 'test'"
          :disabled="isStreaming"
          @update:model-value="(on) => (streamSource = on ? 'test' : 'live-window')"
        />
      </SettingsRow>

      <div
        class="rounded-2xl bg-white dark:bg-[#131a27] ring-1 ring-gray-200 dark:ring-white/10 p-4"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <span
              class="w-2.5 h-2.5 rounded-full shrink-0"
              :class="streamPhaseDotClass"
            />
            <span class="text-sm font-semibold">{{ streamPhaseLabel }}</span>
            <Icon
              v-if="streamBusy"
              name="i-ph-circle-notch"
              class="w-4 h-4 animate-spin text-primary-500"
            />
          </div>
          <CowButton
            v-if="!isStreaming"
            size="2xs"
            class="!px-3.5 !py-1.5 text-xs"
            :loading="streamBusy"
            :disabled="!hasStreamKey"
            @click="startStream"
          >
            <Icon name="i-ph-broadcast" class="w-3.5 h-3.5" />
            Go live
          </CowButton>
          <CowButton
            v-else
            variant="secondary"
            size="2xs"
            class="!px-3.5 !py-1.5 text-xs"
            :loading="streamBusy"
            @click="endStream"
          >
            <Icon name="i-ph-stop-circle" class="w-3.5 h-3.5" />
            Stop
          </CowButton>
        </div>

        <ul
          v-if="!isStreaming"
          class="mt-3 divide-y divide-gray-100 dark:divide-white/5 text-xs"
        >
          <li class="flex items-center gap-2.5 py-2.5">
            <Icon
              :name="hasStreamKey ? 'i-ph-key' : 'i-ph-warning'"
              class="w-4 h-4 shrink-0"
              :class="
                hasStreamKey
                  ? 'text-gray-400 dark:text-[#9aa3b2]'
                  : 'text-amber-500'
              "
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">Stream key</span>
            <span
              class="ml-auto font-medium"
              :class="
                !hasStreamKey && 'text-amber-600 dark:text-amber-400'
              "
            >
              {{ streamKeyStatus }}
            </span>
          </li>
          <li class="flex items-center gap-2.5 py-2.5">
            <Icon
              :name="streamSource === 'test' ? 'i-ph-test-tube' : 'i-ph-monitor'"
              class="w-4 h-4 shrink-0 text-gray-400 dark:text-[#9aa3b2]"
            />
            <span class="text-gray-500 dark:text-[#9aa3b2]">Source</span>
            <span class="ml-auto font-medium">
              {{ streamSource === "test" ? "Test pattern" : "Live output" }}
            </span>
          </li>
        </ul>

        <div
          v-if="streamStatus.phase === 'reconnecting'"
          class="mt-3 flex gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-800 dark:text-amber-200"
        >
          <Icon name="i-ph-warning" class="w-4 h-4 shrink-0 mt-px" />
          <p class="font-semibold">{{ streamStatus.error || "Reconnecting…" }}</p>
        </div>
        <div
          v-else-if="streamStatus.phase === 'error' && streamStatus.error"
          class="mt-3 flex gap-2 rounded-xl bg-red-50 dark:bg-red-900/20 p-3 text-xs text-red-800 dark:text-red-200"
        >
          <Icon name="i-ph-warning-circle" class="w-4 h-4 shrink-0 mt-px" />
          <p class="font-semibold">{{ streamStatus.error }}</p>
        </div>

        <StreamStats
          v-if="isStreaming && streamSource !== 'test'"
          hide-status
          class="mt-3 !w-full"
        />
      </div>
    </SettingsGroup>
  </div>
</template>

<script setup lang="ts">
import { STREAM_DESTINATIONS } from "~/composables/useStreamOutput"
import { DIRECT_STREAMING } from "~/composables/useSubscription"

const { enabled: ndiOnly } = useNdiOnlyMode()
// Off: the original Live-only NDI from the live window.
const { enabled: ndiOffscreen } = useNdiOffscreenOutputs()
// One tab per NDI output; a green dot shows which ones are on air without
// opening each tab.
const ndiOutputs = [
  { source: "live", label: "NDI Live", status: useNdiBroadcast("live").status },
  { source: "stage", label: "NDI Stage", status: useNdiBroadcast("stage").status },
  { source: "slides", label: "NDI Slides", status: useNdiBroadcast("slides").status },
] as const
const ndiTabs = computed(() => ndiOutputs.map(({ source, label, status }) => ({
  source, label, broadcasting: status.value.phase === "broadcasting",
})))
// Everything about streaming the live output online: stream key, audio,
// quality, the pre-flight check and the current stream's status.
const {
  status: streamStatus,
  isInvoking: streamBusy,
  isStreaming,
  streamKey,
  hasStreamKey,
  destination: streamDestination,
  setDestination,
  destinationDetails: streamDestinationDetails,
  platformName,
  customServer,
  serverIsValid,
  source: streamSource,
  streamOnGoLive,
  audioChoices: streamAudioChoices,
  audioChoice: streamAudioChoice,
  setAudioChoice,
  checkBeforeStreaming: streamCheckFirst,
  qualityChoices: streamQualityChoices,
  qualityChoice: streamQualityChoice,
  setQualityChoice,
  qualityIsUpscaled: streamQualityUpscaled,
  sourceHeight: streamSourceHeight,
  initialize,
  start: startSource,
  end: endStream,
} = useStreamOutput()

// Use the same window creation and preflight sequence as the Go Live menu.
const { hasAccessToFeature, requireStreamingAccess, isStreamingPlusOnly } = useSubscription()
const canStream = computed(() => hasAccessToFeature(DIRECT_STREAMING))
const startStream = async () => {
  if (!(await requireStreamingAccess())) return
  if (streamSource.value === "test") return startSource()
  useGlobalEmit(appWideActions.goLive, { stream: true })
}

onMounted(() => {
  initialize()
})

const destinationChoices = STREAM_DESTINATIONS.map((destination) => destination.label)
const setDestinationChoice = (label: string) => {
  const choice = STREAM_DESTINATIONS.find((destination) => destination.label === label)
  if (choice) setDestination(choice.id)
}

const streamKeyStatus = computed(() => {
  if (hasStreamKey.value) return "Added"
  if (streamDestination.value === "custom" && !serverIsValid.value) {
    return customServer.value.trim() ? "Check the server URL" : "Add a server URL above"
  }
  return "Add one above to go live"
})

const streamQualityNote = computed(() =>
  streamQualityUpscaled.value
    ? `Your live window is ${streamSourceHeight.value}p, so this quality is an upscale. It won't look sharper than 1080p.`
    : "Higher qualities need a faster upload and a stronger computer. Some are greyed out on computers that can't make them."
)

const streamPhaseLabel = computed(
  () =>
    ({
      idle: "Not streaming",
      live: "Live",
      reconnecting: "Reconnecting…",
      error: "Needs attention",
    })[streamStatus.value.phase]
)

const streamPhaseDotClass = computed(() => ({
  "bg-gray-400": streamStatus.value.phase === "idle",
  "bg-green-500": streamStatus.value.phase === "live",
  "bg-amber-500 animate-pulse": streamStatus.value.phase === "reconnecting",
  "bg-red-500": streamStatus.value.phase === "error",
}))
</script>

<style>
/* Visible resting border for the stream key field only. */
.stream-key-input .cow-input__field {
  box-shadow: inset 0 0 0 1.5px rgba(15, 23, 42, 0.18);
}
.stream-key-input .cow-input__field:hover:not(.cow-input__field--focused) {
  box-shadow: inset 0 0 0 1.5px rgba(15, 23, 42, 0.3);
}
.stream-key-input .cow-input__field.cow-input__field--focused {
  box-shadow: inset 0 0 0 2px rgba(15, 23, 42, 0.85);
}
html.dark .stream-key-input .cow-input__field {
  box-shadow: inset 0 0 0 1.5px rgba(148, 163, 184, 0.3);
}
html.dark .stream-key-input .cow-input__field:hover:not(.cow-input__field--focused) {
  box-shadow: inset 0 0 0 1.5px rgba(148, 163, 184, 0.45);
}
html.dark .stream-key-input .cow-input__field.cow-input__field--focused {
  box-shadow: inset 0 0 0 2px rgba(248, 250, 252, 0.92);
}
</style>
