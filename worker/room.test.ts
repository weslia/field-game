import { runDurableObjectAlarm } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CLOSE_CODES, type ActivityConfig, type ServerMessage } from '../shared/protocol.ts'

const here = { lng: 121.501, lat: 25.001 }
const away = { lng: 121.5015, lat: 25.001 }
const config: ActivityConfig = {
  area: [
    { lng: 121.5, lat: 25.0 },
    { lng: 121.502, lat: 25.0 },
    { lng: 121.502, lat: 25.002 },
    { lng: 121.5, lat: 25.002 },
  ],
  missions: [
    { id: 'm1', name: '第一站', position: here, radius: 15 },
    { id: 'm2', name: '第二站', position: away, radius: 15 },
  ],
}

afterEach(() => {
  vi.useRealTimers()
})

async function createRoom() {
  const response = await exports.default.fetch('https://game.test/api/rooms', {
    method: 'POST',
    body: JSON.stringify(config),
  })
  expect(response.status).toBe(201)
  return response.json<{ code: string; key: string }>()
}

async function connect(code: string, hello: object) {
  const response = await exports.default.fetch(`https://game.test/api/rooms/${code}/ws`, {
    headers: { Upgrade: 'websocket' },
  })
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

  async function next<T extends ServerMessage['type']>(type: T) {
    for (;;) {
      const index = inbox.findIndex((message) => message.type === type)
      if (index >= 0) {
        return inbox.splice(0, index + 1)[index] as Extract<ServerMessage, { type: T }>
      }
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
  }

  return { send, next, closed, inbox, socket }
}

async function setup() {
  const { code, key } = await createRoom()
  const commander = await connect(code, { type: 'hello', role: 'commander', key })
  await commander.next('welcomeCommander')
  const agent = await connect(code, { type: 'hello', role: 'agent', nickname: '小明' })
  const welcome = await agent.next('welcomeAgent')
  await commander.next('agent')
  return { code, key, commander, agent, welcome }
}

describe('room', () => {
  it('rejects a wrong commander key and unknown rooms', async () => {
    const { code } = await createRoom()
    const intruder = await connect(code, { type: 'hello', role: 'commander', key: 'nope' })
    expect(await intruder.closed).toBe(CLOSE_CODES.unauthorized)

    const lost = await connect('ZZZZZZ', { type: 'hello', role: 'agent', nickname: 'a' })
    expect(await lost.closed).toBe(CLOSE_CODES.notFound)
  })

  it('only reveals the coordinates of the assigned mission', async () => {
    const { commander, agent, welcome } = await setup()
    expect(welcome.view.current).toBeNull()
    expect(welcome.view.missions.map((mission) => mission.name)).toEqual(['第一站', '第二站'])
    expect(JSON.stringify(welcome.view.missions)).not.toContain('position')

    commander.send({ type: 'setGlobalMission', missionId: 'm1' })
    expect((await agent.next('view')).view.current?.id).toBe('m1')

    commander.send({ type: 'assign', agentId: welcome.agentId, missionId: 'm2' })
    expect((await agent.next('view')).view.current?.id).toBe('m2')

    commander.send({ type: 'assign', agentId: welcome.agentId, missionId: null })
    expect((await agent.next('view')).view.current?.id).toBe('m1')
  })

  it('ignores agents trying to issue commander actions', async () => {
    const { commander, agent } = await setup()
    agent.send({ type: 'endRoom' })
    commander.send({ type: 'setGlobalMission', missionId: 'm1' })
    expect((await agent.next('view')).view.current?.id).toBe('m1')
  })

  it('confirms arrival only after the agent stays inside the radius', async () => {
    const { commander, agent, welcome } = await setup()
    commander.send({ type: 'setGlobalMission', missionId: 'm1' })
    await agent.next('view')
    vi.useFakeTimers({ toFake: ['Date'] })
    const report = async (position: typeof here) => {
      agent.send({ type: 'position', position, accuracy: 8 })
      await commander.next('agent')
    }
    commander.inbox.length = 0

    await report(here)
    vi.setSystemTime(Date.now() + 3000)
    await report(away)
    await report(here)
    expect(commander.inbox.some((message) => message.type === 'arrival')).toBe(false)

    vi.setSystemTime(Date.now() + 3000)
    agent.send({ type: 'position', position: here, accuracy: 8 })
    expect((await commander.next('arrival')).arrival).toMatchObject({
      agentId: welcome.agentId,
      missionId: 'm1',
    })
    expect((await agent.next('view')).view.arrived).toBe(true)
  })

  it('reports boundary status to the commander', async () => {
    const { commander, agent } = await setup()
    agent.send({ type: 'position', position: { lng: 121.51, lat: 25.001 }, accuracy: 5 })
    expect((await commander.next('agent')).agent.zone).toBe('outside')
  })

  it('restores the same identity with the device token', async () => {
    const { code, agent, welcome } = await setup()
    const again = await connect(code, {
      type: 'hello',
      role: 'agent',
      nickname: '小明',
      token: welcome.token,
    })
    expect((await again.next('welcomeAgent')).agentId).toBe(welcome.agentId)
    expect(await agent.closed).toBe(CLOSE_CODES.replaced)
  })

  it('removes kicked agents and deletes everything when the room ends', async () => {
    const { code, commander, agent, welcome } = await setup()
    commander.send({ type: 'kick', agentId: welcome.agentId })
    expect(await agent.closed).toBe(CLOSE_CODES.kicked)
    await commander.next('agentRemoved')

    commander.send({ type: 'endRoom' })
    expect(await commander.closed).toBe(CLOSE_CODES.ended)
    const lookup = await exports.default.fetch(`https://game.test/api/rooms/${code}`)
    expect(lookup.status).toBe(404)
  })

  it('expires an idle room', async () => {
    const { code } = await createRoom()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
    await runDurableObjectAlarm(env.ROOM.getByName(code))
    expect(await env.ROOM.getByName(code).exists()).toBe(false)
  })
})
