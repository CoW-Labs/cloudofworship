<template>
  <Transition>
    <div
      ref="bar"
      class="navbar-ctn gap-2 relative h-[50px] w-[100%] shrink-0 flex justify-between items-center px-2 sm:px-4 short:h-[42px] short:px-3"
      v-if="route.name !== 'live'"
    >
      <UProgress
        class="absolute inset-0 top-auto rounded-none opacity-0"
        :class="{ 'opacity-100': currentState.slidesLoading && online }"
        size="xs"
      />
      <div
        class="logo flex items-center gap-2 shrink-0 md:shrink md:basis-[400px] md:min-w-max short:md:basis-[300px]"
      >
        <div class="flex items-center gap-1 sm:gap-2">
          <div ref="brand">
            <Logo class="w-[30px] md:w-[38px] short:w-[30px]" />
          </div>
          <div ref="title" :class="{ 'overflow-action': !fits.title }">
            <h1 class="text-md font-semibold short:text-sm whitespace-nowrap">Cloud of Worship</h1>
          </div>
          <button
            ref="teamsBadge"
            v-if="isTeamsPlan"
            type="button"
            class="shrink-0 rounded-md bg-primary-500/10 hover:bg-primary-500/20 transition-colors px-1.5 py-0.5 text-xs font-semibold text-primary-600 dark:text-primary-400 short:text-[10px]"
            @click="toast.add({ ...pickBadgeTip(), icon: 'i-tabler-bulb' })"
          >
            Teams
          </button>
        </div>
        <div ref="attention" :class="{ 'overflow-action': !fits.attention }">
          <!-- ACCOUNT ATTENTION CHIP — only for churches that had Teams and lost it -->
          <CowTooltip
            v-if="hasLapsedTeamsSubscription"
            text="Your account needs attention"
            placement="bottom"
          >
            <button
              type="button"
              class="attention-chip shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-semibold leading-none text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 transition-colors"
              @click="handleAttentionChipClick"
            >
              <span class="w-1.5 h-1.5 rounded-full bg-red-500" />
              Requires attention
            </button>
          </CowTooltip>
        </div>

        <div ref="update" :class="{ 'overflow-action': !fits.update }">
          <!-- UPDATE READY CHIP — the staged update survives dismissing the card -->
          <CowTooltip
            v-if="isUpdateReady"
            :text="
              isTauri
                ? 'An update is ready to install'
                : 'A new version is ready. Click to reload.'
            "
            placement="bottom"
          >
            <button
              type="button"
              class="update-chip shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-semibold leading-none text-primary-600 dark:text-primary-400 bg-primary-500/10 hover:bg-primary-500/20 transition-colors"
              @click="handleUpdate"
            >
              <span class="w-1.5 h-1.5 rounded-full bg-primary-500" />
              Update ready
            </button>
          </CowTooltip>
        </div>

        <!-- TEST-ONLY: trigger the upgrade/plan modal -->
        <!-- <UButton
          variant="soft"
          color="primary"
          size="2xs"
          class="ml-1"
          @click="useGlobalEmit('show-upgrade-modal')"
        >
          Test modal
        </UButton> -->
      </div>
      <div class="projects-ctn min-w-0 flex-1 md:flex-[1_0_0px] md:min-w-[160px] flex justify-center">
        <!-- SCHEDULE SWITCHER — left half renames the active schedule inline,
             right half (chevron) opens the schedule modal. -->
        <div
          class="schedule-switcher max-w-full relative flex items-stretch h-9 short:h-8 rounded-full bg-white dark:bg-[#171d2b] overflow-hidden"
        >
          <input
            v-if="isEditingName"
            ref="scheduleNameInput"
            v-model="scheduleNameDraft"
            class="schedule-switcher__input min-w-0 bg-transparent px-3 sm:px-4 text-sm font-normal outline-none"
            :style="{ width: scheduleNameWidth }"
            type="text"
            @keydown.enter.prevent="commitScheduleName"
            @keydown.esc.prevent="cancelScheduleNameEdit"
            @blur="commitScheduleName"
          />
          <CowTooltip v-else class="schedule-label min-w-0" text="Rename this schedule" placement="bottom">
            <button
              ref="scheduleNameButton"
              type="button"
              class="schedule-switcher__name max-w-[280px] truncate px-3 sm:px-4 text-sm font-normal hover:bg-gray-100 dark:hover:bg-[#202838] transition-colors"
              @click="startScheduleNameEdit"
            >
              {{ currentState.activeSchedule?.name || "Untitled" }}
            </button>
          </CowTooltip>
          <!-- Off-layout twin of the input text, used to measure the width the
               input should animate to as the draft name changes. -->
          <span
            v-if="isEditingName"
            ref="scheduleNameSizer"
            class="schedule-switcher__sizer px-3 sm:px-4 text-sm font-normal"
            aria-hidden="true"
            >{{ scheduleNameDraft }}</span
          >
          <span
            class="w-px my-2 bg-gray-200 dark:bg-[#2a3244] shrink-0"
            aria-hidden="true"
          />
          <CowTooltip
            text="Switch schedule"
            :shortcut="shortcutIds.openSchedules"
            placement="bottom"
          >
            <button
              type="button"
              class="schedule-switcher__trigger grid w-8 sm:w-9 place-items-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#202838] transition-colors"
              aria-label="Open schedules"
              @click="scheduleModalVisible = true"
            >
              <UIcon name="i-bx-chevron-down" class="h-4 w-4" />
            </button>
          </CowTooltip>
        </div>
      </div>
      <div
        class="actions text-sm flex gap-2 items-center justify-end shrink-0 md:shrink md:basis-[400px] md:min-w-max short:md:basis-[300px]"
      >
        <SettingsModal
          :is-open="settingsModalOpen"
          :page="settingsPage"
          :setting="settingsTarget"
          @close-modal="settingsModalOpen = false"
        />

        <ScheduleModal
          :visible="scheduleModalVisible"
          :active-schedule="currentState.activeSchedule"
          @close="scheduleModalVisible = false"
        />

        <!-- Loaded and mounted on the first click, never before. -->
        <LazyCloudModal
          v-if="cloudOpened"
          ref="cloudModal"
          v-model="cloudVisible"
          :start-at="cloudStartAt"
          :from="cloudFrom"
        />

        <ShortcutsModal
          :visible="shortcutsModalVisible"
          @close="shortcutsModalVisible = false"
        />

        <RestoreAccountModal
          :visible="restoreModalVisible"
          @close="restoreModalVisible = false"
          @restore="handleRestoreAccount"
        />

        <div ref="offline" :class="{ 'overflow-action': !fits.offline }">
          <!-- ONLINE/OFFLINE NOTIFIER currently just based on network connected status -->
          <CowTooltip
            v-if="!online && onlineUsersExcludingSelf.length === 0"
            text="You are offline"
            placement="bottom"
          >
            <UButton
              variant="ghost"
              class="h-10 w-12 opacity-65"
            >
              <IconWrapper
                v-show="!online"
                name="i-tabler-cloud-off"
              ></IconWrapper>
            </UButton>
          </CowTooltip>
        </div>

        <div ref="cloud" :class="{ 'overflow-action': !fits.cloud }">
          <!-- CLOUD: storage, uploads, sermons and the team. Takes Invite's place. -->
          <div class="relative">
            <CowTooltip text="Your church's cloud" placement="bottom">
              <CowButton
                variant="secondary"
                size="sm"
                class="gap-1.5 md:!px-4"
                aria-label="Cloud"
                aria-haspopup="dialog"
                @click="handleCloudClick"
              >
                <CloudMini
                  :used="cloudUsed"
                  :limit="cloudLimit"
                  class="text-primary-600 dark:text-primary-400"
                />
                <span class="hidden sm:inline">Cloud</span>
              </CowButton>
            </CowTooltip>
          </div>
        </div>
        <LazyCloudNudge
          ref="cloudNudge"
          :used="cloudUsed"
          :limit="cloudLimit"
          @open="handleCloudNudge"
        />

        <div ref="news" :class="{ 'overflow-action': !fits.news }">
          <!-- WHAT'S NEW: the few key features, never the whole changelog. -->
          <WhatsNew />
        </div>

        <div ref="community" :class="{ 'overflow-action': !fits.community }">
          <!-- COMMUNITY — same surface as the What's new bell beside it. -->
          <CowTooltip
            v-if="showCommunity"
            text="Join our Discord community"
            placement="bottom"
          >
            <button
              type="button"
              class="theme-toggle grid place-items-center w-8 h-8 rounded-full bg-gray-100 dark:bg-[#171d2b] text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white transition-colors"
              aria-label="Join the Discord community"
              @click="openCommunity"
            >
              <UIcon name="i-bi-discord" class="w-4 h-4" />
            </button>
          </CowTooltip>
        </div>

        <div ref="avatars" class="flex items-center gap-2">
          <!-- ONLINE TEAMMATES — each avatar opens a presence card, so "who is
               this?" is answerable by clicking the face rather than by hovering
               and reading a list. The one driving this output from their phone
               wears a badge here; that is the only place it is announced. -->
          <div
            v-if="presenceUsers.length > 0 || showPillar"
            class="online-users-ctn relative z-30 flex items-center gap-1"
            :class="{ '-mr-5': presenceUsers.length > 0 }"
          >
            <!-- Each face sits on top of the one to its left, the same way the
                 account avatar sits on top of the last face, so the whole row
                 overlaps in one direction. -->
            <div class="flex -space-x-2">
              <UPopover
                v-for="(onlineUser, index) in presenceUsers"
                :key="onlineUser.userId"
                mode="click"
                class="relative transition-all duration-200 ease-out hover:z-50"
                :style="{ zIndex: index + 1, order: (index + 1) * 2 }"
                :ui="{
                  trigger: 'flex',
                  ring: 'ring-0',
                  rounded: 'rounded-xl',
                  shadow:
                    'shadow-xl shadow-gray-900/10 dark:shadow-2xl dark:shadow-black/60',
                  background: 'bg-white dark:bg-[#222838] border-0',
                }"
              >
                <CowTooltip
                  :text="
                    isRemoteController(onlineUser.userName)
                      ? `${onlineUser.userName} is taking slides live on this output from the mobile app`
                      : onlineUser.userName
                  "
                  placement="bottom"
                >
                  <button
                    type="button"
                    class="relative h-8 w-8 grid place-items-center transition-transform duration-200 ease-out hover:translate-x-1"
                    :aria-label="onlineUser.userName"
                  >
                    <CowAvatar
                      :person="{
                        fullname: onlineUser.userName,
                        avatar: onlineUser.avatar,
                        theme: onlineUser.theme,
                      }"
                      class="relative z-[1] transition-all duration-200 cursor-pointer hover:scale-110"
                      :class="{ 'grayscale opacity-50': !online }"
                    />
                    <span
                      v-if="online"
                      class="animate-ping absolute z-0 inline-flex h-[70%] w-[70%] rounded-full bg-green-400 opacity-75 pointer-events-none"
                    ></span>
                    <!-- MOBILE CONTROL BADGE — this face is the phone driving
                         this screen. It rides the avatar rather than sitting in
                         a chip of its own, so the takeover is announced exactly
                         once, on the person doing it. -->
                    <span
                      v-if="isRemoteController(onlineUser.userName)"
                      class="absolute bottom-[-5px] left-1/2 -translate-x-1/2 grid h-[16px] w-[16px] place-items-center rounded-full bg-primary-500 text-white ring-2 ring-gray-100 dark:ring-[#111722]"
                    >
                      <UIcon
                        name="i-bx-mobile"
                        class="block w-[10px] h-[10px] shrink-0"
                      />
                    </span>
                  </button>
                </CowTooltip>
                <template #panel>
                  <PresenceMiniModal
                    :name="onlineUser.userName"
                    :avatar="onlineUser.avatar"
                    :theme="onlineUser.theme"
                    :joined-at="onlineUser.joinedAt"
                    :controlling="isRemoteController(onlineUser.userName)"
                    @stop="stopRemoteControl"
                  />
                </template>
              </UPopover>
            <!-- PILLAR — a teammate, not a tool. It sits to the left of the most
                 recent person in the row (or alone when nobody else is here), so
                 the account avatar overlaps a person, never the assistant. -->
              <div
                v-if="showPillar"
                class="relative flex"
                :style="{ order: presenceUsers.length * 2 - 1, zIndex: presenceUsers.length }"
              >
              <CowTooltip
                text="Pillar, your planning partner"
                placement="bottom"
              >
                <button
                  type="button"
                  class="pillar-partner block h-8 w-8 shrink-0 rounded-full"
                  aria-haspopup="dialog"
                  aria-label="Open Pillar, your planning partner"
                  @click="openPillar"
                  @mouseenter="glanceAtPillar"
                >
                  <PillarAvatar :src="pillarMascot" spark class="size-full" />
                </button>
              </CowTooltip>
              </div>
            </div>
            <span
              v-if="onlineUsersExcludingSelf.length > displayOnlineUsers.length"
              class="text-xs text-gray-500 ml-1"
            >
              +{{ onlineUsersExcludingSelf.length - displayOnlineUsers.length }}
            </span>
          </div>

          <!-- ACCOUNT PROFILE + MENU -->
          <!-- z-50, not z-30: the popover's panel is positioned inside this
               wrapper's stacking context, so the wrapper is what has to clear the
               mobile route's sheets (z-30 inline tabs, z-40 slide editor). At
               z-30 the account menu opened *behind* whichever one was on screen. -->
          <!-- trigger: 'flex' on this and the presence popovers: Nuxt UI's
               default trigger is inline-flex, which sits on a text baseline and
               gains a descender's worth of space below the avatar, pushing it
               off centre by a different amount in each popover. -->
          <UPopover
            mode="click"
            class="relative z-50"
            @update:open="onAccountMenuToggled"
            :ui="{
              trigger: 'flex',
              ring: 'ring-0',
              rounded: 'rounded-xl',
              shadow:
                'shadow-xl shadow-gray-900/10 dark:shadow-2xl dark:shadow-black/60',
              background: 'bg-white dark:bg-[#222838] border-0',
            }"
          >
            <CowTooltip text="Account & settings" placement="bottom">
              <button
                ref="accountButton"
                aria-label="Account & settings"
                class="relative z-30 flex items-center gap-1.5 p-1 rounded-full bg-gray-100 dark:bg-[#111722] hover:bg-gray-200 dark:hover:bg-[#171d2b] transition-colors"
              >
                <span
                  v-if="user?._id && !profileCompletion.isComplete.value"
                  class="absolute left-0.5 top-0.5 z-40 h-2.5 w-2.5 rounded-full bg-primary-500 ring-2 ring-gray-100 dark:ring-[#111722]"
                  aria-hidden="true"
                />
                <CowAvatar :person="user" class="relative z-30" />
                <MenuIcon v-if="barWidth >= 360" class="text-gray-500 dark:text-gray-400" />
              </button>
            </CowTooltip>
            <template #panel="{ close }">
              <ProfileMiniModal
                :user="user"
                :church="church"
                @open-settings="settingsModalOpen = true"
                @open-profile="openProfileFromNudge"
              >
                <template #before-settings="{ rowStyles }">
                  <button v-if="!fits.attention && hasLapsedTeamsSubscription" :class="rowStyles" @click="close(); handleAttentionChipClick()">
                    <UIcon name="i-tabler-alert-circle" class="size-5 text-red-500" />
                    Requires attention
                  </button>
                  <button v-if="!fits.update && isUpdateReady" :class="rowStyles" @click="close(); handleUpdate()">
                    <UIcon name="i-tabler-download" class="size-5 text-primary-500" />
                    Update ready
                  </button>
                  <div v-if="!fits.offline && !online && !onlineUsersExcludingSelf.length" :class="rowStyles">
                    <UIcon name="i-tabler-cloud-off" class="size-5" />
                    You are offline
                  </div>
                  <button v-if="!fits.cloud" :class="rowStyles" @click="close(); handleCloudClick()">
                    <CloudMini :used="cloudUsed" :limit="cloudLimit" class="text-primary-500" />
                    Cloud
                  </button>
                  <button v-if="!fits.news" :class="rowStyles" @click="close(); useGlobalEmit(appWideActions.showChangelog)">
                    <UIcon name="i-ph-bell-fill" class="size-5" />
                    What's new
                  </button>
                  <button v-if="!fits.community && showCommunity" :class="rowStyles" @click="close(); openCommunity()">
                    <UIcon name="i-bi-discord" class="size-5" />
                    Join Discord
                  </button>
                </template>
              </ProfileMiniModal>
            </template>
          </UPopover>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { useElementSize } from "@vueuse/core"
