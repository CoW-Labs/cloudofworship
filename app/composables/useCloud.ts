import { useAuthStore } from "~/store/auth"
import type {
  CloudKind,
  CloudSection,
  CloudSermon,
  CloudSermonDetail,
  CloudSummary,
  CloudUpload,
  CloudUploadKind,
} from "~/utils/cloudStorage"

interface UploadPage {
  items: CloudUpload[]
  total: number
  nextAfter: string | null
  /** Every type's count, whatever the filter. An older API doesn't send it. */
  counts?: Record<CloudUploadKind, number>
}

type UploadFilter = CloudUploadKind | "all"

/**
 * What the Cloud modal shows: storage, uploads and past sermons.
 *
 * Nothing here loads until the modal opens. What it loaded stays in memory, so
 * the next open shows it at once and refreshes behind it.
 */
export default function useCloud() {
  const authStore = useAuthStore()
  const { getStorageLimit } = useSubscription()

  const churchId = computed(() => authStore.user?.churchId)
  // Keyed by church, so signing into another one never shows the last one's.
  const key = (name: string) => `cloud-${name}-${churchId.value ?? "none"}`

  const summary = useState<CloudSummary | null>(key("summary"), () => null)
  // One list per filter, so going back to one shows it at once.
  const uploadLists = useState<Partial<Record<UploadFilter, UploadPage>>>(
    key("upload-lists"),
    () => ({})
  )
  const uploadKind = useState<CloudUploadKind | null>(key("upload-kind"), () => null)
  const uploadCounts = useState<UploadPage["counts"] | null>(key("upload-counts"), () => null)
  const fileRevision = useState(key("file-revision"), () => 0)
  const sermonRevision = useState(key("sermon-revision"), () => 0)
  const activeFilter = computed(() => uploadKind.value ?? "all")
  const shownUploads = computed(() => uploadLists.value[activeFilter.value])
  const sermons = useState<CloudSermon[] | null>(key("sermons"), () => null)
  const preachers = useState<string[]>(key("preachers"), () => [])
  const failed = useState<Partial<Record<CloudSection, boolean>>>(key("failed"), () => ({}))

  /** Before the split arrives (or with no internet), the last total we were told. */
  const usedBytes = computed(() => summary.value?.usedBytes ?? authStore.church?.storageUsed ?? 0)
  const limitBytes = computed(() => summary.value?.limitBytes ?? getStorageLimit() * 1024 * 1024)

  const request = async <T>(path: string, options: Record<string, any> = {}) => {
    const { data, error } = await useAPIFetch<T>(`/church/${churchId.value}${path}`, {
      key: `cloud-${path}-${Date.now()}`,
      ...options,
    })
    if (error.value || !data.value) throw error.value ?? new Error("No response")
    return data.value as T
  }

  const reportLoadFailure = (section: CloudSection, error: any) => {
    usePosthogCapture("CLOUD_LOAD_FAILED", {
      section,
      error: String(error?.statusCode ?? "network"),
    })
  }

  const load = async <T>(section: CloudSection, fetch: () => Promise<T>, apply: (data: T) => void) => {
    if (!churchId.value) return
    // A read that began before a change finished may still hold the old version.
    const changes = section === "sermons" ? sermonRevision : fileRevision
    const revision = changes.value
    const isCurrent = () => revision === changes.value
    try {
      const data = await fetch()
      if (!isCurrent()) return
      apply(data)
      failed.value = { ...failed.value, [section]: false }
    } catch (error) {
      if (!isCurrent()) return
      failed.value = { ...failed.value, [section]: true }
      reportLoadFailure(section, error)
    }
  }

  const setUsed = (bytes: number) => {
    // The navbar's little cloud and Settings read this one.
    if (authStore.church && authStore.church.storageUsed !== bytes) authStore.church.storageUsed = bytes
  }

  const loadSummary = () =>
    load("storage", () => request<CloudSummary>("/files/summary"), (result) => {
      summary.value = result
      setUsed(result.usedBytes)
    })

  /** The church changed plan: show its new limit now, then check it with the server. */
  const followPlan = () => {
    if (!summary.value) return
    summary.value = { ...summary.value, limitBytes: getStorageLimit() * 1024 * 1024 }
    void loadSummary()
  }

  const uploadsPath = (kind: CloudUploadKind | null, after?: string) => {
    const query = new URLSearchParams({ ...(kind && { kind }), ...(after && { after }) }).toString()
    return `/files/library${query ? `?${query}` : ""}`
  }

  /** A fresh first page, keeping the older pages already loaded below it. */
  const withLoadedPages = (page: UploadPage, list?: UploadPage): UploadPage => {
    const last = page.items.at(-1)
    if (!list || !last || !page.nextAfter) return page
    const at = list.items.findIndex((item) => item.id === last.id)
    const older = at < 0 ? [] : list.items.slice(at + 1)
    if (!older.length) return page
    return { ...page, items: [...page.items, ...older], nextAfter: list.nextAfter }
  }

  const loadUploads = (kind = uploadKind.value) =>
    load("uploads", () => request<UploadPage>(uploadsPath(kind)), (page) => {
      const name = kind ?? "all"
      uploadLists.value = { ...uploadLists.value, [name]: withLoadedPages(page, uploadLists.value[name]) }
      if (page.counts) uploadCounts.value = page.counts
    })

  const filterUploads = (kind: CloudUploadKind | null) => {
    if (kind === uploadKind.value) return
    uploadKind.value = kind
    failed.value = { ...failed.value, uploads: false }
    return loadUploads(kind)
  }

  const nextUploadsPage = computed(() => {
    const after = shownUploads.value?.nextAfter
    return after ? `${activeFilter.value}:${fileRevision.value}:${after}` : null
  })
  const pendingPages = new Set<string>()
  const pageFailures = ref<Partial<Record<UploadFilter, string>>>({})
  const moreUploadsFailed = computed(() =>
    !!nextUploadsPage.value && pageFailures.value[activeFilter.value] === nextUploadsPage.value
  )

  const loadMoreUploads = async () => {
    const kind = uploadKind.value
    const name = activeFilter.value
    const after = shownUploads.value?.nextAfter
    const pageKey = nextUploadsPage.value
    if (!churchId.value || !after || !pageKey || pendingPages.has(pageKey)) return
    const revision = fileRevision.value
    pendingPages.add(pageKey)
    delete pageFailures.value[name]
    try {
      const page = await request<UploadPage>(uploadsPath(kind, after))
      const list = uploadLists.value[name]
      if (revision !== fileRevision.value || list?.nextAfter !== after) return
      const have = new Set(list.items.map((item) => item.id))
      const items = [...list.items, ...page.items.filter((item) => !have.has(item.id))]
      uploadLists.value = { ...uploadLists.value, [name]: { ...page, items } }
    } catch (error) {
      if (revision !== fileRevision.value || uploadLists.value[name]?.nextAfter !== after) return
      pageFailures.value[name] = pageKey
      reportLoadFailure("uploads", error)
    } finally {
      pendingPages.delete(pageKey)
    }
  }

  /** Changes every list that holds an upload, whichever filter is showing. */
  const updateLists = (id: string, change: (list: UploadPage) => UploadPage) => {
    uploadLists.value = Object.fromEntries(
      Object.entries(uploadLists.value).map(([name, list]) => [
        name,
        list.items.some((item) => item.id === id) ? change(list) : list,
      ])
    )
  }

  const loadSermons = () =>
    load(
      "sermons",
      () => request<{ sermons: CloudSermon[]; preachers: string[] }>("/transcription/sermons"),
      (result) => {
        sermons.value = result.sermons
        preachers.value = result.preachers
      }
    )

  /** Starts Uploads unfiltered, and drops filtered lists that may now be stale. */
  const refresh = () => {
    uploadKind.value = null
    const { all } = uploadLists.value
    uploadLists.value = all ? { all } : {}
    return Promise.all([loadSummary(), loadUploads(), loadSermons()])
  }

  /**
   * Deletes one upload for good. The server refuses when it is still in use.
   * "gone" means someone else, or a try whose answer was lost, got there first.
   */
  const deleteUpload = async (
    item: CloudUpload
  ): Promise<{ freedBytes: number } | "gone" | "in-use" | "failed"> => {
    let deleted: { freedBytes: number } | null = null
    try {
      deleted = await request<{ freedBytes: number }>("/files/library/delete", {
        method: "POST",
        body: { ids: item.ids },
      })
    } catch (error: any) {
      const gone = error?.statusCode === 404 && error?.data?.message === "File not found"
      if (!gone) {
        const inUse = error?.data?.code === "FILE_IN_USE"
        usePosthogCapture("CLOUD_FILE_DELETE_FAILED", {
          fileType: item.kind,
          error: inUse ? "in-use" : String(error?.statusCode ?? "network"),
        })
        if (!inUse) return "failed"
        updateLists(item.id, (list) => ({
          ...list,
          items: list.items.map((row) =>
            row.id === item.id ? { ...row, inUse: true, slideCount: error.data.slideCount ?? 0 } : row
          ),
        }))
        return "in-use"
      }
    }
    // A read started before the delete finished can still contain the removed file.
    fileRevision.value++
    if (deleted) usePosthogCapture("CLOUD_FILE_DELETED", { fileType: item.kind })
    for (const name of ["all", item.kind] as const) {
      const list = uploadLists.value[name]
      if (list) {
        uploadLists.value[name] = {
          ...list,
          items: list.items.filter((row) => row.id !== item.id),
          total: Math.max(0, list.total - 1),
        }
      }
    }
    if (uploadCounts.value) {
      const left = Math.max(0, uploadCounts.value[item.kind] - 1)
      uploadCounts.value = { ...uploadCounts.value, [item.kind]: left }
    }
    const kind: CloudKind = item.kind === "presentation" ? "image" : item.kind
    // Already gone: how much it freed is the server's to say, in loadSummary below.
    if (deleted && summary.value) {
      const { byType } = summary.value
      summary.value = {
        ...summary.value,
        usedBytes: Math.max(0, summary.value.usedBytes - deleted.freedBytes),
        byType: { ...byType, [kind]: Math.max(0, byType[kind] - deleted.freedBytes) },
        fileCount: Math.max(0, summary.value.fileCount - item.ids.length),
      }
    }
    if (deleted) {
      setUsed(Math.max(0, summary.value?.usedBytes ?? (authStore.church?.storageUsed ?? 0) - deleted.freedBytes))
    }
    void loadSummary()
    // Replace any first page that was still loading when the delete invalidated it.
    if (!uploadLists.value.all) void loadUploads(null)
    if (uploadKind.value && !shownUploads.value) void loadUploads()
    return deleted ?? "gone"
  }

  const fetchSermon = (id: string) => request<CloudSermonDetail>(`/transcription/sermons/${id}`)

  /** Sends only what changed, so it can't undo a teammate's edit to the other tag. */
  const saveSermonTags = async (id: string, change: { title?: string; preacher?: string }) => {
    const saved = await request<{ title: string; preacher: string }>(`/transcription/sermons/${id}`, {
      method: "PATCH",
      queueOffline: false,
      body: change,
    })
    sermonRevision.value++
    sermons.value =
      sermons.value?.map((row) =>
        row.id === id ? { ...row, title: saved.title, preacher: saved.preacher } : row
      ) ?? null
    if (saved.preacher && !preachers.value.includes(saved.preacher)) {
      preachers.value = [...preachers.value, saved.preacher].sort()
    }
    return saved
  }

  return {
    summary,
    usedBytes,
    limitBytes,
    uploads: computed(() => shownUploads.value?.items ?? null),
    /** Every upload, whatever the filter. */
    allUploads: computed(() => uploadLists.value.all ?? null),
    uploadsTotal: computed(() => shownUploads.value?.total ?? 0),
    nextUploadsPage,
    moreUploadsFailed,
    uploadKind: readonly(uploadKind),
    uploadCounts: readonly(uploadCounts),
    filterUploads,
    clearUploadFilter: () => (uploadKind.value = null),
    sermons,
    preachers,
    failed,
    refresh,
    loadSummary,
    followPlan,
    loadUploads,
    loadMoreUploads,
    loadSermons,
    deleteUpload,
    fetchSermon,
    saveSermonTags,
  }
}
