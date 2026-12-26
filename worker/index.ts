import {
  isRoomCode,
  parseConfig,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '../shared/protocol.ts'
import { randomToken } from './crypto.ts'

export { Room } from './room.ts'

const MAX_BODY_LENGTH = 64 * 1024

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)

    if (pathname === '/api/rooms' && request.method === 'POST') {
      return createRoom(request, env)
    }

    const match = pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(\/ws)?$/)
    if (match && request.method === 'GET' && isRoomCode(match[1])) {
      const room = env.ROOM.getByName(match[1])

      if (!match[2]) {
        const exists = await room.exists()
        return Response.json({ exists }, { status: exists ? 200 : 404 })
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket', { status: 426 })
      }
      return room.fetch(request)
    }

    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

async function createRoom(request: Request, env: Env) {
  const text = await request.text()
  if (text.length > MAX_BODY_LENGTH) {
    return new Response('Payload too large', { status: 413 })
  }

  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return new Response('Invalid JSON', { status: 400 })
  }

  const config = parseConfig(body)
  if (!config) {
    return new Response('Invalid activity config', { status: 400 })
  }

  const key = randomToken()
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomRoomCode()
    if (await env.ROOM.getByName(code).create(key, config)) {
      return Response.json({ code, key }, { status: 201 })
    }
  }

  return new Response('No room code available', { status: 503 })
}

function randomRoomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH))
  return Array.from(bytes, (byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join('')
}