import type { Emitter } from "mitt"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { shortcutIds } from "~/utils/shortcuts"
import { appWideActions } from "~/utils/constants"
import WhatsNew from "~/components/utils/WhatsNew.vue"
import PillarAvatar from "~/components/pillar/PillarAvatar.vue"

const route = useRoute()
const settingsModalOpen = ref(false)
const settingsPage = ref("")
// The one setting to scroll to and flash, when the opener names it
const settingsTarget = ref("")
watch(settingsModalOpen, (open) => {
  if (!open) settingsTarget.value = ""
})
const colorMode = useColorMode()
const authStore = useAuthStore()
const appStore = useAppStore()
const scheduleModalVisible = ref(false)
const shortcutsModalVisible = ref(false)
const restoreModalVisible = ref(false)

// Subscription check
const {
  hasLapsedTeamsSubscription,
  isTeamsPlan,
  currentTier,
  getStorageLimit,
} = useSubscription()
const toast = useToast()

const { isUpdateReady } = useAppUpdater()
// Web has no card: the chip reloads straight away. Desktop opens the card,
// which carries the Windows "will close while it installs" warning.
const { isTauri } = useTauri()

const { user: accountUser, church } = storeToRefs(authStore)
const { guestUser } = useGuestMode()
// A guest has no account user; show their made-up name and avatar instead.
const user = computed(() => accountUser.value ?? guestUser.value)
const { currentState } = storeToRefs(appStore)

