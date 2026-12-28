import { runDurableObjectAlarm } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CLOSE_CODES, type ServerMessage } from '../shared/protocol.ts'
import { GAME_NAME } from './game.ts'

const ADMIN_KEY = 'test-admin-key'
const here = { lng: 121.501, lat: 25.001 }
const away = { lng: 121.5015, lat: 25.001 }
const area = [
  { lng: 121.5, lat: 25.0 },
  { lng: 121.502, lat: 25.0 },
  { lng: 121.502, lat: 25.002 },
  { lng: 121.5, lat: 25.002 },
]

afterEach(() => {
  vi.useRealTimers()
})

function api(path: string, init?: RequestInit) {
  return exports.default.fetch(`https://game.test${path}`, init)
}

async function createTeam(name = '紅隊') {
  const response = await api('/api/teams', { method: 'POST', body: JSON.stringify({ name }) })
  expect(response.status).toBe(201)
  return (await response.json<{ teamId: string }>()).teamId
}

async function connect(hello: object) {
  const response = await api('/api/game/ws', { headers: { Upgrade: 'websocket' } })
  const socket = response.webSocket!
  const inbox: ServerMessage[] = []
  const waiting: (() => void)[] = []
  const closed = new Promise<number>((resolve) => {
    socket.addEventListener('close', (event) => resolve(event.code))
  })
  socket.addEventListener('message', (event) => {
    inbox.push(JSON.parse(event.data as string))
    waiting.splice(0).forEach((resolve) => resolve())
  })
  socket.accept()
  const send = (message: object) => socket.send(JSON.stringify(message))
  send(hello)

  /** 等到符合條件的訊息，並丟棄之前的訊息 */
  async function next<T extends ServerMessage['type']>(
    type: T,
    match: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ) {
    for (;;) {
      const index = inbox.findIndex(
        (message) =>
          message.type === type && match(message as Extract<ServerMessage, { type: T }>),
      )
      if (index >= 0) {
        return inbox.splice(0, index + 1)[index] as Extract<ServerMessage, { type: T }>
      }
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
  }

  return { send, next, closed, inbox }
}

type Client = Awaited<ReturnType<typeof connect>>

async function connectOrganizer() {
  const organizer = await connect({ type: 'hello', role: 'organizer', key: ADMIN_KEY })
  await organizer.next('welcomeOrganizer')
  return organizer
}

async function connectCommander(teamId: string) {
  const commander = await connect({ type: 'hello', role: 'commander', teamId })
  await commander.next('welcomeCommander')
  return commander
}

async function newJoinCode(commander: Client) {
  commander.send({ type: 'newJoinCode' })
  const { state } = await commander.next('commanderState', ({ state }) => !!state.team.joinCode)
  return state.team.joinCode!.code
}

async function joinAgent(commander: Client, code: string, nickname = '小明') {
  const agent = await connect({ type: 'hello', role: 'agent', joinCode: code, nickname })
  const welcome = await agent.next('welcomeAgent')
  await commander.next('agent', ({ agent }) => agent.id === welcome.agentId)
  return { agent, welcome }
}

async function setup() {
  const organizer = await connectOrganizer()
  organizer.send({ type: 'setArea', area })
  organizer.send({
    type: 'upsertMission',
    mission: { id: 'm1', name: '第一站', position: here, radius: 15, teams: 'all' },
  })
  await organizer.next('organizerState', ({ state }) =>
    state.missions.some((mission) => mission.id === 'm1' && mission.name === '第一站'),
  )

  const teamId = await createTeam()
  const commander = await connectCommander(teamId)
  const code = await newJoinCode(commander)
  const { agent, welcome } = await joinAgent(commander, code)
  return { organizer, teamId, commander, code, agent, welcome }
}

describe('game', () => {
  it('rejects a wrong organizer key and unknown team IDs', async () => {
    const intruder = await connect({ type: 'hello', role: 'organizer', key: 'nope' })
    expect(await intruder.closed).toBe(CLOSE_CODES.unauthorized)

    const guess = await connect({ type: 'hello', role: 'commander', teamId: 'ZZZZZZZZ' })
    expect(await guess.closed).toBe(CLOSE_CODES.unauthorized)
  })

  it('shows new teams to the organizer and hands the team over to a new device', async () => {
    const organizer = await connectOrganizer()
    const teamId = await createTeam('藍隊')
    const { state } = await organizer.next('organizerState', ({ state }) =>
      state.teams.some((team) => team.id === teamId),
    )
    expect(state.teams.find((team) => team.id === teamId)?.name).toBe('藍隊')

    const first = await connectCommander(teamId)
    await connectCommander(teamId)
    expect(await first.closed).toBe(CLOSE_CODES.replaced)
  })

  it('admits agents only with the latest unexpired join code', async () => {
    const { commander, code } = await setup()
    expect(await (await api(`/api/join/${code}`)).json()).toEqual({ teamName: '紅隊' })

    const fresh = await newJoinCode(commander)
    const late = await connect({ type: 'hello', role: 'agent', joinCode: code, nickname: '遲到' })
    expect(await late.closed).toBe(CLOSE_CODES.badJoinCode)

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 6 * 60 * 1000)
    expect((await api(`/api/join/${fresh}`)).status).toBe(404)
    const expired = await connect({ type: 'hello', role: 'agent', joinCode: fresh, nickname: '過期' })
    expect(await expired.closed).toBe(CLOSE_CODES.badJoinCode)
  })

  it('restores the same agent with the device token and removes kicked agents', async () => {
    const { commander, agent, welcome } = await setup()
    expect(welcome.view.teamName).toBe('紅隊')

    const again = await connect({ type: 'hello', role: 'agent', token: welcome.token })
    expect((await again.next('welcomeAgent')).agentId).toBe(welcome.agentId)
    expect(await agent.closed).toBe(CLOSE_CODES.replaced)

    commander.send({ type: 'kick', agentId: welcome.agentId })
    expect(await again.closed).toBe(CLOSE_CODES.kicked)
    const lost = await connect({ type: 'hello', role: 'agent', token: welcome.token })
    expect(await lost.closed).toBe(CLOSE_CODES.notFound)
  })

  it('guides agents with waypoints without revealing mission coordinates', async () => {
    const { commander, code, agent } = await setup()

    commander.send({ type: 'assign', agentIds: 'all', missionId: 'm1', waypoint: away })
    const { view } = await agent.next('view', ({ view }) => view.waypoint !== null)
    expect(view.mission).toEqual({ id: 'm1', name: '第一站', arrived: false })
    expect(view.waypoint).toEqual(away)
    expect(JSON.stringify(view)).not.toContain('position')

    // 全隊指派成為之後加入特工的預設值
    const late = await joinAgent(commander, code, '小華')
    expect(late.welcome.view.mission?.id).toBe('m1')
    expect(late.welcome.view.waypoint).toEqual(away)
  })

  it('confirms waypoint and mission arrivals after the agent stays put', async () => {
    const { organizer, commander, agent, welcome } = await setup()
    commander.send({ type: 'assign', agentIds: [welcome.agentId], waypoint: here })
    await agent.next('view', ({ view }) => view.waypoint !== null)

    vi.useFakeTimers({ toFake: ['Date'] })
    agent.send({ type: 'position', position: here, accuracy: 8 })
    await commander.next('agent', ({ agent }) => agent.lastSeen !== null)
    expect(commander.inbox.some((message) => message.type === 'waypointReached')).toBe(false)

    vi.setSystemTime(Date.now() + 3000)
    agent.send({ type: 'position', position: here, accuracy: 8 })
    expect((await commander.next('waypointReached')).agentId).toBe(welcome.agentId)
    expect((await organizer.next('arrival')).arrival).toMatchObject({
      agentId: welcome.agentId,
      missionId: 'm1',
    })
    expect((await agent.next('missionArrived')).name).toBe('第一站')
    expect((await agent.next('view')).view.waypointReached).toBe(true)
  })

  it('limits mission editing to the permissions granted by the organizer', async () => {
    const { organizer, teamId, commander } = await setup()
    const other = await connectCommander(await createTeam('綠隊'))
    const own = { id: 'c1', name: '紅隊秘密基地', position: away, radius: 15 }
    const grant = (createMissions: boolean, editShared: boolean) =>
      organizer.send({ type: 'setPermissions', teamId, permissions: { createMissions, editShared } })

    commander.send({ type: 'upsertMission', mission: own })
    grant(true, false)
    let { state } = await commander.next('commanderState', ({ state }) =>
      state.team.permissions.createMissions,
    )
    expect(state.missions.map((mission) => mission.id)).not.toContain('c1')

    commander.send({ type: 'upsertMission', mission: own })
    ;({ state } = await commander.next('commanderState', ({ state }) =>
      state.missions.some((mission) => mission.id === 'c1'),
    ))
    expect(state.missions.find((mission) => mission.id === 'c1')?.ownerTeamId).toBe(teamId)

    const renamed = { id: 'm1', name: '改名', position: here, radius: 15 }
    commander.send({ type: 'upsertMission', mission: renamed })
    grant(true, true)
    ;({ state } = await commander.next('commanderState', ({ state }) =>
      state.team.permissions.editShared,
    ))
    expect(state.missions.find((mission) => mission.id === 'm1')?.name).toBe('第一站')

    commander.send({ type: 'upsertMission', mission: renamed })
    const shared = await other.next('commanderState', ({ state }) =>
      state.missions.some((mission) => mission.name === '改名'),
    )
    expect(shared.state.missions.map((mission) => mission.id)).not.toContain('c1')
  })

  it('shows each commander only their own agents', async () => {
    const { organizer, agent, welcome } = await setup()
    const other = await connectCommander(await createTeam('綠隊'))

    agent.send({ type: 'position', position: here, accuracy: 8 })
    await organizer.next('agent', ({ agent }) => agent.id === welcome.agentId)
    other.send({ type: 'newJoinCode' })
    const { state } = await other.next('commanderState')
    expect(state.agents).toEqual([])
    expect(other.inbox.some((message) => message.type === 'agent')).toBe(false)
  })

  it('never shows a commander the IDs of other teams', async () => {
    const { organizer, teamId, commander } = await setup()
    const otherId = await createTeam('綠隊')
    organizer.send({ type: 'setMissionTeams', missionIds: ['m1'], teams: [teamId, otherId] })

    const { state } = await commander.next('commanderState', ({ state }) =>
      state.missions.some((mission) => mission.id === 'm1' && mission.teams !== 'all'),
    )
    expect(JSON.stringify(state)).not.toContain(otherId)
  })

  it('ends the activity but keeps the area and missions', async () => {
    const { organizer, commander, agent } = await setup()
    organizer.send({ type: 'endActivity' })

    expect(await commander.closed).toBe(CLOSE_CODES.ended)
    expect(await agent.closed).toBe(CLOSE_CODES.ended)
    const { state } = await organizer.next('organizerState', ({ state }) => state.teams.length === 0)
    expect(state.agents).toEqual([])
    expect(state.area).toEqual(area)
    expect(state.missions.map((mission) => mission.id)).toContain('m1')
  })

  it('clears idle teams', async () => {
    const teamId = await createTeam()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
    await runDurableObjectAlarm(env.GAME.getByName(GAME_NAME))

    const commander = await connect({ type: 'hello', role: 'commander', teamId })
    expect(await commander.closed).toBe(CLOSE_CODES.unauthorized)
  })
})
