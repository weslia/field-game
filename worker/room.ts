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
  MAX_AGENTS,
  parseClientMessage,
  type ActivityConfig,
  type AgentRoomView,
  type AgentSnapshot,
  type Arrival,
  type ClientMessage,
  type CommanderState,
  type ServerMessage,
} from '../shared/protocol.ts'
import { randomToken, sha256 } from './crypto.ts'

export const ROOM_TTL_MS = 24 * 60 * 60 * 1000
const MAX_MESSAGE_LENGTH = 64 * 1024

type RoomMeta = { keyHash: string; lastActivity: number }

type AgentRecord = {
  id: string
  nickname: string
  tokenHash: string
  overrideMissionId: string | null
  position: Coordinate | null
  accuracy: number | null
  lastSeen: number | null
  zone: Zone
  arrivingSince: number | null
}

// 每條連線的身分；位置一併放在這裡，Durable Object 休眠後仍可還原
type Attachment =
  | { role: 'pending' }
  | { role: 'closed' }
  | { role: 'commander' }
  | { role: 'agent'; agent: AgentRecord }

export class Room extends DurableObject<Env> {
  private meta: RoomMeta | null = null
  private config: ActivityConfig = { area: [], missions: [] }
  private globalMissionId: string | null = null
  private arrivals: Arrival[] = []
  private agents = new Map<string, AgentRecord>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.blockConcurrencyWhile(() => this.load())
  }

  private async load() {
    const storage = this.ctx.storage
    this.meta = (await storage.get<RoomMeta>('meta')) ?? null
    if (!this.meta) return

    this.config = (await storage.get<ActivityConfig>('config')) ?? this.config
    this.globalMissionId = (await storage.get<string | null>('globalMissionId')) ?? null
    this.arrivals = (await storage.get<Arrival[]>('arrivals')) ?? []

    for (const agent of (await storage.list<AgentRecord>({ prefix: 'agent:' })).values()) {
      this.agents.set(agent.id, agent)
    }
    // 連線中的特工，附件裡的資料比儲存的新
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = getAttachment(ws)
      if (attachment.role === 'agent') {
        this.agents.set(attachment.agent.id, attachment.agent)
      }
    }
  }

  /** 建立房間；房號已被使用時回傳 false */
  async create(key: string, config: ActivityConfig) {
    const keyHash = await sha256(key)
    if (this.meta) return false

    this.meta = { keyHash, lastActivity: Date.now() }
    this.config = config
    await this.ctx.storage.put({ meta: this.meta, config })
    await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS)
    return true
  }

  exists() {
    return this.meta !== null
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    setAttachment(server, { role: 'pending' })

    if (!this.meta) {
      close(server, CLOSE_CODES.notFound)
    } else if (this.ctx.getWebSockets().length > MAX_AGENTS * 2) {
      close(server, CLOSE_CODES.full)
    }

    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const attachment = getAttachment(ws)
    if (attachment.role === 'closed') return

    const message =
      typeof raw === 'string' && raw.length <= MAX_MESSAGE_LENGTH ? parseClientMessage(raw) : null
    if (!message || !this.meta) {
      close(ws, CLOSE_CODES.invalid)
      return
    }

    if (attachment.role === 'pending') {
      if (message.type !== 'hello') {
        close(ws, CLOSE_CODES.unauthorized)
      } else if (message.role === 'commander') {
        await this.joinCommander(ws, message.key)
      } else {
        await this.joinAgent(ws, message.nickname, message.token)
      }
    } else if (attachment.role === 'commander') {
      await this.handleCommander(message)
    } else {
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
    if (!this.meta) return

    const lastActivity = Math.max(
      this.meta.lastActivity,
      ...[...this.agents.values()].map((agent) => agent.lastSeen ?? 0),
    )

    if (Date.now() - lastActivity >= ROOM_TTL_MS) {
      await this.destroy()
      return
    }

    this.meta.lastActivity = lastActivity
    await this.ctx.storage.put('meta', this.meta)
    await this.ctx.storage.setAlarm(lastActivity + ROOM_TTL_MS)
  }

  private async joinCommander(ws: WebSocket, key: string) {
    const keyHash = await sha256(key)
    if (keyHash !== this.meta?.keyHash) {
      close(ws, CLOSE_CODES.unauthorized)
      return
    }

    setAttachment(ws, { role: 'commander' })
    send(ws, { type: 'welcomeCommander', serverTime: Date.now(), state: this.commanderState() })
    await this.touch()
  }

  private async joinAgent(ws: WebSocket, nickname: string, token?: string) {
    const givenHash = token ? await sha256(token) : null
    const newToken = randomToken()
    const newHash = await sha256(newToken)
    if (!this.meta || getAttachment(ws).role !== 'pending') return

    let agent = [...this.agents.values()].find((item) => item.tokenHash === givenHash)

    if (agent) {
      // 同一裝置重新連線時，舊連線作廢
      for (const other of this.agentSockets(agent.id)) {
        close(other, CLOSE_CODES.replaced)
      }
      agent.nickname = nickname
    } else {
      if (this.agents.size >= MAX_AGENTS) {
        close(ws, CLOSE_CODES.full)
        return
      }
      agent = {
        id: crypto.randomUUID(),
        nickname,
        tokenHash: newHash,
        overrideMissionId: null,
        position: null,
        accuracy: null,
        lastSeen: null,
        zone: 'inside',
        arrivingSince: null,
      }
      this.agents.set(agent.id, agent)
      token = newToken
    }

    setAttachment(ws, { role: 'agent', agent })
    send(ws, {
      type: 'welcomeAgent',
      agentId: agent.id,
      token: token!,
      nickname,
      view: this.agentView(agent),
    })
    this.notifyAgent(agent)
    await this.saveAgent(agent)
    await this.touch()
  }

  private async handleCommander(message: ClientMessage) {
    switch (message.type) {
      case 'setConfig':
        await this.setConfig(message.config)
        break
      case 'setGlobalMission': {
        if (message.missionId !== null && !this.findMission(message.missionId)) return
        const before = this.snapshotAssignments()
        this.globalMissionId = message.missionId
        await this.ctx.storage.put('globalMissionId', message.missionId)
        await this.applyAssignments(before)
        break
      }
      case 'assign': {
        const agent = this.agents.get(message.agentId)
        if (!agent || (message.missionId !== null && !this.findMission(message.missionId))) return
        const before = this.snapshotAssignments()
        agent.overrideMissionId = message.missionId
        this.storeLive(agent)
        await this.saveAgent(agent)
        await this.applyAssignments(before)
        break
      }
      case 'kick':
        await this.removeAgent(message.agentId, CLOSE_CODES.kicked)
        break
      case 'endRoom':
        await this.destroy()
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

    const now = Date.now()
    agent.position = message.position
    agent.accuracy = message.accuracy
    agent.lastSeen = now
    agent.zone = getZone(message.position, this.config.area, agent.zone, message.accuracy)

    const mission = this.findMission(this.effectiveMissionId(agent))
    const isThere =
      mission !== undefined &&
      !this.hasArrived(agent.id, mission.id) &&
      message.accuracy <= ARRIVAL_MAX_ACCURACY_METERS &&
      getDistanceMeters(message.position, mission.position) <= mission.radius
    let arrival: Arrival | null = null

    if (!isThere) {
      agent.arrivingSince = null
    } else if (agent.arrivingSince === null) {
      agent.arrivingSince = now
    } else if (now - agent.arrivingSince >= ARRIVAL_DWELL_MS) {
      agent.arrivingSince = null
      arrival = { agentId, missionId: mission.id, at: now }
      this.arrivals.push(arrival)
    }

    setAttachment(ws, { role: 'agent', agent })
    this.notifyAgent(agent)

    if (arrival) {
      this.broadcastToCommanders({ type: 'arrival', arrival })
      send(ws, { type: 'view', view: this.agentView(agent) })
      await this.ctx.storage.put('arrivals', this.arrivals)
    }
  }

  private async setConfig(config: ActivityConfig) {
    const before = this.snapshotAssignments()
    // 被刪除或移動過的任務，原本的抵達紀錄作廢
    const unchanged = new Set(
      config.missions
        .filter((mission) => {
          const previous = this.findMission(mission.id)
          return (
            previous &&
            previous.position.lng === mission.position.lng &&
            previous.position.lat === mission.position.lat
          )
        })
        .map((mission) => mission.id),
    )
    this.arrivals = this.arrivals.filter((arrival) => unchanged.has(arrival.missionId))
    this.config = config

    if (!this.findMission(this.globalMissionId)) {
      this.globalMissionId = null
    }
    for (const agent of this.agents.values()) {
      agent.arrivingSince = null
      if (agent.overrideMissionId && !this.findMission(agent.overrideMissionId)) {
        agent.overrideMissionId = null
        await this.saveAgent(agent)
      }
      if (agent.position) {
        agent.zone = getZone(agent.position, config.area, 'inside', agent.accuracy ?? 0)
      }
      this.storeLive(agent)
    }

    await this.ctx.storage.put({
      config,
      globalMissionId: this.globalMissionId,
      arrivals: this.arrivals,
    })
    await this.applyAssignments(before)
  }

  private snapshotAssignments() {
    return new Map(
      [...this.agents.values()].map((agent) => [agent.id, this.effectiveMissionId(agent)]),
    )
  }

  /** 任務指派變動後：重新指派到的任務可以再次抵達，並同步給所有人 */
  private async applyAssignments(before: Map<string, string | null>) {
    const count = this.arrivals.length

    for (const agent of this.agents.values()) {
      const missionId = this.effectiveMissionId(agent)
      if (before.get(agent.id) === missionId) continue

      agent.arrivingSince = null
      this.arrivals = this.arrivals.filter(
        (arrival) => arrival.agentId !== agent.id || arrival.missionId !== missionId,
      )
      this.storeLive(agent)
    }

    if (this.arrivals.length !== count) {
      await this.ctx.storage.put('arrivals', this.arrivals)
    }
    this.broadcastState()
    this.broadcastViews()
  }

  private async removeAgent(agentId: string, code: number) {
    for (const ws of this.agentSockets(agentId)) {
      close(ws, code)
    }
    if (!this.agents.delete(agentId)) return

    this.arrivals = this.arrivals.filter((arrival) => arrival.agentId !== agentId)
    this.broadcastToCommanders({ type: 'agentRemoved', agentId })
    await this.ctx.storage.delete(`agent:${agentId}`)
    await this.ctx.storage.put('arrivals', this.arrivals)
  }

  private async disconnect(ws: WebSocket) {
    const attachment = getAttachment(ws)
    close(ws, 1000)
    if (attachment.role !== 'agent') return

    const agent = this.agents.get(attachment.agent.id)
    if (!agent || this.agentSockets(agent.id).length > 0) return

    this.notifyAgent(agent)
    await this.saveAgent(agent)
    await this.touch()
  }

  private async destroy() {
    for (const ws of this.ctx.getWebSockets()) {
      close(ws, CLOSE_CODES.ended)
    }
    this.meta = null
    this.config = { area: [], missions: [] }
    this.globalMissionId = null
    this.arrivals = []
    this.agents.clear()
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  private async touch() {
    if (!this.meta) return
    this.meta.lastActivity = Date.now()
    await this.ctx.storage.put('meta', this.meta)
  }

  private async saveAgent(agent: AgentRecord) {
    await this.ctx.storage.put(`agent:${agent.id}`, agent)
  }

  private storeLive(agent: AgentRecord) {
    for (const ws of this.agentSockets(agent.id)) {
      setAttachment(ws, { role: 'agent', agent })
    }
  }

  private findMission(missionId: string | null) {
    return this.config.missions.find((mission) => mission.id === missionId)
  }

  private effectiveMissionId(agent: AgentRecord) {
    return agent.overrideMissionId ?? this.globalMissionId
  }

  private hasArrived(agentId: string, missionId: string) {
    return this.arrivals.some(
      (arrival) => arrival.agentId === agentId && arrival.missionId === missionId,
    )
  }

  private agentView(agent: AgentRecord): AgentRoomView {
    const current = this.findMission(this.effectiveMissionId(agent)) ?? null

    return {
      area: this.config.area,
      missions: this.config.missions.map(({ id, name }) => ({
        id,
        name,
        completed: this.hasArrived(agent.id, id),
      })),
      current,
      arrived: current !== null && this.hasArrived(agent.id, current.id),
    }
  }

  private snapshot(agent: AgentRecord): AgentSnapshot {
    const { id, nickname, position, accuracy, lastSeen, zone, overrideMissionId } = agent
    const online = this.agentSockets(id).length > 0
    return { id, nickname, online, position, accuracy, lastSeen, zone, overrideMissionId }
  }

  private commanderState(): CommanderState {
    return {
      ...this.config,
      globalMissionId: this.globalMissionId,
      agents: [...this.agents.values()].map((agent) => this.snapshot(agent)),
      arrivals: this.arrivals,
    }
  }

  private agentSockets(agentId: string) {
    return this.ctx.getWebSockets().filter((ws) => {
      const attachment = getAttachment(ws)
      return (
        attachment.role === 'agent' &&
        attachment.agent.id === agentId &&
        ws.readyState === WebSocket.OPEN
      )
    })
  }

  private broadcastToCommanders(message: ServerMessage) {
    for (const ws of this.ctx.getWebSockets()) {
      if (getAttachment(ws).role === 'commander') send(ws, message)
    }
  }

  private notifyAgent(agent: AgentRecord) {
    this.broadcastToCommanders({
      type: 'agent',
      serverTime: Date.now(),
      agent: this.snapshot(agent),
    })
  }

  private broadcastState() {
    this.broadcastToCommanders({
      type: 'state',
      serverTime: Date.now(),
      state: this.commanderState(),
    })
  }

  private broadcastViews() {
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = getAttachment(ws)
      if (attachment.role !== 'agent') continue

      const agent = this.agents.get(attachment.agent.id)
      if (agent) send(ws, { type: 'view', view: this.agentView(agent) })
    }
  }
}

function getAttachment(ws: WebSocket): Attachment {
  return (ws.deserializeAttachment() as Attachment | null) ?? { role: 'closed' }
}

function setAttachment(ws: WebSocket, attachment: Attachment) {
  ws.serializeAttachment(attachment)
}

function send(ws: WebSocket, message: ServerMessage) {
  try {
    ws.send(JSON.stringify(message))
  } catch {
    // 連線正在關閉，close 事件會處理後續
  }
}

function close(ws: WebSocket, code: number) {
  setAttachment(ws, { role: 'closed' })
  try {
    ws.close(code)
  } catch {
    // 已經關閉
  }
}
