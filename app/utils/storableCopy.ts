import { toRaw } from "vue"

/**
 * A plain copy of a value that IndexedDB will accept.
 *
 * IndexedDB refuses Vue proxies (DataCloneError), and `toRaw` only unwraps the
 * outside: `{ ...song }` still holds proxied `verses`. The first pass keeps
 * Blobs and Dates; the JSON pass reads through any proxy left inside.
 */
export const toStorableCopy = <T>(value: T): T => {
  const raw = toRaw(value)
  try {
    return structuredClone(raw)
  } catch {
    return JSON.parse(JSON.stringify(raw)) as T
  }
}
