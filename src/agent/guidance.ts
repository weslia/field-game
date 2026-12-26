import {
  getBearingDegrees,
  getDistanceMeters,
  getProximityLevel,
  getReturnPoint,
  getZone,
  type Coordinate,
  type Zone,
} from '../../shared/geo.ts'
import type { AgentRoomView } from '../../shared/protocol.ts'

export type GuidanceMode = 'locating' | 'return' | 'arrived' | 'standby' | 'mission'

export type Guidance = {
  mode: GuidanceMode
  zone: Zone
  /** 指南針要指向的方位角；沒有目標時為 null */
  bearing: number | null
  /** 接近程度 1-5；不在任務中為 0。刻意不提供距離數字 */
  level: number
  missionId: string | null
}

export type Fix = { position: Coordinate; accuracy: number }

export const INITIAL_GUIDANCE: Guidance = {
  mode: 'locating',
  zone: 'inside',
  bearing: null,
  level: 0,
  missionId: null,
}

export function getGuidance(
  view: AgentRoomView | null,
  fix: Fix | null,
  previous: Guidance,
): Guidance {
  const missionId = view?.current?.id ?? null
  if (!view || !fix) return { ...INITIAL_GUIDANCE, missionId }

  const zone = getZone(fix.position, view.area, previous.zone, fix.accuracy)
  const base = { zone, missionId, bearing: null, level: 0 }

  // 安全優先：越界時不論任務狀態都先引導返回
  if (zone === 'outside') {
    const bearing = getBearingDegrees(fix.position, getReturnPoint(fix.position, view.area))
    return { ...base, mode: 'return', bearing }
  }
  if (!view.current) return { ...base, mode: 'standby' }
  if (view.arrived) return { ...base, mode: 'arrived', level: 5 }

  const sameMission = previous.mode === 'mission' && previous.missionId === missionId
  return {
    ...base,
    mode: 'mission',
    bearing: getBearingDegrees(fix.position, view.current.position),
    level: getProximityLevel(
      getDistanceMeters(fix.position, view.current.position),
      sameMission ? previous.level : undefined,
    ),
  }
}
