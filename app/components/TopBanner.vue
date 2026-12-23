<template>
  <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
    <div
      v-if="displayed"
      ref="band"
      class="z-[1] shrink-0"
      :class="floating ? 'absolute inset-x-0 top-0' : 'relative'"
      :inert="exiting"
    >
      <TopBannerBand
        v-bind="bandProps(displayed)"
        @action="activate"
        @dismiss="dismiss"
      />
      <div
        v-if="outgoing"
        ref="oldBand"
        class="absolute inset-0 overflow-hidden"
        inert
        aria-hidden="true"
      >
        <TopBannerBand v-bind="bandProps(outgoing)" />
      </div>
    </div>
    <div ref="page" class="app-page min-h-0 flex-1 overflow-hidden">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"
import { PROMO_QUICK_ACTIONS, appWideActions, desktopOnlyActions, quickActionsArr } from "~/utils/constants"
import type { FeatureFlagKey } from "~/composables/useFeatureFlags"
import { needsManualRenewal } from "~/utils/billing"
import type { ActivePromo } from "~/composables/useActivePromo"

const props = defineProps<{ hidden?: boolean }>()
type Banner = { daysLeft: number } | { promo: ActivePromo }

const auth = useAuthStore()
const route = useRoute()
const { promo, dismissPromo } = useActivePromo()
const { openFeatureOrUpgrade } = useSubscription()
const { checkFlag } = useFeatureFlags()
const { isTauri } = useTauri()

// The same rules the Quick Actions list uses to hide an action, so a promo
// can't open something this church or device can't see.
const canOpenQuickAction = (id: string) => {
  if (!PROMO_QUICK_ACTIONS.includes(id)) return false
  const item = quickActionsArr.find(entry => entry.action === id)
  if (item?.featureFlag && !checkFlag(item.featureFlag as FeatureFlagKey)) return false
  if (route.name === "mobile" && desktopOnlyActions.includes(id)) return false
  if (id === appWideActions.importEasyWorshipData && !isTauri) return false
  return true
}
const dismissedRenewal = ref(false)
const daysUntilExpiry = computed(() => {
  const details = auth.subscriptionDetails
  const active = details?.activeSubscription
  if (details?.subscriptionPlan !== "teams" || !active?.expiresAt || !needsManualRenewal(active)) return null
  const days = Math.ceil((new Date(active.expiresAt).getTime() - Date.now()) / 86400000)
  return days >= 0 && days <= 7 ? days : null
})

const desired = computed<Banner | null>(() => {
  if (props.hidden) return null
  if (!dismissedRenewal.value && daysUntilExpiry.value !== null) return { daysLeft: daysUntilExpiry.value }
  return promo.value ? { promo: promo.value } : null
})

const bandProps = (banner: Banner) => "promo" in banner
  ? { message: banner.promo.message, ctaLabel: banner.promo.ctaLabel, quiet: banner.promo.style === "quiet" }
  : { daysLeft: banner.daysLeft }

const analytics = (item: ActivePromo) => ({ promoId: item._id, targeted: item.targeted })
const shown = new Set<string>()
const trackShown = (banner: Banner | null) => {
  if (!banner || !("promo" in banner) || shown.has(banner.promo._id)) return
  shown.add(banner.promo._id)
  usePosthogCapture("PROMO_BANNER_SHOWN", analytics(banner.promo))
}

