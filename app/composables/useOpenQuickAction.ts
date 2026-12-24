import type { FeatureFlagKey } from "~/composables/useFeatureFlags"
import { PROMO_QUICK_ACTIONS, appWideActions, desktopOnlyActions, quickActionsArr } from "~/utils/constants"

/**
 * Opens a quick action from outside the Quick Actions list (the promo banner,
 * the What's new panel), under the same rules the list itself uses.
 */
export const useOpenQuickAction = () => {
  const route = useRoute()
  const { openFeatureOrUpgrade } = useSubscription()
  const { checkFlag } = useFeatureFlags()
  const { isTauri } = useTauri()

  // The same rules the Quick Actions list uses to hide an action, so a link
  // can't open something this church or device can't see.
  const canOpenQuickAction = (id: string) => {
    if (!PROMO_QUICK_ACTIONS.includes(id)) return false
    const item = quickActionsArr.find(entry => entry.action === id)
    if (item?.featureFlag && !checkFlag(item.featureFlag as FeatureFlagKey)) return false
    if (route.name === "mobile" && desktopOnlyActions.includes(id)) return false
    if (id === appWideActions.importEasyWorshipData && !isTauri) return false
    return true
  }

  const openQuickAction = (id: string) => {
    if (!canOpenQuickAction(id) || !openFeatureOrUpgrade(id)) return
    // The Bible and hymn pickers use the same empty values as their action cards.
    const payload = id === appWideActions.newHymn ? "undefined" : ""
    if (route.name === "mobile") {
      useGlobalEmit(appWideActions.openQuickActionPanel, { action: id, payload })
    } else {
      useGlobalEmit(id, payload)
    }
  }

  return { canOpenQuickAction, openQuickAction }
}