// Online users in the SAME schedule, excluding the current user.
// Users collaborating on a different schedule must not appear here. We only
// drop a user when they carry a scheduleId that differs from the active one,
// so a missing/blank scheduleId from the server falls back to showing them.
const onlineUsersExcludingSelf = computed(() => {
  const activeScheduleId = currentState.value.activeSchedule?._id
  return (
    currentState.value.onlineUsers?.filter((u) => {
      if (u.userId === user.value?._id) return false
      if (u.scheduleId && activeScheduleId) {
        return u.scheduleId === activeScheduleId
      }
      return true
    }) || []
  )
})

// REMOTE CONTROL — the phone currently driving this device's live output, if
// any. Only a session that owns an output ever has one, so this is naturally
// absent on every other window.
const { activeRemoteController, stopRemoteControl } = useLiveOutputControl()

// A control request carries a device id and a display name, not a user id, so
// the controller is matched to the presence row by name. That is also what
// decides whose avatar wears the mobile badge and whose card carries the Stop.
const isRemoteController = (userName: string) =>
  !!activeRemoteController.value &&
  activeRemoteController.value.name === userName

// Show max 5 avatars in the navbar; the rest are counted in the "+N" beside
// them. Both halves read the same constant so the count cannot drift from what
// is actually on screen.
const MAX_VISIBLE_ONLINE_USERS = 5
const bar = ref<HTMLElement>()
const brand = ref<HTMLElement>()
const avatars = ref<HTMLElement>()
const { width: barWidth } = useElementSize(bar)
const teamsBadge = ref<HTMLElement>()
const { width: logoWidth } = useElementSize(brand)
const { width: badgeWidth } = useElementSize(teamsBadge)
const brandWidth = computed(() =>
  logoWidth.value + (isTeamsPlan.value ? badgeWidth.value + 8 : 0)
)
const { width: avatarWidth } = useElementSize(avatars)

