import type { Monitor } from '@tauri-apps/api/window'

export function desktopLiveWindowBounds(monitor: Monitor, fullscreen: boolean) {
  const scale = monitor.scaleFactor || 1
  if (fullscreen) {
    return {
      x: monitor.position.x / scale,
      y: monitor.position.y / scale,
      width: monitor.size.width / scale,
      height: monitor.size.height / scale,
    }
  }

  const { position, size } = monitor.workArea ?? monitor
  const availableWidth = size.width / scale
  const availableHeight = size.height / scale
  const width = Math.floor(Math.min(1280, availableWidth * 0.8, availableHeight * 0.8 * 16 / 9))
  const height = Math.floor(width * 9 / 16)

  return {
    x: position.x / scale + (availableWidth - width) / 2,
    y: position.y / scale + (availableHeight - height) / 2,
    width,
    height,
  }
}
