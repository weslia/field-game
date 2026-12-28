import type { Coordinate, Zone } from './geo.ts'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const TEAM_ID_LENGTH = 8
export const TEAM_ID_ALPHABET = CODE_ALPHABET
export const JOIN_CODE_LENGTH = 6
export const JOIN_CODE_TTL_MS = 5 * 60 * 1000
export const MAX_TEAM_NAME_LENGTH = 20
export const MAX_NICKNAME_LENGTH = 16
export const MAX_MISSION_NAME_LENGTH = 40
export const MAX_MISSIONS = 100
export const MAX_AREA_POINTS = 200
export const MAX_TEAMS = 30
export const MAX_AGENTS = 300
export const DEFAULT_ARRIVAL_RADIUS = 15
export const MIN_ARRIVAL_RADIUS = 5
export const MAX_ARRIVAL_RADIUS = 200
/** 前往點的抵達半徑（公尺） */
export const WAYPOINT_RADIUS = 15

export const CLOSE_CODES = {
  /** 活動結束或隊伍解散 */
  ended: 4001,
  kicked: 4002,
  unauthorized: 4003,
  notFound: 4004,
  replaced: 4009,
  full: 4010,
  invalid: 4011,
  badJoinCode: 4012,
} as const

/** 主辦任務分配給哪些隊伍；'all' 包含之後才建立的隊伍 */
export type MissionTeams = 'all' | string[]

export type Mission = {
  id: string
  name: string
  position: Coordinate
  radius: number
  /** 指揮官建立的任務只屬於該隊；主辦建立的為 null */
  ownerTeamId: string | null
  /** 只對主辦任務有意義 */
  teams: MissionTeams
}

/** 匯出／匯入的活動檔：範圍與主辦任務 */
export type ActivityConfig = {
  area: Coordinate[]
  missions: Mission[]
}

export type MissionInput = Pick<Mission, 'id' | 'name' | 'position' | 'radius'> & {
  teams?: MissionTeams
}

export type TeamPermissions = {
  /** 可新增、編輯、刪除只屬於本隊的任務 */
  createMissions: boolean
  /** 可編輯、刪除分配給本隊的主辦任務（會影響所有共用的隊伍） */
  editShared: boolean
}

export type Assignment = {
  missionId: string | null
  waypoint: Coordinate | null
}

export type JoinCode = { code: string; expiresAt: number }

export type TeamSummary = {
  id: string
  name: string
  createdAt: number
  permissions: TeamPermissions
  joinCode: JoinCode | null
  /** 「全隊」指派的內容，之後加入的特工會套用 */
  defaults: Assignment
  commanderOnline: boolean
}

export type AgentSnapshot = Assignment & {
  id: string
  teamId: string
  nickname: string
  online: boolean
  position: Coordinate | null
  accuracy: number | null
  lastSeen: number | null
  zone: Zone
  waypointReachedAt: number | null
}

/** 特工曾經抵達某任務點的紀錄 */
export type Arrival = {
  agentId: string
  missionId: string
  at: number
}

export type CommanderState = {
  area: Coordinate[]
  /** 本隊看得到的任務 */
  missions: Mission[]
  team: TeamSummary
  agents: AgentSnapshot[]
  arrivals: Arrival[]
}

export type OrganizerState = {
  area: Coordinate[]
  missions: Mission[]
  teams: TeamSummary[]
  agents: AgentSnapshot[]
  arrivals: Arrival[]
}

/** 特工拿不到任何任務座標，只有前往點與目前任務名稱 */
export type AgentView = {
  teamName: string
  area: Coordinate[]
  waypoint: Coordinate | null
  waypointReached: boolean
  mission: { id: string; name: string; arrived: boolean } | null
}

export type AssignTargets = 'all' | string[]