// Reserve room for the schedule and both 8px gaps before adding optional controls.
const availableWidth = computed(() => barWidth.value - brandWidth.value - 16)
const visibleLimit = computed(() => {
  const accountSpace = barWidth.value >= 360 ? 64 : 40
  const pillarSpace = showPillar.value ? 32 : 0
  const controllerSpace = activeRemoteController.value ? 24 : 0
  const reserved = 100 + accountSpace + pillarSpace + controllerSpace
  const count = Math.floor((availableWidth.value - reserved) / 24)
  return Math.max(1, Math.min(MAX_VISIBLE_ONLINE_USERS, count))
})

const attention = ref<HTMLElement>()
const update = ref<HTMLElement>()
const offline = ref<HTMLElement>()
const cloud = ref<HTMLElement>()
const news = ref<HTMLElement>()
const community = ref<HTMLElement>()
const title = ref<HTMLElement>()
const controls = { attention, update, offline, cloud, news, community, title }
const widths = Object.entries(controls).map(([key, element]) => ({
  key: key as keyof typeof controls,
  width: useElementSize(element).width,
}))
const fits = computed(() => {
  // Keep a readable schedule label before showing secondary actions.
  let remaining = availableWidth.value - avatarWidth.value - 160
  const visible = {} as Record<keyof typeof controls, boolean>
  for (const { key, width } of widths) {
    const cost = Math.ceil(width.value) + 8
    visible[key] = width.value > 0 && remaining >= cost && (key !== "title" || barWidth.value >= 736)
    if (visible[key]) remaining -= cost
  }
  return visible
})

