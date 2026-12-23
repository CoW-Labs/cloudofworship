import { useAuthStore } from "~/store/auth"

export type ProfileField = {
  key: string
  scope: "church" | "personal"
  done: boolean
}

/**
 * How much of the extended profile this person has answered. Personal fields
 * count for everyone. Church fields count only for admins, because members
 * can't save them and so must never be left with a dot they can't clear.
 * "Prefer not to say" is an answer. The phone number counts for everyone too.
 */
export default function useProfileCompletion() {
  const authStore = useAuthStore()

  const fields = computed<ProfileField[]>(() => {
    const user = authStore.user
    const church = authStore.church
    if (!user) return []

    const list: ProfileField[] = [
      { key: "roleInChurch", scope: "personal", done: !!user.roleInChurch },
      { key: "phone", scope: "personal", done: !!user.phone },
    ]

    const isAdmin = ["admin", "superadmin"].includes(user.role)
    // The church loads after the user; without it we can't say what is missing.
    if (isAdmin && church) {
      list.push(
        { key: "country", scope: "church", done: !!church.country },
        { key: "sizeBand", scope: "church", done: !!church.sizeBand },
        { key: "denomination", scope: "church", done: !!church.denomination },
        { key: "teamSize", scope: "church", done: !!church.teamSize },
        { key: "gear", scope: "church", done: !!church.gear?.length }
      )
    }
    return list
  })

  const total = computed(() => fields.value.length)
  const done = computed(() => fields.value.filter((f) => f.done).length)
  const isComplete = computed(() => total.value === 0 || done.value === total.value)

  return { fields, total, done, isComplete }
}
