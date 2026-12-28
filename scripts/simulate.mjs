// 模擬多位特工，用於負載測試與指揮台展示。
//   npm run simulate                       自行建立隊伍、產生加入碼、指派全隊前往點，統計抵達人數後解散隊伍
//   npm run simulate -- --join 123456      讓假特工用加入碼加入現有隊伍（Ctrl+C 結束）
//   其他參數：--url http://localhost:5173  --agents 100
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5173' },
    agents: { type: 'string', default: '100' },
    join: { type: 'string' },
  },
})

const base = new URL(values.url)
const count = Number(values.agents)
const center = { lng: 121.5357, lat: 25.0299 }
const REPORT_MS = 3000
const STEP_DEGREES = 0.0002
const TIMEOUT_MS = 90000

const randomPosition = () => ({
  lng: center.lng + (Math.random() - 0.5) * 0.003,
  lat: center.lat + (Math.random() - 0.5) * 0.003,
})

function connect(hello, onMessage) {
  const url = new URL('/api/game/ws', base)
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  socket.addEventListener('open', () => socket.send(JSON.stringify(hello)))
  socket.addEventListener('message', (event) => {
    if (event.data !== 'pong') onMessage(JSON.parse(event.data), socket)
  })
  return socket
}

function addAgent(joinCode, index) {
  return new Promise((resolve, reject) => {
    let position = randomPosition()
    let target = null
    let timer

    const socket = connect(
      { type: 'hello', role: 'agent', joinCode, nickname: `模擬${index + 1}` },
      (message) => {
        if (message.type === 'welcomeAgent') {
          target = message.view.waypoint
          timer = setInterval(() => {
            if (target) {
              const dx = target.lng - position.lng
              const dy = target.lat - position.lat
              const step = Math.min(1, STEP_DEGREES / (Math.hypot(dx, dy) || 1))
              position = { lng: position.lng + dx * step, lat: position.lat + dy * step }
            }
            socket.send(JSON.stringify({ type: 'position', position, accuracy: 6 }))
          }, REPORT_MS)
          resolve(socket)
        } else if (message.type === 'view') {
          target = message.view.waypoint
        }
      },
    )
    socket.addEventListener('close', (event) => {
      clearInterval(timer)
      reject(new Error(`agent closed: ${event.code}`))
    })
  })
}

async function addAgents(joinCode) {
  const sockets = []
  for (let index = 0; index < count; index += 10) {
    const size = Math.min(10, count - index)
    sockets.push(
      ...(await Promise.all(Array.from({ length: size }, (_, i) => addAgent(joinCode, index + i)))),
    )
  }
  return sockets
}

if (values.join) {
  await addAgents(values.join)
  console.log(`${count} 位模擬特工已用加入碼 ${values.join} 加入，按 Ctrl+C 結束`)
} else {
  const response = await fetch(new URL('/api/teams', base), {
    method: 'POST',
    body: JSON.stringify({ name: '模擬隊' }),
  })
  if (!response.ok) throw new Error(`建立隊伍失敗：${response.status}`)
  const { teamId } = await response.json()

  const reached = new Set()
  let updates = 0
  let ended
  let gotCode
  const done = new Promise((resolve) => (ended = resolve))
  const joinCode = new Promise((resolve) => (gotCode = resolve))
  const commander = await new Promise((resolve) => {
    connect({ type: 'hello', role: 'commander', teamId }, (message, socket) => {
      if (message.type === 'welcomeCommander') resolve(socket)
      else if (message.type === 'commanderState' && message.state.team.joinCode) {
        gotCode(message.state.team.joinCode.code)
      } else if (message.type === 'agent') updates++
      else if (message.type === 'waypointReached') {
        reached.add(message.agentId)
        if (reached.size === count) ended()
      }
    })
  })
  commander.send(JSON.stringify({ type: 'newJoinCode' }))

  const started = Date.now()
  const agents = await addAgents(await joinCode)
  console.log(`隊伍 ${teamId}：${agents.length} 位特工在 ${Date.now() - started} ms 內加入`)
  commander.send(JSON.stringify({ type: 'assign', agentIds: 'all', waypoint: center }))

  const timeout = setTimeout(ended, TIMEOUT_MS)
  await done
  clearTimeout(timeout)

  const seconds = Math.round((Date.now() - started) / 1000)
  console.log(
    `抵達前往點 ${reached.size}/${count}，指揮官收到 ${updates} 則位置更新，耗時 ${seconds} 秒`,
  )
  commander.send(JSON.stringify({ type: 'disbandTeam' }))
  setTimeout(() => process.exit(reached.size === count ? 0 : 1), 500)
}