const handleUpdate = () => {
  useGlobalEmit(isTauri ? appWideActions.revealUpdate : appWideActions.installUpdate)
}

const displayOnlineUsers = computed(() =>
  onlineUsersExcludingSelf.value
    .map((user) => ({
      ...user,
      theme: user.theme?.replace("##", "#"),
    }))
    .sort(
      (a, b) =>
        Number(isRemoteController(b.userName)) - Number(isRemoteController(a.userName))
    )
    .slice(0, visibleLimit.value)
)

// The faces in the bar. Normally just the online teammates, but a phone
// driving this output that is somehow not in the presence list is added on the
// end: this row is the only place a takeover is announced now, and an
// unannounced takeover is the failure the whole feature guards against.
const presenceUsers = computed(() => {
  const users = displayOnlineUsers.value
  const controller = activeRemoteController.value
  if (!controller) return users
  if (users.some((u) => u.userName === controller.name)) return users

  return [
    ...users,
    {
      userId: `remote-controller-${controller.id}`,
      userName: controller.name,
      avatar: "",
      theme: "#6366f1",
      joinedAt: "",
      scheduleId: currentState.value.activeSchedule?._id || "",
    },
  ]
})

// Inline rename of the active schedule (left half of the schedule switcher)
const isEditingName = ref(false)
const isNameEditClosing = ref(false)
const scheduleNameDraft = ref("")
const scheduleNameWidth = ref("")
const scheduleNameInput = ref<HTMLInputElement | null>(null)
const scheduleNameButton = ref<HTMLButtonElement | null>(null)
const scheduleNameSizer = ref<HTMLSpanElement | null>(null)

