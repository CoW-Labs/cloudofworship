<template>
  <div
    class="profile-modal w-[220px] max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain rounded-xl bg-white text-left dark:bg-[#222838]"
  >
    <!-- IDENTITY -->
    <div class="px-4 pb-4 pt-6 text-center">
      <CowAvatar :person="user" size="md" />
      <h5
        class="mt-2 truncate text-sm leading-[18px] text-gray-900 dark:text-[#F8F9FB]"
      >
        {{ user?.fullname }}
      </h5>
      <p class="truncate text-xs leading-4 text-gray-500 dark:text-[#9BA3B2]">
        {{ isGuest ? "Trying it out" : user?.email }}
      </p>
    </div>

    <!-- CHURCH -->
    <div
      v-if="church?.name"
      class="flex items-center gap-1.5 border-t border-gray-100 px-4 py-3 dark:border-white/[0.06]"
    >
      <UAvatar
        :src="church?.logo ?? undefined"
        :text="church?.name?.[0]"
        size="2xs"
        class="shrink-0"
      />
      <div class="min-w-0">
        <p class="text-xs leading-[14px] text-gray-900 dark:text-[#F8F9FB]">
          {{ church?.name }}
        </p>
        <p
          v-if="church?.type"
          class="text-xs leading-4 text-gray-500 dark:text-[#9BA3B2]"
        >
          {{ church?.type }}
        </p>
      </div>
    </div>

    <!-- PROFILE NUDGE: stays until the viewer's profile is complete -->
    <div
      v-if="!isGuest && !completion.isComplete.value"
      class="border-t border-gray-100 px-3 py-3 dark:border-white/[0.06]"
    >
      <button
        class="w-full rounded-lg bg-primary-500/10 px-3 py-2.5 text-left transition-colors hover:bg-primary-500/15"
        @click="$emit('open-profile')"
      >
        <span class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-gray-900 dark:text-[#F8F9FB]">
            Finish your profile
          </span>
          <span class="text-[11px] text-gray-500 dark:text-[#9BA3B2]">
            {{ completion.done.value }} of {{ completion.total.value }}
          </span>
        </span>
        <span
          class="mt-1.5 block h-1 overflow-hidden rounded-full bg-primary-500/20"
        >
          <span
            class="block h-full rounded-full bg-primary-500"
            :style="{
              width: `${(completion.done.value / Math.max(completion.total.value, 1)) * 100}%`,
            }"
          />
        </span>
        <span
          class="mt-1.5 block text-[11px] leading-4 text-gray-500 dark:text-[#9BA3B2]"
        >
          A few taps, and we'll stop guessing what you need.
        </span>
      </button>
    </div>

    <!-- ACTIONS -->
    <div
      class="flex flex-col border-t border-gray-100 py-1.5 dark:border-white/[0.06]"
    >
      <slot name="before-settings" :row-styles="rowStyles" />
      <button :class="rowStyles" @click="$emit('open-settings')">
        <GearIcon class="h-5 w-5 shrink-0" />
        Settings
      </button>
      <!-- THEME: changes as you click, so the menu stays open -->
      <div
        class="flex h-[37px] items-center justify-between gap-2 px-4 text-sm text-gray-600 dark:text-[#9BA3B2]"
      >
        <span class="flex items-center gap-1.5">
          <span class="grid h-5 w-5 shrink-0 place-items-center">
            <component :is="isDark ? DarkModeIcon : LightModeIcon" class="h-4 w-4" />
          </span>
          Theme
        </span>
        <div
          role="radiogroup"
          aria-label="Theme"
          class="flex rounded-full bg-gray-100 p-0.5 dark:bg-[#171d2b]"
        >
          <label
            v-for="option in themeOptions"
            :key="option.value"
            :title="option.label"
            class="grid h-6 w-7 cursor-pointer place-items-center rounded-full transition-colors focus-within:ring-2 focus-within:ring-primary-500"
            :class="
              colorMode.preference === option.value
                ? 'bg-white text-gray-900 shadow-sm dark:bg-[#3a4256] dark:text-white'
                : 'text-gray-400 hover:text-gray-700 dark:text-[#6f788a] dark:hover:text-white'
            "
          >
            <input
              type="radio"
              name="account-menu-theme"
              class="sr-only"
              :value="option.value"
              :checked="colorMode.preference === option.value"
              :aria-label="option.label"
              @change="setTheme(option.value)"
            />
            <UIcon
              v-if="option.value === 'system'"
              name="i-ph-desktop-fill"
              class="h-3.5 w-3.5"
            />
            <component
              :is="option.value === 'dark' ? DarkModeIcon : LightModeIcon"
              v-else
              class="h-3.5 w-3.5"
            />
          </label>
        </div>
      </div>
      <button :class="rowStyles" @click="useGlobalEmit('open-shortcuts')">
        <QuestionIcon class="h-5 w-5 shrink-0" />
        Shortcut &amp; Hotkeys
      </button>
      <button :class="rowStyles" @click="useGlobalEmit('open-walkthrough')">
        <PlayIcon class="h-5 w-5 shrink-0" />
        Walkthrough
      </button>
      <button v-if="canInstall" :class="rowStyles" @click="install('account-menu')">
        <DownloadIcon class="h-5 w-5 shrink-0" />
        Install the app
      </button>
      <a
        href="https://chat.whatsapp.com/DeQX11igCSU6YaOoTqY7GY"
        target="_blank"
        rel="noopener noreferrer"
        :class="rowStyles"
      >
        <HeartIcon class="h-5 w-5 shrink-0" />
        Join the Community
      </a>
    </div>

    <!-- GUEST: nothing to sign out of, so offer the account instead -->
    <div v-if="isGuest" class="border-t border-gray-100 py-1.5 dark:border-white/[0.06]">
      <button
        :class="signOutStyles"
        @click="useGlobalEmit(appWideActions.showGuestSignup, { reason: 'save' })"
      >
        <SignOutIcon class="h-5 w-5 shrink-0 rotate-180" />
        Get started for free
      </button>
    </div>

    <!-- SIGN OUT -->
    <div v-else class="border-t border-gray-100 py-1.5 dark:border-white/[0.06]">
      <ConfirmDialog
        button-label="Sign out"
        button-icon=""
        button-color="gray"
        button-variant="ghost"
        no-tooltip
        header="Sign out"
        :button-styles="signOutStyles"
        label="Are you sure you want to sign out of your account?"
        @confirm="handleSignOut"
      >
        <template #icon>
          <SignOutIcon class="h-5 w-5 shrink-0" />
        </template>
      </ConfirmDialog>
    </div>
  </div>
