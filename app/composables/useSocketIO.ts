import { io, Socket } from "socket.io-client"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { useApiSync } from "~/composables/useGuestMode"
import { watch, onUnmounted, ref } from "vue"
import { getLiveSourceId } from "~/utils/socketSource"
import type { LivePayload, Slide, SlidePair } from "~/types"

interface SocketIOOptions {
  scheduleId: string
  maxRetries?: number
  baseRetryDelay?: number
  maxRetryDelay?: number
  connectionTimeout?: number
  onMessage?: (event: string, data: any) => void
  onConnected?: (data?: any) => void
  onDisconnected?: () => void
  onError?: (error: any) => void
  onMaxRetriesReached?: () => void
  onTierRestricted?: (data: TierRestriction) => void
  /**
   * Names this connection to the server. Only the public viewers set it — the
   * livestream ("livestream") and the stage display ("stagestream") — and it is
   * what scopes the Teams gate to those pages and puts them in rooms of their
   * own. The operator surfaces stay ungated on every plan. See the API's
   * socketio/index.
   */
  client?: "livestream" | "stagestream"
  onOnlineUsersChanged?: (users: OnlineUser[]) => void
  onUserJoined?: (user: OnlineUser) => void
  onUserLeft?: (userId: string, userName: string) => void
}

/**
 * The server refused to put this socket in the schedule room because the
 * schedule's church is not on Teams. The socket stays connected — it just never
 * receives anything — so this event is the only signal a listener gets.
 */
export interface TierRestriction {
  feature?: string
  plan?: string
  /** "quota" when a free church has used this month's livestream sessions. */
  reason?: "plan" | "quota"
  used?: number
  limit?: number
  message?: string
}

export interface OnlineUser {
  userId: string
  userName: string
  avatar: string
  scheduleId: string
  joinedAt: string
  theme: string
}

export interface SlideEditLock {
  slideId: string
  lockedBy: string
  lockedByName: string
}

// The single socket instance currently in use for the operator window.
// `nuxtApp.provide('socketio', ...)` is write-once (Nuxt defines `$socketio`
// as a non-writable getter), so a plain socket reference handed to consumers
// goes stale the moment the socket is recreated — which happens on every manual
// reconnect and every schedule switch. We instead provide a stable proxy that
// always forwards to whatever socket is live right now, so `nuxtApp.$socketio`
// never points at a dead socket.
let activeSocket: Socket | null = null

// Run on every connect of whichever socket is live. A listener added to a
// socket instance (including through the proxy) is dropped when `reconnect()`
// or a schedule switch replaces that socket, so code that must hear every
// reconnect subscribes here instead.
const connectListeners = new Set<() => void>()

export const onSocketConnected = (listener: () => void) => {
  connectListeners.add(listener)
  return () => {
    connectListeners.delete(listener)
  }
}

// One source per operator tab, stable through reconnects and page reloads.
// The server also binds ownership to one active socket, since duplicating a
// browser tab can copy its sessionStorage along with this id.
const liveSourceId = getLiveSourceId()

// Methods callers reach for on `$socketio`. Without a live socket the proxy has
// nothing to forward to, and returning `undefined` turned every one of these
// into a "x is not a function" TypeError. Callers overwhelmingly guard with
// `if (socket?.connected)` and then `await` something before emitting, so the
// socket can disappear (schedule switch, manual reconnect, unmount) between the
// guard and the call. Hand back a no-op instead of undefined so a dead socket
// drops the message — which is what the guard intended — rather than throwing.
const NO_SOCKET_METHODS = new Set([
  "emit",
  "emitWithAck",
  "send",
  "on",
  "once",
  "off",
  "removeListener",
  "removeAllListeners",
  "connect",
  "open",
  "disconnect",
  "close",
  "compress",
  "timeout",
])

const noop = () => undefined

