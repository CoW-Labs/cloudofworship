import type { CloudSection } from "~/utils/cloudStorage"

/**
 * When the Cloud button may speak up: the rules, and what this device
 * remembers about them.
 */
export type CloudNudgeKind = "intro" | "upload" | "storage" | "sermon"

interface CloudNudgeRecord {
  /** Cloud, or a section of it, that has been opened here. */
  opened: Partial<Record<CloudSection | "cloud", boolean>>
  seen: Partial<Record<CloudNudgeKind, boolean>>
  /** The last day anything was shown: one a day at most. */
  lastDay?: string
  storageAt?: number
}

const STORAGE_KEY = "cow_cloud_nudges"
const MONTH_MS = 30 * 86_400_000
export const CLOUD_ALMOST_FULL = 0.9

// Kept in memory too, so a browser that refuses storage still hears each once.
let record: CloudNudgeRecord | null = null

const read = (): CloudNudgeRecord => {
  if (record) return record
  try {
    record = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")
  } catch {
    record = null
  }
  record = { ...record, opened: record?.opened ?? {}, seen: record?.seen ?? {} }
  return record
}

const save = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  } catch {
    // Private mode or a full disk: the copy in memory will do.
  }
}

/** Never on a Sunday, and never twice in a day. */
export const isQuietCloudDay = (now = new Date()) =>
  now.getDay() === 0 || read().lastDay === now.toDateString()

/** Whether this one still has something to say. */
export const wantsCloudNudge = (kind: CloudNudgeKind, now = new Date()) => {
  const { opened, seen, storageAt } = read()
  if (kind === "storage") return !storageAt || now.getTime() - storageAt >= MONTH_MS
  if (seen[kind]) return false
  if (kind === "intro") return !opened.cloud
  return !opened[kind === "upload" ? "uploads" : "sermons"]
}

export const markCloudNudgeShown = (kind: CloudNudgeKind, now = new Date()) => {
  const current = read()
  current.seen[kind] = true
  current.lastDay = now.toDateString()
  if (kind === "storage") current.storageAt = now.getTime()
  save()
}

export const markCloudOpened = (section: CloudSection | "cloud" = "cloud") => {
  const current = read()
  current.opened.cloud = true
  current.opened[section] = true
  save()
}

/**
 * Goes up each time a person's own picture, video or slides reach the cloud.
 * A plain ref: uploads finish long after the component that began them.
 */
export const cloudUploadCount = ref(0)
export const noteCloudUpload = () => {
  cloudUploadCount.value++
}