const activate = () => {
  const banner = displayed.value
  if (!banner) return
  if ("daysLeft" in banner) {
    useGlobalEmit(appWideActions.showUpgradeModal, { renew: true })
    return
  }

  const { action } = banner.promo
  usePosthogCapture("PROMO_BANNER_CLICKED", { ...analytics(banner.promo), actionType: action.type })
  switch (action.type) {
    case "external":
      if (/^https?:\/\//i.test(action.target)) void useOpenExternal(action.target)
      break
    case "settings": {
      const section = quickActionsArr.find(item => item.action === appWideActions.openSettings && item.actionArg === action.target)
      useGlobalEmit(appWideActions.openSettings, section?.actionArg)
      break
    }
    case "upgrade":
      useGlobalEmit(appWideActions.showUpgradeModal)
      break
    case "quickAction": {
      if (!canOpenQuickAction(action.target) || !openFeatureOrUpgrade(action.target)) break
      // The Bible and hymn pickers use the same empty values as their action cards.
      const payload = action.target === appWideActions.newHymn ? "undefined" : ""
      if (route.name === "mobile") {
        useGlobalEmit(appWideActions.openQuickActionPanel, { action: action.target, payload })
      } else {
        useGlobalEmit(action.target, payload)
      }
      break
    }
  }
}

const dismiss = () => {
  const banner = displayed.value
  if (!banner) return
  if ("daysLeft" in banner) {
    if (dismissedRenewal.value) return
    dismissedRenewal.value = true
    usePosthogCapture("SUBSCRIPTION_EXPIRY_BANNER_DISMISSED", { daysLeft: banner.daysLeft })
  } else if (promo.value?._id === banner.promo._id) {
    dismissPromo(banner.promo._id)
    usePosthogCapture("PROMO_BANNER_DISMISSED", analytics(banner.promo))
  }
}

const displayed = shallowRef<Banner | null>(null)
const outgoing = shallowRef<Banner | null>(null)
const floating = ref(false)
const exiting = ref(false)
const band = ref<HTMLElement>()
const oldBand = ref<HTMLElement>()
const page = ref<HTMLElement>()
const animations = new Set<Animation>()
const keyOf = (item: Banner | null) => item && ("promo" in item ? item.promo._id : "renewal")
let transitioning = false
let disposed = false
// A mobile tab hides the chrome and gives it back as the person moves around.
// The banner was already on screen before, so it returns without sliding in.
let returningFromHidden = false
watch(() => props.hidden, (hidden, wasHidden) => {
  if (wasHidden && !hidden) returningFromHidden = true
}, { flush: "sync" })

const skipMotion = () => props.hidden || returningFromHidden ||
  document.documentElement.classList.contains("cow-reduce-effects") ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
  !page.value?.animate

const play = async (frames: [HTMLElement, Keyframe[]][]) => {
  const playing = frames.map(([element, keyframes]) => {
    const animation = element.animate(keyframes, {
      duration: 200, easing: "cubic-bezier(.2,.7,.2,1)", fill: "both",
    })
    animations.add(animation)
    return animation
  })
  await Promise.allSettled(playing.map(animation => animation.finished))
}

const clearAnimations = () => {
  animations.forEach(animation => animation.cancel())
  animations.clear()
}

const slide = (from: number, to: number, fade?: [number, number]) => [
  { transform: `translateY(${from}px)`, ...(fade && { opacity: fade[0] }) },
  { transform: `translateY(${to}px)`, ...(fade && { opacity: fade[1] }) },
]

const updateBanner = async () => {
  if (transitioning) return
  transitioning = true
  try {
    while (!disposed && displayed.value !== desired.value) {
      const next = desired.value
      const previous = displayed.value
      const instant = skipMotion()
      returningFromHidden = false
      if (instant || keyOf(next) === keyOf(previous)) {
        displayed.value = next
        trackShown(next)
        continue
      }

      if (next && previous) {
        // Swap in flow once. Fade the outgoing band over its replacement.
        outgoing.value = previous
        displayed.value = next
        await nextTick()
        if (disposed) return
        trackShown(next)
        if (oldBand.value) await play([[oldBand.value, [{ opacity: 1 }, { opacity: 0 }]]])
      } else {
        // During a slide the band overlays a full-height page. Exiting releases
        // its space up front. Entering reserves space at the end.
        const heightBeforeExit = next ? 0 : band.value?.offsetHeight ?? 0
        displayed.value = next ?? previous
        floating.value = true
        exiting.value = !next
        await nextTick()
        if (disposed) return
        if (band.value && page.value) {
          const height = next ? band.value.offsetHeight : heightBeforeExit
          trackShown(next)
          await play([
            [band.value, next ? slide(-height, 0, [0, 1]) : slide(0, -height, [1, 0])],
            [page.value, next ? slide(0, height) : slide(height, 0)],
          ])
        }
      }

      floating.value = false
      exiting.value = false
      outgoing.value = null
      displayed.value = next
      await nextTick()
      clearAnimations()
    }
  } finally {
    transitioning = false
  }
}

onMounted(() => watch(desired, updateBanner, { immediate: true }))
onBeforeUnmount(() => {
  disposed = true
  clearAnimations()
})
</script>
