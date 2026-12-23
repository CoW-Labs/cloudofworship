/**
 * Offers a link through the phone's own share sheet, so it goes straight to
 * WhatsApp instead of by way of the clipboard. Touch devices only: on a laptop
 * copying is quicker than a share dialog.
 *
 * `unavailable` means the caller should copy instead.
 */
export const canShareLinks = () =>
  typeof navigator !== "undefined" &&
  typeof navigator.share === "function" &&
  !!window.matchMedia?.("(pointer: coarse)").matches

export const shareLink = async (
  title: string,
  url: string
): Promise<"shared" | "cancelled" | "unavailable"> => {
  if (!canShareLinks()) return "unavailable"
  try {
    await navigator.share({ title, url })
    return "shared"
  } catch (error) {
    return (error as { name?: string })?.name === "AbortError" ? "cancelled" : "unavailable"
  }
}