// Keep the collapse in sync with the CSS transition on .schedule-switcher__input
const NAME_TRANSITION_MS = 320
// Extra room the field gains on open, so the expansion is visible even when the
// name already fits.
const NAME_EDIT_PADDING = 56
const NAME_MIN_WIDTH = 160
const NAME_MAX_WIDTH = 320

const clampNameWidth = (width: number) =>
  Math.min(Math.max(width, NAME_MIN_WIDTH), NAME_MAX_WIDTH)

// Width the input should animate to for the current draft text.
const measureNameWidth = () =>
  clampNameWidth(
    (scheduleNameSizer.value?.offsetWidth || 0) + NAME_EDIT_PADDING
  )

const startScheduleNameEdit = async () => {
  if (!currentState.value.activeSchedule) {
    scheduleModalVisible.value = true
    return
  }
  // Start the input at the exact width of the label it replaces, then grow.
  scheduleNameWidth.value = `${scheduleNameButton.value?.offsetWidth || 0}px`
  scheduleNameDraft.value = currentState.value.activeSchedule?.name || ""
  isEditingName.value = true

  await nextTick()
  scheduleNameInput.value?.focus()
  scheduleNameInput.value?.select()
  requestAnimationFrame(() => {
    scheduleNameWidth.value = `${measureNameWidth()}px`
  })
}

// Grow/shrink with the text while typing.
watch(scheduleNameDraft, async () => {
  if (!isEditingName.value || isNameEditClosing.value) return
  await nextTick()
  scheduleNameWidth.value = `${measureNameWidth()}px`
})

// Shrink back to label width before swapping the input out, so the field
// collapses instead of snapping.
const closeScheduleNameEdit = () => {
  // Closing flag flips right away so a trailing blur can't re-enter while the
  // collapse animation is still running.
  isNameEditClosing.value = true
  // Collapse to the label's own width — capped at the label's max-width so a
  // long name lands exactly where the truncated button will sit.
  scheduleNameWidth.value = `${Math.min(
    (scheduleNameSizer.value?.offsetWidth || 0) + 1,
    280
  )}px`
  setTimeout(() => {
    isEditingName.value = false
    isNameEditClosing.value = false
  }, NAME_TRANSITION_MS)
}

const cancelScheduleNameEdit = () => {
  if (isNameEditClosing.value) return
  closeScheduleNameEdit()
}

const commitScheduleName = async () => {
  if (!isEditingName.value || isNameEditClosing.value) return
  closeScheduleNameEdit()

  const schedule = currentState.value.activeSchedule
  const name = scheduleNameDraft.value.trim()
  if (!schedule || !name || name === schedule.name) return

  appStore.setActiveSchedule({
    ...schedule,
    name,
    updatedAt: new Date().toISOString(),
  })

  const { updateSchedule } = useSchedules()
  const result = await updateSchedule(schedule._id, { name })
  if (result.status === "failed") {
    // Do not overwrite a newer rename if this request resolves out of order.
    if (
      currentState.value.activeSchedule?._id === schedule._id &&
      currentState.value.activeSchedule?.name === name
    ) {
      appStore.setActiveSchedule(schedule)
    }
    return
  }

  usePosthogCapture("SCHEDULE_RENAMED", {
    scheduleId: schedule._id,
    scheduleName: name,
    persistence: result.status,
  })
}

const handleAttentionChipClick = () => {
  restoreModalVisible.value = true
  usePosthogCapture("ACCOUNT_ATTENTION_CHIP_CLICKED", {
    location: "navbar",
  })
}

// The restore path is the same upgrade/plan flow used elsewhere in the app.
const handleRestoreAccount = () => {
  useGlobalEmit("show-upgrade-modal")
  usePosthogCapture("UPGRADE_PROMPT_SHOWN", {
    feature: "Restore Account",
    location: "navbar",
  })
}

const accountButton = ref<HTMLButtonElement>()
const cloudOpened = ref(false)
const cloudVisible = ref(false)
const cloudStartAt = ref<CloudSection | null>(null)
const cloudFrom = shallowRef<HTMLElement | null>(null)
// What the button's little cloud shows. Already in memory: no request.
const cloudUsed = computed(() => authStore.church?.storageUsed ?? 0)
const cloudLimit = computed(() => getStorageLimit() * 1024 * 1024)

