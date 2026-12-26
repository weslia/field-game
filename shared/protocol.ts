import type { Coordinate, Zone } from './geo.ts'

export const ROOM_CODE_LENGTH = 6
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const MAX_NICKNAME_LENGTH = 16
export const MAX_MISSION_NAME_LENGTH = 40
export const MAX_MISSIONS = 100
export const MAX_AREA_POINTS = 200
export const MAX_AGENTS = 150
export const DEFAULT_ARRIVAL_RADIUS = 15
export const MIN_ARRIVAL_RADIUS = 5
export const MAX_ARRIVAL_RADIUS = 200

export const CLOSE_CODES = {
  ended: 4001,
  kicked: 4002,
  unauthorized: 4003,
  notFound: 4004,
  replaced: 4009,
  full: 4010,
  invalid: 4011,
} as const

export type Mission = {
  id: string
  name: string
  position: Coordinate
  radius: number
  /** 預留給分隊功能 */
  teamId?: string
}

export type ActivityConfig = {
  area: Coordinate[]
  missions: Mission[]
}

export type AgentSnapshot = {
  id: string
  nickname: string
  online: boolean
  position: Coordinate | null
  accuracy: number | null
  lastSeen: number | null
  zone: Zone
  /** null 代表跟隨全體任務 */
  overrideMissionId: string | null
  /** 預留給分隊功能 */
  teamId?: string
}

export type Arrival = {
  agentId: string
  missionId: string
  at: number
}

export type CommanderState = ActivityConfig & {
  globalMissionId: string | null
  agents: AgentSnapshot[]
  arrivals: Arrival[]
}

/** 特工只拿得到任務名稱，以及自己目前任務的座標 */
export type AgentRoomView = {
  area: Coordinate[]
  missions: { id: string; name: string; completed: boolean }[]
  current: Mission | null
  arrived: boolean
}

export type ClientMessage =
  | { type: 'hello'; role: 'commander'; key: string }
  | { type: 'hello'; role: 'agent'; nickname: string; token?: string }
  | { type: 'setConfig'; config: ActivityConfig }
  | { type: 'setGlobalMission'; missionId: string | null }
  | { type: 'assign'; agentId: string; missionId: string | null }
  | { type: 'kick'; agentId: string }
  | { type: 'endRoom' }
  | { type: 'position'; position: Coordinate; accuracy: number }
  | { type: 'leave' }

export type ServerMessage =
  | { type: 'welcomeCommander'; serverTime: number; state: CommanderState }
  | { type: 'welcomeAgent'; agentId: string; token: string; nickname: string; view: AgentRoomView }
  | { type: 'state'; serverTime: number; state: CommanderState }
  | { type: 'view'; view: AgentRoomView }
  | { type: 'agent'; serverTime: number; agent: AgentSnapshot }
  | { type: 'agentRemoved'; agentId: string }
  | { type: 'arrival'; arrival: Arrival }

export function normalizeRoomCode(input: string) {
  return input.trim().toUpperCase()
}

export function isRoomCode(input: string) {
  return (
    input.length === ROOM_CODE_LENGTH &&
    [...input].every((char) => ROOM_CODE_ALPHABET.includes(char))
  )
}

export function normalizeNickname(input: string) {
  return input.replace(/\p{Cc}/gu, '').trim().slice(0, MAX_NICKNAME_LENGTH)
}

export function parseCoordinate(value: unknown): Coordinate | null {
  if (!isRecord(value)) return null
  const { lng, lat } = value
  if (!isFiniteInRange(lng, -180, 180) || !isFiniteInRange(lat, -90, 90)) return null
  return { lng, lat }
}

export function parseConfig(value: unknown): ActivityConfig | null {
  if (!isRecord(value) || !Array.isArray(value.area) || !Array.isArray(value.missions)) return null
  if (value.area.length > MAX_AREA_POINTS || value.missions.length > MAX_MISSIONS) return null
  // 範圍可以不設定，但設定了就必須是多邊形
  if (value.area.length > 0 && value.area.length < 3) return null

  const area: Coordinate[] = []
  for (const item of value.area) {
    const point = parseCoordinate(item)
    if (!point) return null
    area.push(point)
  }

  const missions: Mission[] = []
  for (const item of value.missions) {
    const mission = parseMission(item)
    if (!mission || missions.some((other) => other.id === mission.id)) return null
    missions.push(mission)
  }

  return { area, missions }
}

function parseMission(value: unknown): Mission | null {
  if (!isRecord(value)) return null
  const position = parseCoordinate(value.position)
  const { id, name, radius } = value
  if (!position || !isId(id) || typeof name !== 'string') return null
  if (!isFiniteInRange(radius, MIN_ARRIVAL_RADIUS, MAX_ARRIVAL_RADIUS)) return null
  const trimmed = name.trim().slice(0, MAX_MISSION_NAME_LENGTH)
  if (!trimmed) return null
  return { id, name: trimmed, position, radius }
}

/** 驗證來自網路的訊息；格式不符回傳 null */
export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(data)) return null

  switch (data.type) {
    case 'hello': {
      if (data.role === 'commander' && typeof data.key === 'string') {
        return { type: 'hello', role: 'commander', key: data.key }
      }
      if (data.role === 'agent' && typeof data.nickname === 'string') {
        const nickname = normalizeNickname(data.nickname)
        if (!nickname) return null
        const token = typeof data.token === 'string' ? data.token : undefined
        return { type: 'hello', role: 'agent', nickname, token }
      }
      return null
    }
    case 'setConfig': {
      const config = parseConfig(data.config)
      return config && { type: 'setConfig', config }
    }
    case 'setGlobalMission':
      return isNullableId(data.missionId)
        ? { type: 'setGlobalMission', missionId: data.missionId }
        : null
    case 'assign':
      return isId(data.agentId) && isNullableId(data.missionId)
        ? { type: 'assign', agentId: data.agentId, missionId: data.missionId }
        : null
    case 'kick':
      return isId(data.agentId) ? { type: 'kick', agentId: data.agentId } : null
    case 'endRoom':
      return { type: 'endRoom' }
    case 'leave':
      return { type: 'leave' }
    case 'position': {
      const position = parseCoordinate(data.position)
      return position && isFiniteInRange(data.accuracy, 0, 100000)
        ? { type: 'position', position, accuracy: data.accuracy }
        : null
    }
    default:
      return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
}

function isNullableId(value: unknown): value is string | null {
  return value === null || isId(value)
}
