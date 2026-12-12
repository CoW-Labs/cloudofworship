import type { BackgroundThrottlingPolicy } from '@tauri-apps/api/window'
import { useAppStore } from '~/store/app'
import { WEBVIEW2_WINDOW_OPTIONS } from '~/utils/constants'

/**
 * Composable for managing multiple windows in Tauri
 * Handles creating and managing live output windows on multiple monitors
 */

export const useTauriWindows = () => {
  const { isTauri } = useTauri()
  const appStore = useAppStore()
  const liveWindowLabel = 'live-output'

  /**
   * Get all available monitors/displays
   */
  const getMonitors = async () => {
    if (!isTauri) {
      console.warn('Monitor detection only available in Tauri')
      return []
    }

    try {
      const { availableMonitors } = await import('@tauri-apps/api/window')
      return await availableMonitors()
    } catch (error) {
      console.error('Failed to get monitors:', error)
      return []
    }
  }

  /**
   * Check if live window is already open
   */
  const isLiveWindowOpen = async () => {
    if (!isTauri) return false

    try {
      const { getAllWebviewWindows } = await import('@tauri-apps/api/webviewWindow')
      const windows = await getAllWebviewWindows()
      return windows.some((w: any) => w.label === liveWindowLabel)
    } catch (error) {
      console.error('Failed to check live window:', error)
      return false
    }
  }

  /**
   * Get the live window instance if it exists
   */
  const getLiveWindow = async () => {
    if (!isTauri) return null

    try {
      const { getAllWebviewWindows } = await import('@tauri-apps/api/webviewWindow')
      const windows = await getAllWebviewWindows()
      return windows.find((w: any) => w.label === liveWindowLabel) || null
    } catch (error) {
      console.error('Failed to get live window:', error)
      return null
    }
  }

  /**
   * Close the live window
   */
  const closeLiveWindow = async () => {
    if (!isTauri) return

    try {
      const liveWindow = await getLiveWindow()
      if (liveWindow) {
        await liveWindow.close()
      }
    } catch (error) {
      console.error('Failed to close live window:', error)
    }
  }

  /**
   * Focus the live window
   */
  const focusLiveWindow = async () => {
    if (!isTauri) return

    try {
      const liveWindow = await getLiveWindow()
      if (liveWindow) {
        await liveWindow.setFocus()
      }
    } catch (error) {
      console.error('Failed to focus live window:', error)
    }
  }

  /**
   * Create a new live output window on the specified monitor
   */
  const createLiveWindow = async (monitorIndex?: number) => {
    if (!isTauri) {
      throw new Error('Live windows can only be created in Tauri')
    }

    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
      const monitors = await getMonitors()

      if (monitors.length === 0) {
        throw new Error('No monitors detected')
      }

      // Select target monitor
      const targetMonitor = monitors[monitorIndex || 0] || monitors[0]

      // Get fullscreen setting from store
      const isFullscreen = appStore.currentState.settings.liveWindowFullscreen ?? true

      // Monitors report physical pixels but window options are logical, so the
      // scale factor has to be divided out for HiDPI/scaled displays.
      const scale = targetMonitor.scaleFactor || 1

      // Create the window
      const liveWindow = new WebviewWindow(liveWindowLabel, {
        url: '/live',
        ...WEBVIEW2_WINDOW_OPTIONS,
        title: 'Cloud of Worship - Live Output',
        fullscreen: isFullscreen,
        alwaysOnTop: false,
        decorations: !isFullscreen, // Show decorations only when not fullscreen
        resizable: true,
        skipTaskbar: false,
        x: targetMonitor.position.x / scale,
        y: targetMonitor.position.y / scale,
        width: targetMonitor.size.width / scale,
        height: targetMonitor.size.height / scale,
        // Keep playing videos and animations at full speed while the window
        // sits on another desktop: the YouTube stream captures it (macOS 14+).
        backgroundThrottling: 'disabled' as BackgroundThrottlingPolicy,
      })

      return new Promise((resolve, reject) => {
        liveWindow.once('tauri://created', () => {
          console.log('Live window created successfully')
          // Only enforce fullscreen if the setting is enabled
          if (isFullscreen) {
            setTimeout(() => {
              liveWindow.setFullscreen(true).catch(console.error)
            }, 500)
          }
          resolve(liveWindow)
        })

        liveWindow.once('tauri://error', (error) => {
          console.error('Error creating live window:', error)
          reject(error)
        })
      })
    } catch (error) {
      console.error('Failed to create live window:', error)
      throw error
    }
  }

  /**
   * Toggle live window (open if closed, close if open)
   */
  const toggleLiveWindow = async (monitorIndex?: number) => {
    const isOpen = await isLiveWindowOpen()

    if (isOpen) {
      await closeLiveWindow()
    } else {
      await createLiveWindow(monitorIndex)
    }
  }

  return {
    getMonitors,
    isLiveWindowOpen,
    getLiveWindow,
    closeLiveWindow,
    focusLiveWindow,
    createLiveWindow,
    toggleLiveWindow,
    liveWindowLabel
  }
}