</template>

<script setup lang="ts">
import DarkModeIcon from "~/components/svgs/DarkModeIcon.vue"
import LightModeIcon from "~/components/svgs/LightModeIcon.vue"
import type { Church, User } from "~/store/auth"

defineProps<{
  user: User
  church: Church | null
}>()

defineEmits<{ (e: "open-settings"): void; (e: "open-profile"): void }>()

const completion = useProfileCompletion()
const { isGuest } = useGuestMode()
const { canInstall, install } = useInstallApp()

const colorMode = useColorMode()
const isDark = computed(() => colorMode.value === "dark")
const themeOptions = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match this device" },
] as const

const setTheme = (mode: (typeof themeOptions)[number]["value"]) => {
  colorMode.preference = mode
  usePosthogCapture("TOGGLE_DARK_MODE", { mode, source: "account-menu" })
}

// A hard document navigation rather than a router push: the popover this menu
// lives in swallows the in-app transition, and /logout tears the session down
// on mount, so a fresh page load is what we want anyway.
const handleSignOut = () => {
  window.location.href = "/logout"
}

// Every menu row is a 37px tall icon + label pair, so keep the styling in one
// place — the sign-out row reuses it through ConfirmDialog's `button-styles`.
const rowBase =
  "flex h-[37px] w-full items-center justify-start gap-1.5 rounded-none px-4 text-sm font-normal transition-colors hover:bg-gray-50 dark:hover:bg-[#2b3140]"
const rowStyles = `${rowBase} text-gray-600 dark:text-[#9BA3B2]`
// Sign out sits apart from the rest of the menu and reads at full contrast.
const signOutStyles = `${rowBase} text-gray-900 dark:text-[#F8F9FB]`
</script>
