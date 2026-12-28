import {
  getBearingDegrees,
  getDistanceMeters,
  getProximityLevel,
  getReturnPoint,
  getZone,
  type Coordinate,
  type Zone,
} from '../../shared/geo.ts'
import type { AgentView } from '../../shared/protocol.ts'

export type GuidanceMode = 'locating' | 'return' | 'arrived' | 'standby' | 'guiding'

export type Guidance = {
  mode: GuidanceMode
  zone: Zone
  /** 指南針要指向的方位角；沒有目標時為 null */
  bearing: number | null
  /** 接近程度 1-5；沒有前往點時為 0。刻意不提供距離數字 */
  level: number
  /** 目前前往點的識別，換點時用來重設燈號與播放提示音 */
  target: string | null
}

export type Fix = { position: Coordinate; accuracy: number }

export const INITIAL_GUIDANCE: Guidance = {
  mode: 'locating',
  zone: 'inside',
  bearing: null,
  level: 0,
  target: null,
}

export function getGuidance(view: AgentView | null, fix: Fix | null, previous: Guidance): Guidance {
  const waypoint = view?.waypoint ?? null
  const target = waypoint ? `${waypoint.lng},${waypoint.lat}` : null
  if (!view || !fix) return { ...INITIAL_GUIDANCE, target }

  const zone = getZone(fix.position, view.area, previous.zone, fix.accuracy)
  const base = { zone, target, bearing: null, level: 0 }

  // 安全優先：越界時不論前往點狀態都先引導返回
  if (zone === 'outside') {
    const bearing = getBearingDegrees(fix.position, getReturnPoint(fix.position, view.area))
    return { ...base, mode: 'return', bearing }
  }
  if (!waypoint) return { ...base, mode: 'standby' }
  if (view.waypointReached) return { ...base, mode: 'arrived', level: 5 }

  const sameTarget = previous.mode === 'guiding' && previous.target === target
  return {
    ...base,
    mode: 'guiding',
    bearing: getBearingDegrees(fix.position, waypoint),
    level: getProximityLevel(
      getDistanceMeters(fix.position, waypoint),
      sameTarget ? previous.level : undefined,
    ),
  }
}