export type ClientMessage =
  | { type: 'hello'; role: 'organizer'; key: string }
  | { type: 'hello'; role: 'commander'; teamId: string }
  | { type: 'hello'; role: 'agent'; token: string }
  | { type: 'hello'; role: 'agent'; joinCode: string; nickname: string }
  // 主辦與指揮官（權限由伺服器判斷）
  | { type: 'upsertMission'; mission: MissionInput }
  | { type: 'deleteMission'; missionId: string }
  | { type: 'kick'; agentId: string }
  // 主辦
  | { type: 'setArea'; area: Coordinate[] }
  | { type: 'setMissionTeams'; missionIds: string[]; teams: MissionTeams }
  | { type: 'setPermissions'; teamId: string; permissions: TeamPermissions }
  | { type: 'deleteTeam'; teamId: string }
  | { type: 'importConfig'; config: ActivityConfig }
  | { type: 'endActivity' }
  // 指揮官
  | {
      type: 'assign'
      agentIds: AssignTargets
      missionId?: string | null
      waypoint?: Coordinate | null
    }
  | { type: 'newJoinCode' }
  | { type: 'disbandTeam' }
  // 特工
  | { type: 'position'; position: Coordinate; accuracy: number }
  | { type: 'leave' }

export type ServerMessage =
  | { type: 'welcomeOrganizer'; serverTime: number; state: OrganizerState }
  | { type: 'organizerState'; serverTime: number; state: OrganizerState }
  | { type: 'welcomeCommander'; serverTime: number; state: CommanderState }
  | { type: 'commanderState'; serverTime: number; state: CommanderState }
  | { type: 'welcomeAgent'; agentId: string; token: string; nickname: string; view: AgentView }
  | { type: 'view'; view: AgentView }
  | { type: 'agent'; serverTime: number; agent: AgentSnapshot }
  | { type: 'agentRemoved'; agentId: string }
  | { type: 'arrival'; arrival: Arrival }
  | { type: 'waypointReached'; agentId: string; at: number }
  | { type: 'missionArrived'; missionId: string; name: string }

export function normalizeTeamId(input: string) {
  return input.replace(/\s/g, '').toUpperCase()
}

export function isTeamId(input: unknown): input is string {
  return (
    typeof input === 'string' &&
    input.length === TEAM_ID_LENGTH &&
    [...input].every((char) => TEAM_ID_ALPHABET.includes(char))
  )
}

export function normalizeJoinCode(input: string) {
  return input.replace(/\D/g, '').slice(0, JOIN_CODE_LENGTH)
}

export function isJoinCode(input: unknown): input is string {
  return typeof input === 'string' && new RegExp(`^\\d{${JOIN_CODE_LENGTH}}$`).test(input)
}

export function normalizeNickname(input: string) {
  return cleanText(input, MAX_NICKNAME_LENGTH)
}

export function normalizeTeamName(input: string) {
  return cleanText(input, MAX_TEAM_NAME_LENGTH)
}

/** 任務是否分配給（或屬於）某隊 */
export function isMissionVisible(mission: Mission, teamId: string) {
  if (mission.ownerTeamId !== null) return mission.ownerTeamId === teamId
  return mission.teams === 'all' || mission.teams.includes(teamId)
}

export function parseCoordinate(value: unknown): Coordinate | null {
  if (!isRecord(value)) return null
  const { lng, lat } = value
  if (!isFiniteInRange(lng, -180, 180) || !isFiniteInRange(lat, -90, 90)) return null
  return { lng, lat }
}

export function parseArea(value: unknown): Coordinate[] | null {
  if (!Array.isArray(value) || value.length > MAX_AREA_POINTS) return null
  // 範圍可以不設定，但設定了就必須是多邊形
  if (value.length > 0 && value.length < 3) return null

  const area: Coordinate[] = []
  for (const item of value) {
    const point = parseCoordinate(item)
    if (!point) return null
    area.push(point)
  }
  return area
}

/** 活動檔只包含主辦任務；匯入時一律視為主辦任務 */
export function parseConfig(value: unknown): ActivityConfig | null {
  if (!isRecord(value) || !Array.isArray(value.missions)) return null
  const area = parseArea(value.area)
  if (!area || value.missions.length > MAX_MISSIONS) return null

  const missions: Mission[] = []
  for (const item of value.missions) {
    const input = parseMissionInput(item)
    if (!input || missions.some((other) => other.id === input.id)) return null
    missions.push({ ...input, ownerTeamId: null, teams: input.teams ?? 'all' })
  }

  return { area, missions }
}

export function parseMissionInput(value: unknown): MissionInput | null {
  if (!isRecord(value)) return null
  const position = parseCoordinate(value.position)
  const { id, name, radius } = value
  if (!position || !isId(id) || typeof name !== 'string') return null
  if (!isFiniteInRange(radius, MIN_ARRIVAL_RADIUS, MAX_ARRIVAL_RADIUS)) return null
  const trimmed = cleanText(name, MAX_MISSION_NAME_LENGTH)
  if (!trimmed) return null

  const mission: MissionInput = { id, name: trimmed, position, radius }
  if (value.teams !== undefined) {
    const teams = parseMissionTeams(value.teams)
    if (!teams) return null
    mission.teams = teams
  }
  return mission
}