const cloudModal = ref<{ go: (section: CloudSection) => void } | null>(null)

const openCloud = (location: string, startAt: CloudSection | null = null) => {
  // Already open, say behind the upgrade screen: go straight to the section.
  if (cloudVisible.value && cloudModal.value) {
    if (startAt) cloudModal.value.go(startAt)
    return
  }
  cloudStartAt.value = startAt
  cloudOpened.value = true
  cloudVisible.value = true
  cloudNudge.value?.close()
  markCloudOpened()
  usePosthogCapture("CLOUD_OPENED", { location, tier: currentTier.value })
}

const cloudNudge = ref<{ close: () => void } | null>(null)

const handleCloudNudge = (section: CloudSection | null, kind: string) => {
  cloudFrom.value = null
  openCloud(`nudge-${kind}`, section)
}

const handleCloudClick = (event?: MouseEvent) => {
  if (useGuestMode().isGuest.value) {
    useGlobalEmit(appWideActions.showGuestSignup, { reason: "cloud-media" })
    return
  }
  cloudFrom.value = event
    ? (event.currentTarget as HTMLElement)
    : accountButton.value ?? null
  openCloud("navbar")
}

defineProps({
  appVersion: String,
  online: Boolean,
})

const profileCompletion = useProfileCompletion()

const openProfileFromNudge = () => {
  usePosthogCapture("PROFILE_NUDGE_CLICKED", { location: "popover" })
  settingsPage.value = "Account/Profile Settings"
  settingsModalOpen.value = true
}

// Fires when the menu opens, not when it closes again.
const onAccountMenuToggled = (open: boolean) => {
  if (open) usePosthogCapture("ACCOUNT_MENU_OPENED")
}

const COMMUNITY_URL = "https://discord.gg/WTkdgNNpQG"
const { isEnabled: showCommunity } = useFeatureFlags("discord-community")

const openCommunity = () => {
  usePosthogCapture("COMMUNITY_OPENED", { source: "navbar" })
  useOpenExternal(COMMUNITY_URL)
}

onMounted(() => {
  if (!currentState.value?.activeSchedule) {
    scheduleModalVisible.value = true
  }
})

// A schedule link opened on a fresh device sets the schedule while the picker
// is up for want of one, so it has nothing left to ask.
watch(
  () => currentState.value?.activeSchedule?._id,
  (scheduleId, previousId) => {
    if (scheduleId && !previousId) scheduleModalVisible.value = false
  }
)

const emitter = (useNuxtApp().$emitter || appStore.currentState.emitter) as
  | Emitter<any>
  | undefined

// Pillar lives beside the account avatar. The panel itself (mounted in the app
// layout) owns the flag check and the chat; this only asks it to open. The
// phone route has its own slot for Pillar in the action bar.
const { isEnabled: pillarEnabled } = useFeatureFlags("pillar")
const showPillar = computed(
  () =>
    pillarEnabled.value &&
    !!currentState.value?.activeSchedule?._id &&
    route.path !== "/mobile"
)
const openPillar = () => emitter?.emit(appWideActions.openPillar, "navbar")

// Pillar looks around when you point at it, then settles again. The mascot
// file picks its animation from the URL fragment; a fresh query string restarts
// it. Pointing again while it is still looking does nothing, so it never
// restarts mid-glance. Reduced motion is honoured by the file itself.
const PILLAR_MASCOT = "/images/pillar-mascot.svg"
const GLANCE_MS = 2800
const pillarMascot = ref(PILLAR_MASCOT)
let glanceCount = 0
let glancing = false
const glanceAtPillar = () => {
  if (glancing) return
  glancing = true
  pillarMascot.value = `${PILLAR_MASCOT}?glance=${++glanceCount}#glance`
  setTimeout(() => (glancing = false), GLANCE_MS)
}

emitter?.on("close-modal", () => {
  settingsModalOpen.value = false
  settingsPage.value = ""
})

// Takes a tab name, or { page, setting, source } to land on one setting.
emitter?.on("open-settings", (data) => {
  const target = data && typeof data === "object" ? data : { page: data }
  settingsModalOpen.value = true
  settingsPage.value = target.page
  settingsTarget.value = target.setting || ""
  usePosthogCapture("OPEN_SETTINGS_MODAL", {
    page: target.page || "Slide Settings",
    ...(target.source ? { source: target.source } : {}),
  })
})

emitter?.on("open-shortcuts", (data) => {
  shortcutsModalVisible.value = true
})

