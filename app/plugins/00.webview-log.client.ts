/**
 * Desktop only: copies this window's errors and warnings into the app's log
 * file (Library/Logs on macOS), so a window that failed on a Sunday can be
 * diagnosed afterwards. Registered first, so a plugin that fails at startup is
 * caught too. Message text only: no slide contents are logged on purpose.
 */
export default defineNuxtPlugin(() => {
  const internals = (window as any).__TAURI_INTERNALS__
  if (!internals?.invoke) return

  let sent = 0
  const MAX_PER_MINUTE = 60
  setInterval(() => (sent = 0), 60_000)

  const describe = (value: unknown): string => {
    if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack ?? ""}`
    if (typeof value === "string") return value
    try {
      return JSON.stringify(value)?.slice(0, 300) ?? String(value)
    } catch {
      return String(value)
    }
  }

  const forward = (level: "error" | "warn", parts: unknown[]) => {
    if (sent++ >= MAX_PER_MINUTE) return
    const message = `${location.pathname} ${parts.map(describe).join(" ")}`
    internals.invoke("frontend_log", { level, message }).catch(() => {})
  }

  for (const level of ["error", "warn"] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      forward(level, args)
    }
  }
  window.addEventListener("error", (event) =>
    forward("error", ["Uncaught", event.error ?? event.message])
  )
  window.addEventListener("unhandledrejection", (event) =>
    forward("error", ["Unhandled rejection", event.reason])
  )
  forward("warn", ["window started"])
})
