<template>
  <CowModal
    :model-value="true"
    :ui="{
      rounded: 'rounded-2xl',
      background: 'bg-transparent dark:bg-transparent',
      ring: '',
      shadow: 'shadow-none',
      width: 'w-[94vw] sm:max-w-lg',
      overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
    }"
    @update:model-value="(open: boolean) => !open && cancel()"
  >
    <div class="rounded-2xl bg-white dark:bg-[#171d2b] border border-white/80 dark:border-[#202838] p-6">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h4 class="text-lg font-semibold text-gray-900 dark:text-white">
            Microphone check
          </h4>
          <p role="status" class="mt-1 flex items-center gap-2 text-sm text-gray-500 dark:text-[#9aa3b2]">
            <span
              class="h-2 w-2 shrink-0 rounded-full"
              :class="meterColor"
            />
            {{ error || instruction }}
          </p>
        </div>
        <div class="-mr-1.5 -mt-1 flex shrink-0 gap-0.5">
          <button
            type="button"
            class="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5"
            title="Check again"
            aria-label="Check again"
            @click="runCheck()"
          >
            <Icon name="i-lucide-refresh-cw" class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5"
            aria-label="Cancel"
            @click="cancel"
          >
            <Icon name="i-lucide-x" class="h-4 w-4" />
          </button>
        </div>
      </div>
      <div class="my-4 border-y border-gray-100 py-4 dark:border-white/5">
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-gray-900 dark:text-white">
          Microphone
          <SettingsSelect
            aria-label="Microphone"
            width="w-full sm:w-[340px]"
            :options="inputOptions"
            value-attribute="value"
            option-attribute="label"
            :model-value="device || systemDefault"
            @change="selectInput"
          >
            <template #label>
              <IconWrapper name="i-bx-microphone" size="4" />
              <span class="whitespace-normal break-words text-left">{{ selectedLabel }}</span>
            </template>
            <template #option="{ option }">
              <span class="whitespace-normal break-words">{{ option.label }}</span>
            </template>
          </SettingsSelect>
        </div>
        <div role="meter" aria-label="Microphone level" :aria-valuenow="level" aria-valuemin="0" aria-valuemax="100"
          class="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
          <div class="h-full rounded-full transition-[width] duration-100" :class="meterColor" :style="{ width: level + '%' }" />
        </div>
        <section v-if="!error" class="mt-4 rounded-xl bg-gray-50 p-4 dark:bg-white/5">
          <div class="flex items-center justify-between gap-3">
            <h5 class="text-sm font-semibold text-gray-900 dark:text-white">Input level</h5>
            <span role="status" class="flex items-center gap-1.5 text-xs font-semibold" :class="gradeColor">
              <span class="h-2 w-2 rounded-full" :class="meterColor" />
              {{ quality.grade === 'Checking' ? 'Measuring' : quality.grade }}
            </span>
          </div>
          <p class="mt-1 text-sm leading-5 text-gray-600 dark:text-gray-300">
            {{ quality.grade === "Checking" ? "We’ll compare the room sound with your speaking level." : quality.hint }}
          </p>
          <CowAccordion
            v-if="quality.grade !== 'Checking'"
            class="mt-3"
            :items="[{ label: 'Signal details', slot: 'signal' }]"
          >
            <template #signal>
              <dl class="space-y-2 text-sm tabular-nums text-gray-600 dark:text-gray-300">
                <div v-for="row in readings" :key="row.label" class="flex justify-between gap-3">
                  <dt>{{ row.label }}</dt>
                  <dd>{{ row.value }}</dd>
                </div>
              </dl>
            </template>
          </CowAccordion>
        </section>
        <p class="mt-3 text-xs text-gray-500 dark:text-[#9aa3b2]">
          This check uses no transcription minutes. Audio isn’t recorded or uploaded.
        </p>
      </div>
      <label class="flex items-center gap-2 text-xs text-gray-500 dark:text-[#9aa3b2]">
        <UCheckbox v-model="skipNextTime" />
        Don’t show this again on this device
      </label>
      <div class="mt-8 flex justify-end gap-3">
        <CowButton variant="secondary" size="md" @click="cancel">Cancel</CowButton>
        <CowButton variant="primary" size="md" :disabled="disabled" @click="start">
          {{ error || quality.grade === 'Poor' || (!testing && quality.grade === 'Checking') ? "Start anyway" : "Start transcription" }}
        </CowButton>
      </div>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"

const props = defineProps<{ skip: boolean; disabled: boolean }>()
const emit = defineEmits<{ cancel: []; start: [skip: boolean] }>()
const appStore = useAppStore()
const skipNextTime = ref(props.skip)
const device = ref(appStore.currentState.defaultMicrophoneId || "")
const inputs = ref<MediaDeviceInfo[]>([])
const systemDefault = "__system_default__"
const inputOptions = computed(() => {
  const options = inputs.value.map((input, i) => ({
    value: input.deviceId,
    label: input.label || `Microphone ${i + 1}`,
  }))
  if (device.value && !options.some(option => option.value === device.value)) {
    options.unshift({ value: device.value, label: "Saved microphone" })
  }
  return [{ value: systemDefault, label: "System default" }, ...options]
})
const selectedLabel = computed(() =>
  inputOptions.value.find(option => option.value === (device.value || systemDefault))?.label
)
const { testing, level, error, toggle, stop, phase, quality } = useTranscriptMicCheck(
  ref(false), () => device.value
)
const instruction = computed(() => {
  if (phase.value === "waiting") return "Allow microphone access to begin."
  if (phase.value === "room") return "Stay quiet for two seconds while we measure room sound."
  if (phase.value === "speech") return "Speak at your usual volume for a few seconds."
  return quality.value.grade === "Checking" ? "Not enough sound data. Run the check again." : "Microphone check complete."
})
const meterColor = computed(() => {
  if (error.value || quality.value.grade === "Poor") return "bg-red-500"
  if (quality.value.grade === "Good") return "bg-green-500"
  return quality.value.grade === "Average" ? "bg-amber-500" : "bg-primary-500"
})
const gradeColor = computed(() => ({
  Good: "text-green-700 dark:text-green-400",
  Average: "text-amber-700 dark:text-amber-400",
  Poor: "text-red-600 dark:text-red-400",
  Checking: "",
})[quality.value.grade])
const formatLevel = (db: number) => db <= -100 ? "Silent" : Math.round(db) + " dBFS"

const readings = computed(() => [
  { label: "Room sound", value: formatLevel(quality.value.background) },
  { label: "Speaking level", value: formatLevel(quality.value.voice) },
  { label: "Level difference", value: Math.round(quality.value.contrast) + " dB" },
  { label: "Near clipping", value: quality.value.clipped ? "Detected" : "None detected" },
])
async function runCheck() {
  stop()
  await toggle()
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    inputs.value = devices.filter(input => input.kind === "audioinput" && input.deviceId)
  } catch {
    // The default input can still work when device enumeration is restricted.
  }
}
onMounted(() => runCheck())

function selectInput(value: string) {
  device.value = value === systemDefault ? "" : value
  void runCheck()
}

function cancel() {
  stop()
  emit("cancel")
}

function start() {
  if (props.disabled) return
  stop()
  appStore.setDefaultMicrophone(device.value)
  emit("start", skipNextTime.value)
}
</script>
