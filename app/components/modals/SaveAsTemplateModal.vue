<template>
  <CowModal
    v-model="isOpen"
    :ui="{
      rounded: 'rounded-2xl',
      background: 'bg-transparent dark:bg-transparent',
      ring: '',
      shadow: 'shadow-none',
      width: 'w-[94vw] sm:max-w-[520px]',
      overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
    }"
  >
    <div
      class="rounded-2xl bg-white dark:bg-[#171d2b] border border-white/80 dark:border-[#202838] overflow-hidden"
    >
      <!-- HEADER -->
      <div class="flex items-center justify-between gap-3 px-5 py-4">
        <h2 class="font-semibold text-base truncate text-gray-900 dark:text-white">
          Save as template
        </h2>
        <button
          class="grid h-8 w-8 place-items-center rounded-lg leading-none transition-colors hover:bg-gray-100 dark:hover:bg-[#222938]"
          aria-label="Close"
          @click="isOpen = false"
        >
          <CloseIcon class="block h-4 w-4 text-gray-600 dark:text-[#a7afbd]" />
        </button>
      </div>

      <!-- A template keeps a slide's layout, so the slide needs free layout boxes. -->
      <div v-if="!design" class="px-5 pb-5">
        <div class="rounded-2xl bg-gray-50 dark:bg-[#1b212e] p-4 text-sm">
          <p class="font-medium text-gray-900 dark:text-white">
            Templates keep where the text sits, so this slide needs free layout
            first.
          </p>
          <p class="mt-1 text-gray-500 dark:text-[#9aa3b2]">
            Open the slide's editor, choose Free layout, place your text, then
            save it again.
          </p>
        </div>
        <div class="flex justify-end pt-5">
          <CowButton size="md" @click="isOpen = false">Got it</CowButton>
        </div>
      </div>

      <div v-else class="px-5 pb-5">
        <div
          class="rounded-2xl bg-gray-50 dark:bg-[#1b212e] p-3 sm:p-4 space-y-4"
        >
          <div class="overflow-hidden rounded-xl ring-1 ring-gray-200/70 dark:ring-white/10">
            <TemplatePreview :design="design" />
          </div>

          <CowInput v-model="name" label="Name" maxlength="60" />

          <div>
            <p class="mb-2 text-sm text-gray-400">Category</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="option in categories"
                :key="option"
                type="button"
                class="rounded-full px-3 py-1.5 text-sm font-medium capitalize transition-colors"
                :class="
                  category === option
                    ? 'bg-primary-500 text-white'
                    : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:ring-primary-500 dark:bg-[#222938] dark:text-[#a7afbd] dark:ring-transparent dark:hover:ring-primary-500'
                "
                :aria-pressed="category === option"
                @click="category = option"
              >
                {{ option }}
              </button>
            </div>
          </div>

          <label
            class="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-white dark:bg-[#171d2b] px-4 py-3"
          >
            <span class="text-sm">
              <span class="font-medium text-gray-900 dark:text-white">
                Keep this slide's words
              </span>
              <span class="block text-xs text-gray-500 dark:text-[#9aa3b2]">
                Off, so last week's notice stays in last week.
              </span>
            </span>
            <CowToggle v-model="keepText" label="Keep this slide's words" bare />
          </label>
        </div>

        <div class="mt-4 space-y-1.5 text-xs">
          <p
            v-if="slide && losesPicture(slide)"
            class="flex items-start gap-1.5 text-amber-700 dark:text-amber-400"
          >
            <UIcon name="i-lucide-image-off" class="mt-px h-3.5 w-3.5 shrink-0" />
            Your own background picture is not kept. The template uses a dark
            background.
          </p>
          <p class="flex items-start gap-1.5 text-gray-500 dark:text-[#9aa3b2]">
            <UIcon name="i-lucide-users" class="mt-px h-3.5 w-3.5 shrink-0" />
            Your whole church can use it from Slide Templates, under Mine.
          </p>
        </div>

        <div class="flex justify-end gap-2 pt-5">
          <CowButton variant="secondary" size="md" @click="isOpen = false">
            Cancel
          </CowButton>
          <CowButton
            size="md"
            :loading="saving"
            :disabled="!name.trim() || !category"
            @click="saveTemplate"
          >
            Save template
          </CowButton>
        </div>
      </div>
    </div>
  </CowModal>
</template>

<script setup lang="ts">
import type { Slide, TemplateCategory } from "~/types"
import { designFromSlide, losesPicture } from "~/utils/templates/apply"

const props = defineProps<{
  slide: Slide | null
  modelValue: boolean
}>()
const emit = defineEmits(["update:modelValue", "saved"])

const toast = useToast()
const { createTemplate } = useTemplates()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit("update:modelValue", value),
})

const categories: TemplateCategory[] = [
  "worship",
  "sermon",
  "announcement",
  "prayer",
  "general",
  "live",
]

const name = ref("")
const category = ref<TemplateCategory>("general")
const keepText = ref(false)
const saving = ref(false)

// What would be saved, drawn live so the church sees what it is keeping.
const design = computed(() =>
  props.slide ? designFromSlide(props.slide, { keepText: keepText.value }) : null
)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    name.value = props.slide?.name ?? ""
    category.value = "general"
    keepText.value = false
    usePosthogCapture("SAVE_AS_TEMPLATE_OPENED", {
      slideType: props.slide?.type,
      hasBoxes: !!design.value,
    })
  }
)

const saveTemplate = async () => {
  if (!design.value || saving.value) return
  saving.value = true
  try {
    await createTemplate({
      name: name.value.trim(),
      category: category.value,
      design: design.value,
    })
    usePosthogCapture("TEMPLATE_SAVED", {
      category: category.value,
      slideType: props.slide?.type,
      keptText: keepText.value,
      boxCount: design.value.boxes.length,
    })
    toast.add({ icon: "i-bx-check", title: "Template saved" })
    emit("saved")
    isOpen.value = false
  } catch (error) {
    usePosthogCapture("TEMPLATE_SAVE_FAILED", {
      error: error instanceof Error ? error.message : "unknown",
    })
    toast.add({
      icon: "i-bx-error",
      title: "Could not save the template",
      description: "Check your connection and try again.",
      color: "red",
    })
  } finally {
    saving.value = false
  }
}
</script>
