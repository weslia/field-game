import { DurableObject } from 'cloudflare:workers'

import {
  ARRIVAL_DWELL_MS,
  ARRIVAL_MAX_ACCURACY_METERS,
  getDistanceMeters,
  getZone,
  type Coordinate,
  type Zone,
} from '../shared/geo.ts'
import {
  CLOSE_CODES,
  isMissionVisible,
  JOIN_CODE_LENGTH,
  JOIN_CODE_TTL_MS,
  MAX_AGENTS,
  MAX_MISSIONS,
  MAX_TEAMS,
  parseClientMessage,
  TEAM_ID_ALPHABET,
  TEAM_ID_LENGTH,
  WAYPOINT_RADIUS,
  type ActivityConfig,
  type AgentSnapshot,
  type AgentView,
  type Arrival,
  type Assignment,
  type ClientMessage,
  type CommanderState,
  type JoinCode,
  type Mission,
  type MissionInput,
  type MissionTeams,
  type OrganizerState,
  type ServerMessage,
  type TeamPermissions,
  type TeamSummary,
} from '../shared/protocol.ts'
import { randomCode, randomToken, sha256 } from './crypto.ts'

/** 整個網站只有一場活動，對應單一 Durable Object */
export const GAME_NAME = 'main'
export const GAME_TTL_MS = 24 * 60 * 60 * 1000
const MAX_MESSAGE_LENGTH = 64 * 1024
// 正常客戶端連上後立即表明身分；遲遲不表明的連線不能佔住名額
const PENDING_TIMEOUT_MS = 10000
const MAX_PENDING = 50
/** WebSocket 標準的「稍後再試」，客戶端會自動重連 */
const TRY_AGAIN_LATER = 1013
// storage.put / delete 一次最多 128 個 key
const STORAGE_BATCH = 128

type TeamRecord = {
  id: string
  name: string
  createdAt: number
  permissions: TeamPermissions
  joinCode: JoinCode | null
  defaults: Assignment
}

type AgentRecord = Assignment & {
  id: string
  teamId: string
  nickname: string
  tokenHash: string
  position: Coordinate | null
  accuracy: number | null
  lastSeen: number | null
  zone: Zone
  waypointReachedAt: number | null
  // 連續停留超過一段時間才算抵達，避免 GPS 飄移誤判
  waypointSince: number | null
  missionSince: Record<string, number>
}

// 每條連線的身分；特工的位置一併放在這裡，Durable Object 休眠後仍可還原
type Attachment =
  | { role: 'pending'; at: number }
  | { role: 'closed' }
  | { role: 'organizer' }
  | { role: 'commander'; teamId: string }
  | { role: 'agent'; agent: AgentRecord }

type Hello = Extract<ClientMessage, { type: 'hello' }>
type Assign = Extract<ClientMessage, { type: 'assign' }>

