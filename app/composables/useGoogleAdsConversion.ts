// Fires Google Ads conversions for the "Cloud of Worship" account. Only acts
// in production, matching the google-ads-tag plugin's load condition.
const GOOGLE_ADS_TAG_ID = "AW-18595666411"
const SIGNUP_CONVERSION_LABEL = "kkCpCIuXlsIdEOuzjaNF"
const PURCHASE_CONVERSION_LABEL = "9Hi3CPqRsb8dEOuzjaNF"

const isLocalHost = () =>
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"

export const useGoogleAdsConversion = () => {
  const trackSignupConversion = () => {
    if (typeof window === "undefined" || isLocalHost()) return

    window.gtag?.("event", "conversion", {
      send_to: `${GOOGLE_ADS_TAG_ID}/${SIGNUP_CONVERSION_LABEL}`,
    })
  }

  // `value` is in the main currency unit (49.99, not 4999). `transactionId`
  // lets Google drop a second report of the same payment.
  const trackPurchaseConversion = (opts: {
    value: number
    currency: string
    transactionId?: string
  }) => {
    if (typeof window === "undefined" || isLocalHost()) return

    window.gtag?.("event", "conversion", {
      send_to: `${GOOGLE_ADS_TAG_ID}/${PURCHASE_CONVERSION_LABEL}`,
      value: opts.value,
      currency: opts.currency,
      transaction_id: opts.transactionId || "",
    })
  }

  return { trackSignupConversion, trackPurchaseConversion }
}