function parseMissionTeams(value: unknown): MissionTeams | null {
  if (value === 'all') return 'all'
  if (!Array.isArray(value) || value.length > MAX_TEAMS || !value.every(isTeamId)) return null
  return [...new Set(value)]
}

function parsePermissions(value: unknown): TeamPermissions | null {
  if (!isRecord(value)) return null
  const { createMissions, editShared } = value
  if (typeof createMissions !== 'boolean' || typeof editShared !== 'boolean') return null
  return { createMissions, editShared }
}

function parseIds(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max || !value.every(isId)) return null
  return [...new Set(value)]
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
    case 'hello':
      return parseHello(data)
    case 'upsertMission': {
      const mission = parseMissionInput(data.mission)
      return mission && { type: 'upsertMission', mission }
    }
    case 'deleteMission':
      return isId(data.missionId) ? { type: 'deleteMission', missionId: data.missionId } : null
    case 'kick':
      return isId(data.agentId) ? { type: 'kick', agentId: data.agentId } : null
    case 'setArea': {
      const area = parseArea(data.area)
      return area && { type: 'setArea', area }
    }
    case 'setMissionTeams': {
      const missionIds = parseIds(data.missionIds, MAX_MISSIONS)
      const teams = parseMissionTeams(data.teams)
      return missionIds && teams ? { type: 'setMissionTeams', missionIds, teams } : null
    }
    case 'setPermissions': {
      const permissions = parsePermissions(data.permissions)
      return permissions && isTeamId(data.teamId)
        ? { type: 'setPermissions', teamId: data.teamId, permissions }
        : null
    }
    case 'deleteTeam':
      return isTeamId(data.teamId) ? { type: 'deleteTeam', teamId: data.teamId } : null
    case 'importConfig': {
      const config = parseConfig(data.config)
      return config && { type: 'importConfig', config }
    }
    case 'endActivity':
      return { type: 'endActivity' }
    case 'assign':
      return parseAssign(data)
    case 'newJoinCode':
      return { type: 'newJoinCode' }
    case 'disbandTeam':
      return { type: 'disbandTeam' }
    case 'position': {
      const position = parseCoordinate(data.position)
      return position && isFiniteInRange(data.accuracy, 0, 100000)
        ? { type: 'position', position, accuracy: data.accuracy }
        : null
    }
    case 'leave':
      return { type: 'leave' }
    default:
      return null
  }
}

function parseHello(data: Record<string, unknown>): ClientMessage | null {
  if (data.role === 'organizer' && typeof data.key === 'string') {
    return { type: 'hello', role: 'organizer', key: data.key }
  }
  if (data.role === 'commander' && isTeamId(data.teamId)) {
    return { type: 'hello', role: 'commander', teamId: data.teamId }
  }
  if (data.role !== 'agent') return null

  if (typeof data.token === 'string' && data.token.length <= 64) {
    return { type: 'hello', role: 'agent', token: data.token }
  }
  if (isJoinCode(data.joinCode) && typeof data.nickname === 'string') {
    const nickname = normalizeNickname(data.nickname)
    return nickname ? { type: 'hello', role: 'agent', joinCode: data.joinCode, nickname } : null
  }
  return null
}

function parseAssign(data: Record<string, unknown>): ClientMessage | null {
  const agentIds = data.agentIds === 'all' ? 'all' : parseIds(data.agentIds, MAX_AGENTS)
  if (!agentIds) return null

  const message: Extract<ClientMessage, { type: 'assign' }> = { type: 'assign', agentIds }
  if (data.missionId !== undefined) {
    if (data.missionId !== null && !isId(data.missionId)) return null
    message.missionId = data.missionId
  }
  if (data.waypoint !== undefined) {
    const waypoint = data.waypoint === null ? null : parseCoordinate(data.waypoint)
    if (waypoint === null && data.waypoint !== null) return null
    message.waypoint = waypoint
  }
  return message.missionId === undefined && message.waypoint === undefined ? null : message
}

function cleanText(input: string, max: number) {
  return input.replace(/\p{Cc}/gu, '').trim().slice(0, max)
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