emitter?.on("open-schedule-modal", (data) => {
  scheduleModalVisible.value = true
})

emitter?.on("open-invite-modal", () => {
  cloudFrom.value = null
  openCloud("invite-action", "team")
})

emitter?.on(appWideActions.openCloud, (section?: CloudSection | "") => {
  cloudFrom.value = null
  openCloud("quick-action", section || null)
})

emitter?.on("toggle-dark-mode", () => {
  const mode = colorMode.value === "dark" ? "light" : "dark"
  colorMode.preference = mode
  usePosthogCapture("TOGGLE_DARK_MODE", { mode, source: "quick-action" })
})

emitter?.on("join-community", () => {
  window.open("https://chat.whatsapp.com/DeQX11igCSU6YaOoTqY7GY", "_blank")
})

emitter?.on("sign-out", () => {
  authStore.signOut()
})
</script>

<style src="../../design-system/tokens.css"></style>
<style scoped>
.overflow-action {
  position: absolute;
  right: 0;
  visibility: hidden;
  width: max-content;
}

.schedule-switcher :deep(.schedule-label) {
  flex-shrink: 1;
}

.schedule-switcher__name {
  display: block;
  width: 100%;
  height: 100%;
}

.pillar-partner:focus-visible {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: no-preference) {
  .pillar-partner { transition: transform 120ms; }
  .pillar-partner:hover { transform: translateY(-1px); }
  .pillar-partner:active { transform: translateY(1px); }
}

/* When Pillar is hidden, the presence row tucks behind the account button.
   Lift the row on hover or while a card is open. A z-index on an individual
   avatar only applies within the row. */
.online-users-ctn:hover,
.online-users-ctn:has([data-headlessui-state~="open"]) {
  z-index: 40;
}

/* Inside the row, the avatar whose card is open stays on top of the faces
   stacked after it — the same lift hover already gives (hover:z-50), held for
   as long as the card is open rather than only while the pointer is there. */
.online-users-ctn :has([data-headlessui-state~="open"]) {
  z-index: 50;
}

/* Schedule name field grows/shrinks fluidly instead of snapping to size.
   Duration must stay in sync with NAME_TRANSITION_MS in the script. */
.schedule-switcher__input {
  transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: width;
}

@media (prefers-reduced-motion: reduce) {
  .schedule-switcher__input {
    transition: none;
  }
}

/* Off-layout twin of the input text — measured, never seen. */
.schedule-switcher__sizer {
  position: absolute;
  top: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  white-space: pre;
}

/* User joined popup zoom-in animation */
.user-joined-enter-active {
  animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.user-joined-leave-active {
  animation: zoom-out 0.2s ease-out;
}

@keyframes zoom-in {
  0% {
    opacity: 0;
    transform: scale(0.3) translateY(-10px);
  }
  100% {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@keyframes zoom-out {
  0% {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
  100% {
    opacity: 0;
    transform: scale(0.8) translateY(-10px);
  }
}

/* The round buttons in the bar (community, and the What's new bell, which is its own component, hence :deep) — CowButton-style solid ledge that compresses on press.
   Ledge depth (5px) and press travel (4px) match CowButton's primary/sm
   variant (the Invite button) so the two feel like the same height. */
.navbar-ctn :deep(.theme-toggle) {
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.12), 0 5px 0 0 #cbd5e1,
    0 10px 16px -10px rgba(15, 23, 42, 0.35);
  transition: transform 0.08s ease, box-shadow 0.08s ease,
    background-color 0.2s ease;
  will-change: transform;
}

.navbar-ctn :deep(.theme-toggle:is(:active, [aria-expanded="true"])) {
  transform: translateY(4px);
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.12), 0 1px 0 0 #cbd5e1;
}

html.dark .navbar-ctn :deep(.theme-toggle) {
  box-shadow: inset 0 0 0 1px rgba(148, 163, 184, 0.2), 0 5px 0 0 #0d1320,
    0 10px 16px -10px rgba(0, 0, 0, 0.6);
}

html.dark .navbar-ctn :deep(.theme-toggle:is(:active, [aria-expanded="true"])) {
  box-shadow: inset 0 0 0 1px rgba(148, 163, 184, 0.2), 0 1px 0 0 #0d1320;
}

/* Avatar zoom-in animation for the avatar list */
.avatar-zoom-enter-active {
  animation: avatar-zoom-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.avatar-zoom-leave-active {
  animation: avatar-zoom-out 0.2s ease-out;
}

@keyframes avatar-zoom-in {
  0% {
    opacity: 0;
    transform: scale(0);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes avatar-zoom-out {
  0% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(0);
  }
}
</style>
