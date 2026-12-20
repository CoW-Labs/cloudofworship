<template>
  <div class="flex flex-col gap-8">
    <!-- ABOUT YOU -->
    <SettingsGroup
      title="About you"
      note="Helps us send you the right tips. You can skip any of it."
    >
      <SettingsRow label="Your role">
        <SettingsSelect
          :options="withUndisclosed(roleOptions)"
          value-attribute="key"
          option-attribute="label"
          placeholder="Choose one"
          :model-value="authStore.user?.roleInChurch"
          :disabled="busyField === 'roleInChurch'"
          @change="saveRole($event)"
        />
      </SettingsRow>
    </SettingsGroup>

    <!-- ABOUT YOUR CHURCH -->
    <SettingsGroup
      v-if="church"
      title="About your church"
      :note="
        canEdit
          ? 'So we can send you the right resources. You can skip any of it.'
          : 'Only a church admin can change these.'
      "
    >
      <SettingsRow label="Country">
        <template v-if="showCountrySuggestion" #description>
          <span class="flex flex-wrap items-center gap-2">
            <span>Looks like {{ countryLabel(suggestedCountry!) }}?</span>
            <button
              type="button"
              class="font-semibold text-primary-500 hover:underline"
              @click="saveChurchField('country', suggestedCountry!)"
            >
              Yes, use it
            </button>
          </span>
        </template>
        <div class="flex items-center gap-2">
          <SettingsSelect
            v-if="canEdit"
            :options="countryChoices"
            value-attribute="key"
            option-attribute="label"
            placeholder="Choose a country"
            searchable
            :model-value="church.country"
            :disabled="busyField === 'country'"
            @change="saveChurchField('country', $event)"
          />
          <span v-else class="text-sm text-gray-600 dark:text-[#9BA3B2]">
            {{ readOnlyLabel(countryChoices, church.country) }}
          </span>
        </div>
      </SettingsRow>

      <SettingsRow label="Congregation size">
        <SettingsSelect
          v-if="canEdit"
          :options="withUndisclosed(sizeBandOptions)"
          value-attribute="key"
          option-attribute="label"
          placeholder="Choose one"
          :model-value="church.sizeBand"
          :disabled="busyField === 'sizeBand'"
          @change="saveChurchField('sizeBand', $event)"
        />
        <span v-else class="text-sm text-gray-600 dark:text-[#9BA3B2]">
          {{ readOnlyLabel(withUndisclosed(sizeBandOptions), church.sizeBand) }}
        </span>
      </SettingsRow>

      <SettingsRow label="Denomination">
        <SettingsSelect
          v-if="canEdit"
          :options="withUndisclosed(denominationOptions)"
          value-attribute="key"
          option-attribute="label"
          placeholder="Choose one"
          :model-value="church.denomination"
          :disabled="busyField === 'denomination'"
          @change="saveChurchField('denomination', $event)"
        />
        <span v-else class="text-sm text-gray-600 dark:text-[#9BA3B2]">
          {{
            readOnlyLabel(withUndisclosed(denominationOptions), church.denomination)
          }}
        </span>
      </SettingsRow>

      <SettingsRow label="Media team size">
        <SettingsSelect
          v-if="canEdit"
          :options="withUndisclosed(teamSizeOptions)"
          value-attribute="key"
          option-attribute="label"
          placeholder="Choose one"
          :model-value="church.teamSize"
          :disabled="busyField === 'teamSize'"
          @change="saveChurchField('teamSize', $event)"
        />
        <span v-else class="text-sm text-gray-600 dark:text-[#9BA3B2]">
          {{ readOnlyLabel(withUndisclosed(teamSizeOptions), church.teamSize) }}
        </span>
      </SettingsRow>

      <SettingsRow
        label="Your gear"
        description="Tap everything you use on a Sunday."
        stacked
      >
        <div class="flex flex-wrap gap-2">
          <button
            v-for="item in gearChoices"
            :key="item.key"
            type="button"
            :disabled="!canEdit || busyField === 'gear'"
            :aria-pressed="gearSelected.includes(item.key)"
            class="rounded-full px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            :class="
              gearSelected.includes(item.key)
                ? 'bg-primary-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#222938] dark:text-[#F8F9FB] dark:hover:bg-[#2b3344]'
            "
            @click="toggleGear(item.key)"
          >
            {{ item.label }}
          </button>
        </div>
      </SettingsRow>
    </SettingsGroup>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"
