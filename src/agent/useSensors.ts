import { useEffect, useState } from 'react'

import type { Coordinate } from '../../shared/geo.ts'

export type LocationFix = {
  position: Coordinate
  accuracy: number
  /** 移動中的行進方向，沒有電子羅盤時使用 */
  course: number | null
  receivedAt: number
}

type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number }

type OrientationPermission = {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

const MIN_COURSE_SPEED = 0.7
const MIN_HEADING_CHANGE = 2

/** iOS 只允許在點擊事件中要求方向感測權限 */
export async function requestOrientationPermission() {
  const api = window.DeviceOrientationEvent as unknown as OrientationPermission | undefined
  try {
    await api?.requestPermission?.()
  } catch {
    // 使用者拒絕時改用行進方向
  }
}

export function useLocation(active: boolean) {
  const [fix, setFix] = useState<LocationFix | null>(null)
  const [error, setError] = useState(
    'geolocation' in navigator ? '' : '這個瀏覽器不支援定位功能。',
  )

  useEffect(() => {
    if (!active || !('geolocation' in navigator)) return

    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const moving = coords.heading !== null && (coords.speed ?? 0) > MIN_COURSE_SPEED
        setError('')
        setFix((previous) => ({
          position: { lng: coords.longitude, lat: coords.latitude },
          accuracy: coords.accuracy,
          course: moving ? coords.heading : (previous?.course ?? null),
          receivedAt: Date.now(),
        }))
      },
      (failure) => {
        setError(
          failure.code === failure.PERMISSION_DENIED
            ? '定位權限被拒絕，請到瀏覽器設定允許定位後重新整理。'
            : '暫時收不到定位訊號，請移到空曠處。',
        )
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )

    return () => navigator.geolocation.clearWatch(watchId)
  }, [active])

  return { fix, error }
}

/** 手機頂端目前朝向的方位角；裝置沒有電子羅盤時為 null */
export function useCompassHeading(active: boolean) {
  const [heading, setHeading] = useState<number | null>(null)

  useEffect(() => {
    if (!active) return

    function handle(event: Event) {
      const { webkitCompassHeading, absolute, alpha } = event as OrientationEvent
      let value: number

      if (typeof webkitCompassHeading === 'number') {
        value = webkitCompassHeading
      } else if (absolute && alpha !== null) {
        value = 360 - alpha
      } else {
        return
      }

      const next = (value + (screen.orientation?.angle ?? 0) + 360) % 360
      setHeading((previous) => {
        const change = previous === null ? 360 : Math.abs(((next - previous + 540) % 360) - 180)
        return change < MIN_HEADING_CHANGE ? previous : next
      })
    }

    window.addEventListener('deviceorientationabsolute', handle)
    window.addEventListener('deviceorientation', handle)
    return () => {
      window.removeEventListener('deviceorientationabsolute', handle)
      window.removeEventListener('deviceorientation', handle)
    }
  }, [active])

  return heading
}

/** 遊戲中保持螢幕常亮，避免鎖屏後停止定位 */
export function useWakeLock(active: boolean) {
  const [supported] = useState(() => 'wakeLock' in navigator)

  useEffect(() => {
    if (!active || !supported) return

    let lock: WakeLockSentinel | null = null
    let stopped = false

    async function acquire() {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (stopped) await next.release()
        else lock = next
      } catch {
        // 省電模式可能拒絕
      }
    }

    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release()
    }
  }, [active, supported])

  return supported
}
