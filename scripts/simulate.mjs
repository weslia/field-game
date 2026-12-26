// 模擬多位特工，用於負載測試與指揮台展示。
//   npm run simulate                       自行開房、指派任務、統計抵達人數後刪除房間
//   npm run simulate -- --code ABC123      讓假特工加入你已經開好的房間（Ctrl+C 結束）
//   其他參數：--url http://localhost:5173  --agents 100
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5173' },
    agents: { type: 'string', default: '100' },
    code: { type: 'string' },
  },
})

const base = new URL(values.url)
const count = Number(values.agents)
const center = { lng: 121.5357, lat: 25.0299 }
const REPORT_MS = 3000
const STEP_DEGREES = 0.0002
const TIMEOUT_MS = 90000

const offset = (lng, lat) => ({ lng: center.lng + lng, lat: center.lat + lat })
const randomPosition = () => offset((Math.random() - 0.5) * 0.003, (Math.random() - 0.5) * 0.003)

function connect(code, hello, onMessage) {
  const url = new URL(`/api/rooms/${code}/ws`, base)
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  socket.addEventListener('open', () => socket.send(JSON.stringify(hello)))
  socket.addEventListener('message', (event) => {
    if (event.data !== 'pong') onMessage(JSON.parse(event.data), socket)
  })
  return socket
}

function addAgent(code, index) {
  return new Promise((resolve, reject) => {
    let position = randomPosition()
    let target = null
    let timer

    const socket = connect(
      code,
      { type: 'hello', role: 'agent', nickname: `模擬${index + 1}` },
      (message) => {
        if (message.type === 'welcomeAgent') {
          target = message.view.current?.position ?? null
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
          target = message.view.current?.position ?? null
        }
      },
    )
    socket.addEventListener('close', (event) => {
      clearInterval(timer)
      reject(new Error(`agent closed: ${event.code}`))
    })
  })
}

async function addAgents(code) {
  const sockets = []
  for (let index = 0; index < count; index += 10) {
    const size = Math.min(10, count - index)
    sockets.push(
      ...(await Promise.all(Array.from({ length: size }, (_, i) => addAgent(code, index + i)))),
    )
  }
  return sockets
}

if (values.code) {
  await addAgents(values.code.toUpperCase())
  console.log(`${count} 位模擬特工已加入 ${values.code.toUpperCase()}，按 Ctrl+C 結束`)
} else {
  const config = {
    area: [offset(-0.002, -0.002), offset(0.002, -0.002), offset(0.002, 0.002), offset(-0.002, 0.002)],
    missions: [{ id: 'm1', name: '集合點', position: center, radius: 15 }],
  }
  const response = await fetch(new URL('/api/rooms', base), {
    method: 'POST',
    body: JSON.stringify(config),
  })
  if (!response.ok) throw new Error(`開房失敗：${response.status}`)
  const { code, key } = await response.json()

  const arrived = new Set()
  let updates = 0
  let ended
  const done = new Promise((resolve) => (ended = resolve))
  const commander = await new Promise((resolve) => {
    connect(code, { type: 'hello', role: 'commander', key }, (message, socket) => {
      if (message.type === 'welcomeCommander') resolve(socket)
      else if (message.type === 'agent') updates++
      else if (message.type === 'arrival') {
        arrived.add(message.arrival.agentId)
        if (arrived.size === count) ended()
      }
    })
  })

  const started = Date.now()
  const agents = await addAgents(code)
  console.log(`房間 ${code}：${agents.length} 位特工在 ${Date.now() - started} ms 內加入`)
  commander.send(JSON.stringify({ type: 'setGlobalMission', missionId: 'm1' }))

  const timeout = setTimeout(ended, TIMEOUT_MS)
  await done
  clearTimeout(timeout)

  const seconds = Math.round((Date.now() - started) / 1000)
  console.log(`抵達 ${arrived.size}/${count}，指揮官收到 ${updates} 則位置更新，耗時 ${seconds} 秒`)
  commander.send(JSON.stringify({ type: 'endRoom' }))
  setTimeout(() => process.exit(arrived.size === count ? 0 : 1), 500)
}