import {
  UNDISCLOSED,
  countryOptions,
  denominationOptions,
  gearOptions,
  guessCountry,
  roleOptions,
  sizeBandOptions,
  teamSizeOptions,
  undisclosedOption,
  type ProfileOption,
} from "~/utils/profileOptions"

const authStore = useAuthStore()
const { updateChurch } = useChurch()
const { updateProfile } = useUser()
const completion = useProfileCompletion()

const church = computed(() => authStore.church)
const canEdit = computed(() =>
  ["admin", "superadmin"].includes(authStore.user?.role ?? "")
)

const busyField = ref("")

const withUndisclosed = (options: ProfileOption[]) => [
  ...options,
  undisclosedOption,
]

const countryChoices = computed(() => withUndisclosed(countryOptions()))
const countryLabel = (code: string) =>
  countryChoices.value.find((c) => c.key === code)?.label ?? code

const readOnlyLabel = (options: ProfileOption[], key?: string) =>
  options.find((o) => o.key === key)?.label ?? "Not set"

// A guess from the browser language. Offered, never saved without a click.
const suggestedCountry = ref<string | null>(null)
onMounted(() => {
  if (!church.value?.country) suggestedCountry.value = guessCountry()
})
const showCountrySuggestion = computed(
  () => canEdit.value && !!suggestedCountry.value && !church.value?.country
)

const gearChoices = withUndisclosed(gearOptions)
const gearSelected = computed(() => church.value?.gear ?? [])

// One place for the save and its events. Values are never sent to analytics,
// only which field was saved and where it landed.
const trackSave = async (
  scope: "church" | "personal",
  field: string,
  save: () => Promise<unknown | null>
) => {
  const wasComplete = completion.isComplete.value
  busyField.value = field
  const saved = await save()
  busyField.value = ""
  if (!saved) {
    usePosthogCapture("PROFILE_SAVE_FAILED", { scope, field })
    return
  }
  usePosthogCapture("PROFILE_FIELD_SAVED", { scope, field })
  if (!wasComplete && completion.isComplete.value) {
    usePosthogCapture("PROFILE_COMPLETED", { scope })
  }
}

const saveRole = (value: string) => {
  if (value === authStore.user?.roleInChurch) return
  return trackSave("personal", "roleInChurch", () =>
    updateProfile({ roleInChurch: value })
  )
}

const saveChurchField = (field: string, value: string) => {
  if (!church.value || value === (church.value as any)[field]) return
  if (field === "country") suggestedCountry.value = null
  return trackSave("church", field, () =>
    updateChurch(church.value!._id, { [field]: value } as any)
  )
}

// "Prefer not to say" stands alone: picking it clears the rest, and picking
// anything else drops it.
const toggleGear = (key: string) => {
  if (!canEdit.value || !church.value) return
  const current = gearSelected.value
  let next: string[]
  if (key === UNDISCLOSED) {
    next = current.includes(UNDISCLOSED) ? [] : [UNDISCLOSED]
  } else {
    const without = current.filter((k) => k !== UNDISCLOSED)
    next = without.includes(key)
      ? without.filter((k) => k !== key)
      : [...without, key]
  }
  // An empty list isn't an answer and the API refuses it, so the last pick
  // stays until another replaces it.
  if (!next.length) return
  return trackSave("church", "gear", () =>
    updateChurch(church.value!._id, { gear: next } as any)
  )
}
</script>
