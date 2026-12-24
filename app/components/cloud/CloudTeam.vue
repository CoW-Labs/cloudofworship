<template>
  <div>
    <CowTeamsPreviewNotice v-if="!canInvite" feature="open-invite-modal" class="mb-5" />

    <form class="flex flex-wrap items-start gap-2" novalidate @submit.prevent="send">
      <CowInput
        v-model="emails"
        label="Email addresses"
        inputmode="email"
        autocomplete="off"
        class="min-w-0 flex-[1_1_220px]"
        :error="problem"
      />
      <CowButton type="submit" size="lg" :loading="sending">Send invite</CowButton>
    </form>
    <div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
      <p class="text-gray-600 dark:text-[#a7afbd]">Use commas to separate email addresses</p>
      <button
        type="button"
        class="-mr-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-primary-700 transition-colors hover:bg-gray-100 dark:text-primary-300 dark:hover:bg-[#222938]"
        @click="copy"
      >
        <CopyIcon class="h-3.5 w-3.5" />
        {{ copied ? "Copied!" : "Copy invite link" }}
      </button>
    </div>

    <h3 class="mb-1 mt-5 text-base font-semibold">{{ members.length }} of {{ seats }} {{ seats === 1 ? "person" : "people" }}</h3>
    <ul ref="rows">
      <li v-for="person in everyone" :key="person.id" class="flex min-h-[52px] items-center gap-3">
        <CowAvatar :person="person" />
        <span class="min-w-0 flex-1 truncate text-[15px] font-medium">{{ person.fullname }}</span>
        <span class="text-sm text-gray-600 dark:text-[#a7afbd]">{{ person.role }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"

const authStore = useAuthStore()
const { hasAccessToFeature, requireFeatureAccess, storageLimit: plan } = useSubscription()
const { sending, copied, copyInviteLink, sendInvites } = useTeamInvites()

const canInvite = computed(() => hasAccessToFeature("open-invite-modal"))
const seats = computed(() => Math.max(plan.value.people, members.value.length))
const emails = ref("")
const problem = ref("")
watch(emails, () => (problem.value = ""))

const members = computed(() =>
  (authStore.church?.users ?? []).filter(Boolean).map((user, index) => ({
    id: user._id,
    fullname: user.fullname,
    avatar: user.avatar,
    theme: user.theme,
    role: index === 0 ? "Admin" : "Member",
  }))
)
// People invited while this is open. They join the real list when they sign up.
const invited = ref<string[]>([])
// Listed first, so a new invite is in view however big the team is.
const everyone = computed(() => [
  ...invited.value.map((email) => ({
    id: email,
    fullname: email,
    avatar: undefined,
    theme: "#a855f7",
    role: "Invited",
  })),
  ...members.value,
])

const rows = ref<HTMLElement | null>(null)

const send = async () => {
  if (sending.value || !requireFeatureAccess("open-invite-modal")) return
  const submitted = emails.value
  const list = [...new Set(submitted.split(",").map((email) => email.trim()).filter(Boolean))]
  if (!list.length || list.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    problem.value = list.length > 1 ? "One of those doesn't look right" : "That doesn't look like an email"
    return
  }
  // The API gives counts for a partial send, without identifying recipients.
  if ((await sendInvites(list)) !== "sent") return
  const fresh = list.filter((email) => !invited.value.includes(email))
  invited.value = [...fresh, ...invited.value]
  if (emails.value === submitted) emails.value = ""
  await nextTick()
  if (motionReduced() || !fresh.length) return
  // Each new invite drops into the list.
  ;[...(rows.value?.children ?? [])].slice(0, fresh.length).forEach((row, index) =>
    row.animate(
      [
        { transform: "translateY(-16px)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 320, delay: index * 60, easing: EASE_OUT, fill: "backwards" }
    )
  )
}

const copy = () => {
  if (requireFeatureAccess("open-invite-modal")) copyInviteLink()
}
</script>
