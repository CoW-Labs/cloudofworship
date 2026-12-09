<script setup lang="ts">
import useOpenSelah, { clearPendingSelah, rememberSelah } from "~/composables/useOpenSelah"

definePageMeta({ layout: "auth", authVariant: "centered" })
useHead({ title: "Selah · Cloud of Worship" })

const { open } = useOpenSelah()
const failure = ref<"missing" | "failed" | "signin" | null>(null)

async function openRecap() {
  failure.value = null
  const result = await open("selah_signin", { sameTab: true })
  if (result?.ok) return
  failure.value = result?.missing ? "missing" : result?.signIn ? "signin" : "failed"
}

onMounted(() => {
  clearPendingSelah()
  void openRecap()
})
</script>

<template>
  <main class="mx-auto flex min-h-[60dvh] max-w-md flex-col items-start justify-center gap-4 p-6">
    <h1 class="text-3xl font-bold">Selah</h1>
    <p v-if="!failure" role="status">Opening your year in review…</p>
    <p v-else-if="failure === 'missing'" role="status">Your church’s recap isn’t ready yet.</p>
    <p v-else-if="failure === 'signin'" role="status">Your session expired. Sign in again to see your recap.</p>
    <p v-else role="status">We couldn’t open your recap. Check your connection and try again.</p>
    <UButton v-if="failure === 'failed'" @click="openRecap">Try again</UButton>
    <UButton v-if="failure === 'signin'" to="/logout" @click="rememberSelah">Sign in again</UButton>
    <NuxtLink v-if="failure" to="/" class="underline">Go to Cloud of Worship</NuxtLink>
  </main>
</template>