export class Game extends DurableObject<Env> {
  private config: ActivityConfig = { area: [], missions: [] }
  private teams = new Map<string, TeamRecord>()
  private agents = new Map<string, AgentRecord>()
  private arrivals: Arrival[] = []
  private lastActivity = 0
  // 連線索引，休眠喚醒後由附件重建
  private organizerSockets = new Set<WebSocket>()
  private commanderSockets = new Map<string, WebSocket>()
  private agentSockets = new Map<string, WebSocket>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.blockConcurrencyWhile(() => this.load())
  }

  private async load() {
    const storage = this.ctx.storage
    this.config = (await storage.get<ActivityConfig>('config')) ?? this.config
    this.arrivals = (await storage.get<Arrival[]>('arrivals')) ?? []
    this.lastActivity = (await storage.get<number>('lastActivity')) ?? 0

    for (const team of (await storage.list<TeamRecord>({ prefix: 'team:' })).values()) {
      this.teams.set(team.id, team)
    }
    for (const agent of (await storage.list<AgentRecord>({ prefix: 'agent:' })).values()) {
      this.agents.set(agent.id, agent)
    }
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = getAttachment(ws)
      // 連線中的特工，附件裡的資料比儲存的新
      if (attachment.role === 'agent') this.agents.set(attachment.agent.id, attachment.agent)
      this.index(ws, attachment)
    }
  }

  async createTeam(name: string) {
    if (this.teams.size >= MAX_TEAMS) return null

    let id = randomCode(TEAM_ID_ALPHABET, TEAM_ID_LENGTH)
    while (this.teams.has(id)) id = randomCode(TEAM_ID_ALPHABET, TEAM_ID_LENGTH)

    const team: TeamRecord = {
      id,
      name,
      createdAt: Date.now(),
      permissions: { createMissions: false, editShared: false },
      joinCode: null,
      defaults: { missionId: null, waypoint: null },
    }
    this.teams.set(id, team)
    await this.saveTeam(team)
    await this.touch()
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + GAME_TTL_MS)
    }
    this.broadcastOrganizers()
    return id
  }

  /** 加入碼有效時回傳隊名 */
  findJoinCode(code: string) {
    return this.teamByJoinCode(code)?.name ?? null
  }

  async fetch() {
    const now = Date.now()
    let pending = 0
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = getAttachment(ws)
      if (attachment.role !== 'pending') continue
      if (now - attachment.at > PENDING_TIMEOUT_MS) this.close(ws, CLOSE_CODES.unauthorized)
      else pending++
    }

    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ role: 'pending', at: now } satisfies Attachment)

    if (pending >= MAX_PENDING) {
      this.close(server, TRY_AGAIN_LATER)
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const attachment = getAttachment(ws)
    if (attachment.role === 'closed') return

    const message =
      typeof raw === 'string' && raw.length <= MAX_MESSAGE_LENGTH ? parseClientMessage(raw) : null
    if (!message) {
      this.close(ws, CLOSE_CODES.invalid)
      return
    }

    switch (attachment.role) {
      case 'pending':
        if (message.type === 'hello') await this.hello(ws, message)
        else this.close(ws, CLOSE_CODES.unauthorized)
        return
      case 'organizer':
        await this.handleOrganizer(message)
        return
      case 'commander': {
        const team = this.teams.get(attachment.teamId)
        if (team) await this.handleCommander(team, message)
        else this.close(ws, CLOSE_CODES.ended)
        return
      }
      case 'agent':
        await this.handleAgent(ws, attachment.agent.id, message)
    }
  }

  async webSocketClose(ws: WebSocket) {
    await this.disconnect(ws)
  }

  async webSocketError(ws: WebSocket) {
    await this.disconnect(ws)
  }

  async alarm() {
    if (this.teams.size === 0) return

    const lastActivity = Math.max(
      this.lastActivity,
      ...[...this.agents.values()].map((agent) => agent.lastSeen ?? 0),
    )
    if (Date.now() - lastActivity >= GAME_TTL_MS) {
      await this.clearTeams()
      return
    }
    await this.ctx.storage.setAlarm(lastActivity + GAME_TTL_MS)
  }

  private async hello(ws: WebSocket, message: Hello) {
    if (message.role === 'organizer') {
      const expected = this.env.ADMIN_KEY
      // 比對雜湊，避免逐字比較洩漏時間差
      const valid = Boolean(expected) && (await sha256(message.key)) === (await sha256(expected))
      if (getAttachment(ws).role !== 'pending') return
      if (!valid) {
        this.close(ws, CLOSE_CODES.unauthorized)
        return
      }
      this.attach(ws, { role: 'organizer' })
      send(ws, { type: 'welcomeOrganizer', serverTime: Date.now(), state: this.organizerState() })
      return
    }

    if (message.role === 'commander') {
      const team = this.teams.get(message.teamId)
      if (!team) {
        this.close(ws, CLOSE_CODES.unauthorized)
        return
      }
      // 一隊同時只有一位指揮官，新裝置接手時舊裝置登出
      const previous = this.commanderSockets.get(team.id)
      if (previous && previous !== ws) this.close(previous, CLOSE_CODES.replaced)

      this.attach(ws, { role: 'commander', teamId: team.id })
      send(ws, {
        type: 'welcomeCommander',
        serverTime: Date.now(),
        state: this.commanderState(team),
      })
      this.broadcastOrganizers()
      await this.touch()
      return
    }

    if ('token' in message) {
      const tokenHash = await sha256(message.token)
      if (getAttachment(ws).role !== 'pending') return
      const agent = [...this.agents.values()].find((item) => item.tokenHash === tokenHash)
      if (!agent || !this.teams.has(agent.teamId)) {
        this.close(ws, CLOSE_CODES.notFound)
        return
      }
      await this.welcomeAgent(ws, agent, message.token)
      return
    }

    const token = randomToken()
    const tokenHash = await sha256(token)
    if (getAttachment(ws).role !== 'pending') return

    const team = this.teamByJoinCode(message.joinCode)
    if (!team) {
      this.close(ws, CLOSE_CODES.badJoinCode)
      return
    }
    if (this.agents.size >= MAX_AGENTS) {
      this.close(ws, CLOSE_CODES.full)
      return
    }

    const agent: AgentRecord = {
      id: crypto.randomUUID(),
      teamId: team.id,
      nickname: message.nickname,
      tokenHash,
      ...team.defaults,
      position: null,
      accuracy: null,
      lastSeen: null,
      zone: 'inside',
      waypointReachedAt: null,
      waypointSince: null,
      missionSince: {},
    }
    this.agents.set(agent.id, agent)
    await this.welcomeAgent(ws, agent, token)
  }

  private async welcomeAgent(ws: WebSocket, agent: AgentRecord, token: string) {
    // 同一裝置重新連線時，舊連線作廢
    const previous = this.agentSockets.get(agent.id)
    if (previous && previous !== ws) this.close(previous, CLOSE_CODES.replaced)

    this.attach(ws, { role: 'agent', agent })
    send(ws, {
      type: 'welcomeAgent',
      agentId: agent.id,
      token,
      nickname: agent.nickname,
      view: this.agentView(agent),
    })
    this.notifyAgent(agent)
    await this.saveAgents([agent])
    await this.touch()
  }

  private async handleOrganizer(message: ClientMessage) {
    switch (message.type) {
      case 'setArea':
        await this.applyConfig({ ...this.config, area: message.area })
        break
      case 'upsertMission':
        await this.upsertMission(message.mission, null)
        break
      case 'deleteMission':
        await this.deleteMission(message.missionId, null)
        break
      case 'setMissionTeams': {
        const ids = new Set(message.missionIds)
        const teams = this.existingTeams(message.teams)
        await this.applyConfig({
          ...this.config,
          missions: this.config.missions.map((mission) =>
            ids.has(mission.id) && mission.ownerTeamId === null ? { ...mission, teams } : mission,
          ),
        })
        break
      }
      case 'setPermissions': {
        const team = this.teams.get(message.teamId)
        if (!team) return
        team.permissions = message.permissions
        await this.saveTeam(team)
        this.sendCommanderState(team)
        this.broadcastOrganizers()
        break
      }
      case 'deleteTeam':
        await this.removeTeam(message.teamId)
        this.broadcastOrganizers()
        break
      case 'importConfig': {
        // 匯入只取代主辦任務，保留各隊自己建立的任務
        const own = this.config.missions.filter((mission) => mission.ownerTeamId !== null)
        const imported = message.config.missions
          .filter((mission) => !own.some((other) => other.id === mission.id))
          .map((mission) => ({ ...mission, teams: this.existingTeams(mission.teams) }))
        await this.applyConfig({
          area: message.config.area,
          missions: [...own, ...imported].slice(0, MAX_MISSIONS),
        })
        break
      }
      case 'endActivity':
        await this.clearTeams()
        break
      case 'kick':
        await this.removeAgent(message.agentId, CLOSE_CODES.kicked)
        break
      default:
        return
    }
    await this.touch()
  }

  private async handleCommander(team: TeamRecord, message: ClientMessage) {
    switch (message.type) {
      case 'upsertMission':
        await this.upsertMission(message.mission, team)
        break
      case 'deleteMission':
        await this.deleteMission(message.missionId, team)
        break
      case 'assign':
        await this.assign(team, message)
        break
      case 'kick':
        if (this.agents.get(message.agentId)?.teamId === team.id) {
          await this.removeAgent(message.agentId, CLOSE_CODES.kicked)
        }
        break
      case 'newJoinCode': {
        let code = randomCode('0123456789', JOIN_CODE_LENGTH)
        while (this.teamByJoinCode(code)) code = randomCode('0123456789', JOIN_CODE_LENGTH)
        team.joinCode = { code, expiresAt: Date.now() + JOIN_CODE_TTL_MS }
        await this.saveTeam(team)
        this.sendCommanderState(team)
        this.broadcastOrganizers()
        break
      }
      case 'disbandTeam':
        await this.removeTeam(team.id)
        this.broadcastOrganizers()
        return
      default:
        return
    }
    await this.touch()
  }

  private async handleAgent(ws: WebSocket, agentId: string, message: ClientMessage) {
    const agent = this.agents.get(agentId)
    if (!agent) return

    if (message.type === 'leave') {
      await this.removeAgent(agentId, 1000)
      return
    }
    if (message.type !== 'position') return

    const team = this.teams.get(agent.teamId)
    if (!team) return

    const now = Date.now()
    const { position, accuracy } = message
    agent.position = position
    agent.accuracy = accuracy
    agent.lastSeen = now
    agent.zone = getZone(position, this.config.area, agent.zone, accuracy)
    const precise = accuracy <= ARRIVAL_MAX_ACCURACY_METERS

    let reachedWaypoint = false
    if (agent.waypoint && agent.waypointReachedAt === null) {
      if (!precise || getDistanceMeters(position, agent.waypoint) > WAYPOINT_RADIUS) {
        agent.waypointSince = null
      } else if (agent.waypointSince === null) {
        agent.waypointSince = now
      } else if (now - agent.waypointSince >= ARRIVAL_DWELL_MS) {
        agent.waypointReachedAt = now
        agent.waypointSince = null
        reachedWaypoint = true
      }
    }

    // 走進任何本隊任務點都算抵達，不論是否為目前指派的任務
    const arrived: Mission[] = []
    const missionSince: Record<string, number> = {}
    for (const mission of precise ? this.config.missions : []) {
      if (!isMissionVisible(mission, team.id) || this.hasArrived(agent.id, mission.id)) continue
      if (getDistanceMeters(position, mission.position) > mission.radius) continue

      const since = agent.missionSince[mission.id] ?? now
      if (now - since >= ARRIVAL_DWELL_MS) arrived.push(mission)
      else missionSince[mission.id] = since
    }
    agent.missionSince = missionSince

    this.attach(ws, { role: 'agent', agent })
    this.notifyAgent(agent)

    if (reachedWaypoint) {
      this.sendToTeam(team.id, { type: 'waypointReached', agentId, at: now }, false)
    }
    for (const mission of arrived) {
      const arrival = { agentId, missionId: mission.id, at: now }
      this.arrivals.push(arrival)
      this.sendToTeam(team.id, { type: 'arrival', arrival })
      send(ws, { type: 'missionArrived', missionId: mission.id, name: mission.name })
    }

    if (reachedWaypoint || arrived.length > 0) {
      send(ws, { type: 'view', view: this.agentView(agent) })
      await this.saveAgents([agent])
    }
    if (arrived.length > 0) {
      await this.ctx.storage.put('arrivals', this.arrivals)
    }
  }

  private async upsertMission(input: MissionInput, team: TeamRecord | null) {
    const existing = this.config.missions.find((mission) => mission.id === input.id)
    const { id, name, position, radius } = input
    let mission: Mission

    if (existing) {
      if (team && !this.canEdit(team, existing)) return
      mission = { ...existing, name, position, radius }
      if (!team && existing.ownerTeamId === null && input.teams) {
        mission.teams = this.existingTeams(input.teams)
      }
    } else {
      if (this.config.missions.length >= MAX_MISSIONS) return
      if (team && !team.permissions.createMissions) return
      mission = team
        ? { id, name, position, radius, ownerTeamId: team.id, teams: [] }
        : { id, name, position, radius, ownerTeamId: null, teams: this.existingTeams(input.teams ?? 'all') }
    }

    await this.applyConfig({
      ...this.config,
      missions: existing
        ? this.config.missions.map((item) => (item.id === id ? mission : item))
        : [...this.config.missions, mission],
    })
  }

  private async deleteMission(missionId: string, team: TeamRecord | null) {
    const mission = this.config.missions.find((item) => item.id === missionId)
    if (!mission || (team && !this.canEdit(team, mission))) return

    await this.applyConfig({
      ...this.config,
      missions: this.config.missions.filter((item) => item.id !== missionId),
    })
  }

  private canEdit(team: TeamRecord, mission: Mission) {
    if (mission.ownerTeamId === team.id) return team.permissions.createMissions
    return (
      mission.ownerTeamId === null &&
      isMissionVisible(mission, team.id) &&
      team.permissions.editShared
    )
  }

  /** 套用新的範圍與任務，並清理受影響的指派與抵達紀錄 */
  private async applyConfig(next: ActivityConfig) {
    const before = new Map(this.config.missions.map((mission) => [mission.id, mission]))
    const areaChanged = next.area !== this.config.area
    const missions = new Map(next.missions.map((mission) => [mission.id, mission]))
    this.config = next

    const visible = (missionId: string, teamId: string) => {
      const mission = missions.get(missionId)
      return mission !== undefined && isMissionVisible(mission, teamId)
    }
    const moved = (mission: Mission) => {
      const previous = before.get(mission.id)
      return (
        previous === undefined ||
        previous.position.lng !== mission.position.lng ||
        previous.position.lat !== mission.position.lat
      )
    }

    // 被刪除、移動或不再分配給該隊的任務，抵達紀錄作廢
    this.arrivals = this.arrivals.filter((arrival) => {
      const agent = this.agents.get(arrival.agentId)
      const mission = missions.get(arrival.missionId)
      return agent && mission && isMissionVisible(mission, agent.teamId) && !moved(mission)
    })

    for (const team of this.teams.values()) {
      if (team.defaults.missionId && !visible(team.defaults.missionId, team.id)) {
        team.defaults = { ...team.defaults, missionId: null }
        await this.saveTeam(team)
      }
    }

    const changed: AgentRecord[] = []
    for (const agent of this.agents.values()) {
      if (agent.missionId && !visible(agent.missionId, agent.teamId)) {
        agent.missionId = null
        changed.push(agent)
      }
      agent.missionSince = {}
      if (areaChanged && agent.position) {
        agent.zone = getZone(agent.position, next.area, 'inside', agent.accuracy ?? 0)
      }
      this.storeLive(agent)
    }

    await this.saveAgents(changed)
    await this.ctx.storage.put({ config: next, arrivals: this.arrivals })
    this.broadcastAll()
  }

  private async assign(team: TeamRecord, message: Assign) {
    const { missionId, waypoint } = message
    if (missionId) {
      const mission = this.config.missions.find((item) => item.id === missionId)
      if (!mission || !isMissionVisible(mission, team.id)) return
    }

    const all = message.agentIds === 'all'
    const targets =
      message.agentIds === 'all'
        ? [...this.agents.values()].filter((agent) => agent.teamId === team.id)
        : message.agentIds
            .map((id) => this.agents.get(id))
            .filter((agent): agent is AgentRecord => agent?.teamId === team.id)

    for (const agent of targets) {
      if (missionId !== undefined) agent.missionId = missionId
      if (waypoint !== undefined) {
        agent.waypoint = waypoint
        agent.waypointReachedAt = null
        agent.waypointSince = null
      }
      this.storeLive(agent)
      this.sendView(agent)
    }
    await this.saveAgents(targets)

    // 「全隊」指派會成為之後加入特工的預設值
    if (all) {
      team.defaults = {
        missionId: missionId === undefined ? team.defaults.missionId : missionId,
        waypoint: waypoint === undefined ? team.defaults.waypoint : waypoint,
      }
      await this.saveTeam(team)
    }

    this.sendCommanderState(team)
    this.broadcastOrganizers()
  }

  private async removeAgent(agentId: string, code: number) {
    const agent = this.agents.get(agentId)
    if (!agent) return

    const ws = this.agentSockets.get(agentId)
    if (ws) this.close(ws, code)
    this.agents.delete(agentId)
    this.arrivals = this.arrivals.filter((arrival) => arrival.agentId !== agentId)
    this.sendToTeam(agent.teamId, { type: 'agentRemoved', agentId })

    await this.ctx.storage.delete(`agent:${agentId}`)
    await this.ctx.storage.put('arrivals', this.arrivals)
  }

  /** 刪除隊伍、隊員與該隊建立的任務；由呼叫端通知主辦 */
  private async removeTeam(teamId: string) {
    if (!this.teams.has(teamId)) return

    const commander = this.commanderSockets.get(teamId)
    if (commander) this.close(commander, CLOSE_CODES.ended)

    const members = [...this.agents.values()].filter((agent) => agent.teamId === teamId)
    for (const agent of members) {
      const ws = this.agentSockets.get(agent.id)
      if (ws) this.close(ws, CLOSE_CODES.ended)
      this.agents.delete(agent.id)
    }

    const memberIds = new Set(members.map((agent) => agent.id))
    this.arrivals = this.arrivals.filter((arrival) => !memberIds.has(arrival.agentId))
    this.teams.delete(teamId)
    this.config = {
      ...this.config,
      missions: this.config.missions
        .filter((mission) => mission.ownerTeamId !== teamId)
        .map((mission) =>
          Array.isArray(mission.teams) && mission.teams.includes(teamId)
            ? { ...mission, teams: mission.teams.filter((id) => id !== teamId) }
            : mission,
        ),
    }

    const keys = [`team:${teamId}`, ...members.map((agent) => `agent:${agent.id}`)]
    for (let index = 0; index < keys.length; index += STORAGE_BATCH) {
      await this.ctx.storage.delete(keys.slice(index, index + STORAGE_BATCH))
    }
    await this.ctx.storage.put({ config: this.config, arrivals: this.arrivals })
    if (this.teams.size === 0) await this.ctx.storage.deleteAlarm()
  }

  /** 結束活動：清除隊伍、特工與進度，保留範圍與主辦任務 */
  private async clearTeams() {
    for (const teamId of [...this.teams.keys()]) {
      await this.removeTeam(teamId)
    }
    this.broadcastOrganizers()
  }

  private async disconnect(ws: WebSocket) {
    const attachment = getAttachment(ws)
    this.close(ws, 1000)

    if (attachment.role === 'commander') {
      this.broadcastOrganizers()
      return
    }
    if (attachment.role !== 'agent') return

    const agent = this.agents.get(attachment.agent.id)
    if (!agent || this.agentSockets.has(agent.id)) return

    this.notifyAgent(agent)
    await this.saveAgents([agent])
    await this.touch()
  }

  private async touch() {
    this.lastActivity = Date.now()
    await this.ctx.storage.put('lastActivity', this.lastActivity)
  }

  private async saveTeam(team: TeamRecord) {
    await this.ctx.storage.put(`team:${team.id}`, team)
  }

  private async saveAgents(agents: AgentRecord[]) {
    for (let index = 0; index < agents.length; index += STORAGE_BATCH) {
      const batch = agents.slice(index, index + STORAGE_BATCH)
      await this.ctx.storage.put(Object.fromEntries(batch.map((agent) => [`agent:${agent.id}`, agent])))
    }
  }

  private storeLive(agent: AgentRecord) {
    this.agentSockets.get(agent.id)?.serializeAttachment({ role: 'agent', agent } satisfies Attachment)
  }

  private teamByJoinCode(code: string) {
    const now = Date.now()
    return [...this.teams.values()].find(
      (team) => team.joinCode?.code === code && team.joinCode.expiresAt > now,
    )
  }

  private existingTeams(teams: MissionTeams): MissionTeams {
    return teams === 'all' ? 'all' : teams.filter((id) => this.teams.has(id))
  }

  private hasArrived(agentId: string, missionId: string) {
    return this.arrivals.some(
      (arrival) => arrival.agentId === agentId && arrival.missionId === missionId,
    )
  }

  private teamSummary(team: TeamRecord): TeamSummary {
    const { id, name, createdAt, permissions, joinCode, defaults } = team
    return {
      id,
      name,
      createdAt,
      permissions,
      joinCode: joinCode && joinCode.expiresAt > Date.now() ? joinCode : null,
      defaults,
      commanderOnline: this.commanderSockets.has(id),
    }
  }

  private snapshot(agent: AgentRecord): AgentSnapshot {
    const { id, teamId, nickname, position, accuracy, lastSeen, zone } = agent
    return {
      id,
      teamId,
      nickname,
      online: this.agentSockets.has(id),
      position,
      accuracy,
      lastSeen,
      zone,
      missionId: agent.missionId,
      waypoint: agent.waypoint,
      waypointReachedAt: agent.waypointReachedAt,
    }
  }

  private commanderState(team: TeamRecord): CommanderState {
    const agents = [...this.agents.values()].filter((agent) => agent.teamId === team.id)
    const ids = new Set(agents.map((agent) => agent.id))
    return {
      area: this.config.area,
      // 隊伍編號是指揮官憑證，不能讓其他隊伍從分配清單看到
      missions: this.config.missions
        .filter((mission) => isMissionVisible(mission, team.id))
        .map((mission) =>
          Array.isArray(mission.teams) ? { ...mission, teams: [team.id] } : mission,
        ),
      team: this.teamSummary(team),
      agents: agents.map((agent) => this.snapshot(agent)),
      arrivals: this.arrivals.filter((arrival) => ids.has(arrival.agentId)),
    }
  }

  private organizerState(): OrganizerState {
    return {
      area: this.config.area,
      missions: this.config.missions,
      teams: [...this.teams.values()].map((team) => this.teamSummary(team)),
      agents: [...this.agents.values()].map((agent) => this.snapshot(agent)),
      arrivals: this.arrivals,
    }
  }

  private agentView(agent: AgentRecord): AgentView {
    const mission = this.config.missions.find((item) => item.id === agent.missionId)
    return {
      teamName: this.teams.get(agent.teamId)?.name ?? '',
      area: this.config.area,
      waypoint: agent.waypoint,
      waypointReached: agent.waypointReachedAt !== null,
      mission: mission
        ? { id: mission.id, name: mission.name, arrived: this.hasArrived(agent.id, mission.id) }
        : null,
    }
  }

  private sendView(agent: AgentRecord) {
    const ws = this.agentSockets.get(agent.id)
    if (ws) send(ws, { type: 'view', view: this.agentView(agent) })
  }

  private sendCommanderState(team: TeamRecord) {
    const ws = this.commanderSockets.get(team.id)
    if (ws) {
      send(ws, { type: 'commanderState', serverTime: Date.now(), state: this.commanderState(team) })
    }
  }

  private broadcastOrganizers() {
    if (this.organizerSockets.size === 0) return
    const json = JSON.stringify({
      type: 'organizerState',
      serverTime: Date.now(),
      state: this.organizerState(),
    } satisfies ServerMessage)
    for (const ws of this.organizerSockets) sendRaw(ws, json)
  }

  private broadcastAll() {
    this.broadcastOrganizers()
    for (const team of this.teams.values()) this.sendCommanderState(team)
    for (const agent of this.agents.values()) this.sendView(agent)
  }

  /** 通知該隊指揮官，以及（預設）所有主辦 */
  private sendToTeam(teamId: string, message: ServerMessage, organizers = true) {
    const json = JSON.stringify(message)
    const commander = this.commanderSockets.get(teamId)
    if (commander) sendRaw(commander, json)
    if (organizers) for (const ws of this.organizerSockets) sendRaw(ws, json)
  }

  private notifyAgent(agent: AgentRecord) {
    this.sendToTeam(agent.teamId, {
      type: 'agent',
      serverTime: Date.now(),
      agent: this.snapshot(agent),
    })
  }

  private attach(ws: WebSocket, attachment: Attachment) {
    ws.serializeAttachment(attachment)
    this.index(ws, attachment)
  }

  private index(ws: WebSocket, attachment: Attachment) {
    if (attachment.role === 'organizer') this.organizerSockets.add(ws)
    else if (attachment.role === 'commander') this.commanderSockets.set(attachment.teamId, ws)
    else if (attachment.role === 'agent') this.agentSockets.set(attachment.agent.id, ws)
  }

  private close(ws: WebSocket, code: number) {
    const attachment = getAttachment(ws)
    if (attachment.role === 'organizer') {
      this.organizerSockets.delete(ws)
    } else if (attachment.role === 'commander') {
      if (this.commanderSockets.get(attachment.teamId) === ws) {
        this.commanderSockets.delete(attachment.teamId)
      }
    } else if (attachment.role === 'agent') {
      if (this.agentSockets.get(attachment.agent.id) === ws) {
        this.agentSockets.delete(attachment.agent.id)
      }
    }

    ws.serializeAttachment({ role: 'closed' } satisfies Attachment)
    try {
      ws.close(code)
    } catch {
      // 已經關閉
    }
  }
}

function getAttachment(ws: WebSocket): Attachment {
  return (ws.deserializeAttachment() as Attachment | null) ?? { role: 'closed' }
}

function send(ws: WebSocket, message: ServerMessage) {
  sendRaw(ws, JSON.stringify(message))
}

function sendRaw(ws: WebSocket, json: string) {
  try {
    ws.send(json)
  } catch {
    // 連線正在關閉，close 事件會處理後續
  }
}