const liveSocketProxy = new Proxy({} as Socket, {
  get(_target, prop) {
    if (!activeSocket) {
      // Keep the connection flags falsy so `if (socket?.connected)` guards
      // still short-circuit correctly when there is no socket at all.
      if (prop === "connected" || prop === "active") return false
      if (prop === "disconnected") return true
      return NO_SOCKET_METHODS.has(prop as string) ? noop : undefined
    }
    const value = (activeSocket as any)[prop]
    return typeof value === "function" ? value.bind(activeSocket) : value
  },
  set(_target, prop, value) {
    if (activeSocket) (activeSocket as any)[prop] = value
    return true
  },
})

export const useSocketIO = (options: SocketIOOptions) => {
  const {
    scheduleId,
    maxRetries = 30,
    baseRetryDelay = 1000,
    maxRetryDelay = 30000,
    connectionTimeout = 10000,
    onMessage,
    onConnected,
    onDisconnected,
    onError,
    onMaxRetriesReached,
    onTierRestricted,
    client,
    onOnlineUsersChanged,
    onUserJoined,
    onUserLeft,
  } = options

  const runtimeConfig = useRuntimeConfig()
  const online = useApiSync()
  const nuxtApp = useNuxtApp()
  const authStore = useAuthStore()
  const { getToken } = useAuthToken()

  let socket: Socket | null = null
  let retryCount = 0
  let reconnectTimer: NodeJS.Timeout | null = null
  let isIntentionallyClosed = false
  // One console error per outage, however many attempts it takes to return.
  let dropLogged = false

  // Connection state for reactivity
  const isConnectedRef = ref(false)
  const isReconnecting = ref(false)

  // Offline message queue
  const messageQueue: Array<{ event: string; data: any }> = []

  // Watch for online status changes
  const stopOnlineWatcher = watch(
    () => online.value,
    (isOnline, wasOnline) => {
      if (isOnline && !wasOnline) {
        // Coming back online
        isReconnecting.value = true

        // Give the network a moment to stabilize. A page that never managed
        // its first connection (opened offline) reconnects here too.
        setTimeout(() => {
          if (!isIntentionallyClosed) {
            if (!socket?.connected) {
              retryCount = 0 // Reset retry count for fresh reconnection
              reconnect()
            } else {
              flushMessageQueue()
              isReconnecting.value = false
            }
          }
        }, 500)
      } else if (!isOnline && wasOnline) {
        // Going offline
        isReconnecting.value = true
      }
    },
    { immediate: false }
  )

  /**
   * Reconnect the socket after network restoration
   */
  const reconnect = () => {
    if (isIntentionallyClosed) {
      isReconnecting.value = false
      return
    }

    // Close existing socket if any
    if (socket) {
      socket.io.removeAllListeners()
      socket.removeAllListeners()
      socket.disconnect()
      socket = null
    }

    // Reconnect
    connect()
  }

  // Browsers throttle and freeze hidden tabs, and Socket.IO's backoff can be
  // up to `maxRetryDelay` away. Coming back to the tab reconnects at once.
  const reconnectWhenVisible = () => {
    if (
      document.visibilityState !== 'visible' ||
      isIntentionallyClosed ||
      !online.value ||
      socket?.connected
    ) {
      return
    }
    retryCount = 0
    reconnect()
  }
  document.addEventListener('visibilitychange', reconnectWhenVisible)

  const getSocketUrl = () => {
    // For Socket.IO, we need just the origin (protocol + host + port)
    // BASE_URL might be something like "http://localhost:4500/api/v1"
    // We need to extract just "http://localhost:4500"
    let baseUrl = runtimeConfig.public.BASE_URL || 'http://localhost:4500'

    try {
      const url = new URL(baseUrl)
      // Return just the origin (protocol + host + port)
      return url.origin
    } catch (e) {
      // If URL parsing fails, try to extract origin manually
      // Remove any path after the domain/port
      const match = baseUrl.match(/^(https?:\/\/[^\/]+)/)
      if (match) {
        return match[1]
      }
      return baseUrl
    }
  }

  const getConnectionQuery = () => {
    const churchId = authStore.church?._id || ''
    const userId = authStore.user?._id || ''
    // Don't double-encode - Socket.IO handles encoding
    const userName = authStore.user?.fullname || 'Anonymous'
    const avatar = authStore.user?.avatar || ''
    const theme = authStore.user?.theme ? `#${authStore.user?.theme}` : '#6366f1'

    return {
      schedule_id: scheduleId,
      church_id: churchId,
      user_id: userId,
      user_name: userName,
      avatar,
      theme,
      ...(client ? { client } : {}),
    }
  }

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  const calculateRetryDelay = () => {
    // Exponential backoff with jitter
    const exponentialDelay = Math.min(
      baseRetryDelay * Math.pow(2, retryCount),
      maxRetryDelay
    )
    const jitter = Math.random() * 1000
    return exponentialDelay + jitter
  }

  /**
   * Flush queued messages when connection is restored
   */
  const flushMessageQueue = () => {
    while (messageQueue.length > 0 && socket?.connected) {
      const message = messageQueue.shift()
      if (message) {
        try {
          socket.emit(message.event, message.data)
        } catch (error) {
          console.error('Failed to send queued message:', error)
          messageQueue.unshift(message)
          break
        }
      }
    }
  }

  const connect = () => {
    if (isIntentionallyClosed) {
      return null
    }

    if (!online.value) {
      // The online watcher connects as soon as the browser is back.
      isReconnecting.value = true
      return null
    }

    if (socket?.connected) {
      return socket
    }

    try {
      clearTimers()

      socket = io(getSocketUrl(), {
        path: '/socket.io/',
        query: getConnectionQuery(),
        // Authentication belongs in Socket.IO's auth payload rather than the
        // URL query, where it would be logged by proxies and could be spoofed
        // by changing `user_id`. The server uses this token to authorize the
        // live-output host/request events against the selected schedule.
        // Read on every attempt, so a reconnect never presents a stale token
        // and lands as an anonymous viewer with no presence.
        auth: (cb) =>
          cb({
            token: getToken() || undefined,
            ...(!client ? { liveSourceId } : {}),
          }),
        // Start with polling first (more reliable behind proxies/load balancers)
        // then upgrade to websocket
        transports: ['polling', 'websocket'],
        upgrade: true,
        timeout: connectionTimeout,
        reconnection: true,
        // Never give up. A projector or livestream left running through a long
        // venue outage must come back by itself; with a cap it sat dead until
        // someone reloaded. `maxRetries` now only decides when to report it.
        reconnectionAttempts: Infinity,
        reconnectionDelay: baseRetryDelay,
        reconnectionDelayMax: maxRetryDelay,
        autoConnect: true,
        forceNew: true,
        // Increase timeouts for production environments with proxies
        rememberUpgrade: true,
      })

      // Point the shared proxy at the freshly-created socket and expose it once.
      activeSocket = socket
      if (!nuxtApp.$socketio) {
        nuxtApp.provide('socketio', liveSocketProxy)
      }

      // Connection events
      socket.on('connect', () => {
        retryCount = 0
        dropLogged = false
        isConnectedRef.value = true
        isReconnecting.value = false
        flushMessageQueue()
        connectListeners.forEach((listener) => {
          try {
            listener()
          } catch (error) {
            console.error('Socket connect listener failed:', error)
          }
        })
      })

      socket.on('connected', (data) => {
        isConnectedRef.value = true
        isReconnecting.value = false
        if (data?.onlineUsers) {
          onOnlineUsersChanged?.(data.onlineUsers)
        }
        onConnected?.(data)
      })

      socket.on('disconnect', (reason) => {
        isConnectedRef.value = false
        onDisconnected?.()

        if (!isIntentionallyClosed && reason !== 'io client disconnect') {
          // Will auto-reconnect via Socket.IO's built-in reconnection
          // or via our online watcher
          isReconnecting.value = true
        }
      })

      // Reconnection events belong to the Manager in Socket.IO v4; the socket
      // itself never emits them. A completed reconnect arrives as `connect`.
      socket.io.on('reconnect_attempt', () => {
        isReconnecting.value = true
      })

      socket.on('connect_error', (error: any) => {
        if (!dropLogged) {
          dropLogged = true
          console.error('Socket.IO connection error:', error?.message, {
            transport: socket?.io?.engine?.transport?.name,
            // Polling reports the HTTP status here; 0 means nothing answered.
            status:
              typeof error?.description === 'number'
                ? error.description
                : undefined,
          })
        }
        isConnectedRef.value = false
        onError?.(error)

        // Reported once; Socket.IO keeps retrying regardless.
        retryCount++
        if (retryCount === maxRetries) {
          onMaxRetriesReached?.()
        }
      })

      // User events - instant notifications
      socket.on('user-joined', (data) => {
        if (data?.onlineUsers) {
          onOnlineUsersChanged?.(data.onlineUsers)
        }
        onUserJoined?.({
          userId: data.userId,
          userName: data.userName,
          avatar: data.avatar,
          scheduleId: data.scheduleId,
          joinedAt: new Date().toISOString(),
          theme: data.theme,
        })
        onMessage?.('user-joined', data)
      })

      socket.on('user-left', (data) => {
        if (data?.onlineUsers) {
          onOnlineUsersChanged?.(data.onlineUsers)
        }
        onUserLeft?.(data.userId, data.userName)
        onMessage?.('user-left', data)
      })

      // Slide events
      socket.on('slide-created', (data) => {
        onMessage?.('slide-created', { action: 'slide-created', data })
      })

      socket.on('slide-updated', (data) => {
        onMessage?.('slide-updated', { action: 'slide-updated', data })
      })

      socket.on('slide-deleted', (data) => {
        onMessage?.('slide-deleted', { action: 'slide-deleted', data })
      })

      // How far a teammate's media upload has got, for a slide shared early.
      socket.on('slide-upload-progress', (data) => {
        onMessage?.('slide-upload-progress', { action: 'slide-upload-progress', data })
      })

      socket.on('slides-batch-created', (data) => {
        onMessage?.('slides-batch-created', { action: 'slides-batch-created', data })
      })

      socket.on('slides-batch-updated', (data) => {
        onMessage?.('slides-batch-updated', { action: 'slides-batch-updated', data })
      })

      socket.on('slides-batch-deleted', (data) => {
        onMessage?.('slides-batch-deleted', { action: 'slides-batch-deleted', data })
      })

      socket.on('slides-reordered', (data) => {
        onMessage?.('reorder-slides', { action: 'reorder-slides', data })
      })

      // Slide pair events
      socket.on('slide-pair-created', (data) => {
        onMessage?.('slide-pair-created', { action: 'slide-pair-created', data })
      })

      socket.on('slide-pair-updated', (data) => {
        onMessage?.('slide-pair-updated', { action: 'slide-pair-updated', data })
      })

      socket.on('slide-pair-deleted', (data) => {
        onMessage?.('slide-pair-deleted', { action: 'slide-pair-deleted', data })
      })

      // Slide locking events
      socket.on('slide-locked', (data) => {
        onMessage?.('slide-locked', { action: 'slide-locked', data })
      })

      socket.on('slide-unlocked', (data) => {
        onMessage?.('slide-unlocked', { action: 'slide-unlocked', data })
      })

      socket.on('slide-editing', (data) => {
        onMessage?.('slide-editing', { action: 'slide-editing', data })
      })

      socket.on('lock-granted', (data) => {
        onMessage?.('lock-granted', { action: 'lock-granted', data })
      })

      socket.on('lock-denied', (data) => {
        onMessage?.('lock-denied', { action: 'lock-denied', data })
      })

      // The schedule's church is not on Teams, so the server kept this socket
      // out of the room. It stays connected and simply never receives anything,
      // which would otherwise look identical to a service that has not started
      // — this event is what lets a listener tell the two apart.
      socket.on('tier-restricted', (data) => {
        onTierRestricted?.(data || {})
        onMessage?.('tier-restricted', { action: 'tier-restricted', data })
      })

      // Live slide feed — one-way, operator to the livestream viewers. This is
      // the only way /livestream/:code learns which slide is on screen.
      socket.on('live-slide', (data) => {
        onMessage?.('live-slide', { action: 'live-slide', data })
      })

      // Stage display feed. Viewers receive the owning console's worked-out
      // stage view; consoles are told how many viewers are watching, so they
      // only do that work while somebody is. See useStageStreamFeed.
      socket.on('stage-state', (data) => {
        onMessage?.('stage-state', { action: 'stage-state', data })
      })

      socket.on('stage-viewers', (data) => {
        onMessage?.('stage-viewers', { action: 'stage-viewers', data })
      })

      // Live output control — a phone driving the machine with the projector.
      // Hosts advertise themselves with `live-control-host`; controllers send
      // `live-control-request` addressed to exactly one host id. Neither is a
      // reply to the other, so there is no loop here. See useLiveOutputControl.
      socket.on('live-control-host', (data) => {
        onMessage?.('live-control-host', { action: 'live-control-host', data })
      })

      socket.on('live-control-request', (data) => {
        onMessage?.('live-control-request', { action: 'live-control-request', data })
      })

      // Camera sharing — a teammate's camera shown on this computer. These
      // carry only the WebRTC handshake; the video goes computer to computer.
      // See useCameraShare.
      socket.on('camera-share-announce', (data) => {
        onMessage?.('camera-share-announce', { action: 'camera-share-announce', data })
      })

      socket.on('camera-share-signal', (data) => {
        onMessage?.('camera-share-signal', { action: 'camera-share-signal', data })
      })

      socket.on('camera-share-left', (data) => {
        onMessage?.('camera-share-left', { action: 'camera-share-left', data })
      })

      // Alert and overlay events
      socket.on('add-alert', (data) => {
        onMessage?.('add-alert', { action: 'add-alert', data })
      })

      socket.on('remove-alert', (data) => {
        onMessage?.('remove-alert', { action: 'remove-alert', data })
      })

      socket.on('add-overlay', (data) => {
        onMessage?.('add-overlay', { action: 'add-overlay', data })
      })

      socket.on('remove-overlay', (data) => {
        onMessage?.('remove-overlay', { action: 'remove-overlay', data })
      })

      socket.on('show-slide-overlay', (data) => {
        onMessage?.('show-slide-overlay', { action: 'show-slide-overlay', data })
      })

      socket.on('remove-slide-overlay', (data) => {
        onMessage?.('remove-slide-overlay', { action: 'remove-slide-overlay', data })
      })

      // The overlays on screen, always the whole list.
      socket.on('live-overlays', (data) => {
        if (socket !== activeSocket || (data?.scheduleId && data.scheduleId !== scheduleId)) return
        onMessage?.('live-overlays', { action: 'live-overlays', data: { ...data, scheduleId } })
      })

      // Ping/pong
      socket.on('pong', () => {
        // Heartbeat received
      })

      socket.on('online-users', (data) => {
        if (data?.onlineUsers) {
          onOnlineUsersChanged?.(data.onlineUsers)
        }
      })

      return socket
    } catch (error) {
      console.error('Failed to create Socket.IO connection:', error)
      scheduleReconnect()
      return null
    }
  }

  const scheduleReconnect = () => {
    if (isIntentionallyClosed) return

    const delay = calculateRetryDelay()
    retryCount++

    // Reported once, then keep trying at the capped delay.
    if (retryCount === maxRetries) {
      console.error(`Still unable to connect after ${maxRetries} attempts.`)
      onMaxRetriesReached?.()
    }

    reconnectTimer = setTimeout(() => {
      if (online.value && !isIntentionallyClosed) {
        connect()
      } else if (!online.value) {
        scheduleReconnect()
      }
    }, delay)
  }

  const disconnect = () => {
    isIntentionallyClosed = true
    isConnectedRef.value = false
    isReconnecting.value = false
    clearTimers()
    stopOnlineWatcher() // Stop watching online status
    document.removeEventListener('visibilitychange', reconnectWhenVisible)

    if (socket) {
      socket.io.removeAllListeners()
      socket.removeAllListeners()
      socket.disconnect()
      if (activeSocket === socket) activeSocket = null
      socket = null
    }
  }

  const emit = (event: string, data: any) => {
    // Don't send or queue messages when offline
    if (!online.value) {
      console.warn('Device is offline. Message not sent.')
      return false
    }

    if (socket?.connected) {
      try {
        socket.emit(event, data)
        return true
      } catch (error) {
        console.error('Failed to emit event:', error)
        messageQueue.push({ event, data })
        return false
      }
    } else {
      console.warn('Socket.IO is not connected. Queueing message for later.')
      messageQueue.push({ event, data })
      return false
    }
  }

  /**
   * Send slide creation event
   */
  const sendSlideCreated = (slide: any) => {
    return emit('create-slide', slide)
  }

  /**
   * Send slide update event
   */
  const sendSlideUpdated = (slide: any) => {
    return emit('update-slide', slide)
  }

  /**
   * Send slide deletion event
   */
  const sendSlideDeleted = (slideId: string) => {
    return emit('delete-slide', { slideId })
  }

  /**
   * Broadcast what is on screen to livestream viewers: one slide, a slide
   * pair's members as an array, or null for blank.
   */
  const sendLiveSlide = (payload: LivePayload) => {
    // Viewers don't have the church's settings, so the verse number choice
    // travels with the slide.
    const verseNumbers = useAppStore().currentState.settings.bibleVerseNumbers !== false
    const mark = (slide: Slide) => ({ ...slide, verseNumbers })
    return emit(
      'live-slide',
      Array.isArray(payload) ? payload.map(mark) : payload && mark(payload)
    )
  }

  /**
   * Slide pair events. Senders tag `tabId` so their own echo is ignored.
   */
  const sendSlidePairCreated = (pair: SlidePair, tabId?: string) => {
    return emit('create-slide-pair', { pair, tabId })
  }

  const sendSlidePairUpdated = (pair: SlidePair, tabId?: string) => {
    return emit('update-slide-pair', { pair, tabId })
  }

  const sendSlidePairDeleted = (
    pair: Pick<SlidePair, 'id' | 'slideIds'>,
    tabId?: string
  ) => {
    return emit('delete-slide-pair', { pairId: pair.id, slideIds: pair.slideIds, tabId })
  }

  /**
   * Send the worked-out stage display to `/stagestream` viewers
   */
  const sendStageState = (state: unknown) => {
    return emit('stage-state', state)
  }

  /**
   * Send batch slides created event
   */
  const sendBatchSlidesCreated = (slides: any[]) => {
    return emit('batch-create-slides', { slides })
  }

  /**
   * Send batch slides updated event
   */
  const sendBatchSlidesUpdated = (slides: any[]) => {
    return emit('batch-update-slides', { slides })
  }

  /**
   * Send batch slides deleted event
   */
  const sendBatchSlidesDeleted = (slideIds: string[]) => {
    return emit('batch-delete-slides', { slideIds })
  }

  /**
   * Request a lock on a slide for editing
   */
  const lockSlide = (slideId: string) => {
    return emit('lock-slide', { slideId })
  }

  /**
   * Release a lock on a slide
   */
  const unlockSlide = (slideId: string) => {
    return emit('unlock-slide', { slideId })
  }

  /**
   * Refresh a lock on a slide
   */
  const refreshLock = (slideId: string) => {
    return emit('refresh-lock', { slideId })
  }

  /**
   * Send slide reorder event
   */
  const sendSlideReorder = (slideOrder: string[], tabId: string) => {
    return emit('reorder-slides', { slideOrder, tabId })
  }

  /**
   * Request online users
   */
  const getOnlineUsers = () => {
    return emit('get-online-users', {})
  }

  /**
   * Check if connected
   */
  const isConnected = () => {
    return socket?.connected || false
  }

  /**
   * Get the socket instance
   */
  const getSocket = () => {
    return socket
  }

  return {
    connect,
    disconnect,
    reconnect,
    emit,
    isConnected,
    getSocket,

    // Reactive state
    isConnectedRef,
    isReconnecting,
    online,

    // Slide operations
    sendSlideCreated,
    sendSlideUpdated,
    sendSlideDeleted,
    sendLiveSlide,
    sendSlidePairCreated,
    sendSlidePairUpdated,
    sendSlidePairDeleted,
    sendStageState,
    sendBatchSlidesCreated,
    sendBatchSlidesUpdated,
    sendBatchSlidesDeleted,
    sendSlideReorder,

    // Locking
    lockSlide,
    unlockSlide,
    refreshLock,

    // Users
    getOnlineUsers,
  }
}
