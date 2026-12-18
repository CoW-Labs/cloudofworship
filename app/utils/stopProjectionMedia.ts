// A desktop webview can outlive its window while native capture winds down.
// Release players synchronously, including outgoing slides still in a transition.
export function stopProjectionMedia(root: ParentNode) {
  for (const media of root.querySelectorAll<HTMLMediaElement>("video, audio")) {
    try {
      media.muted = true
      media.autoplay = false
      media.pause()
      media.srcObject = null
      media.removeAttribute("src")
      media.load()
    } catch (error) {
      // A broken player must not prevent the rest or the window from closing.
      console.warn("Could not release a projection player:", error)
    }
  }
  // Destroy the embedded browsing context even if the cross-origin player
  // hasn't loaded its messaging API yet or ignores pause commands.
  for (const player of root.querySelectorAll("iframe")) player.remove()
}
