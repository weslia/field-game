import { isJoinCode, normalizeTeamName } from '../shared/protocol.ts'
import { GAME_NAME, type Game } from './game.ts'

export { Game } from './game.ts'

const MAX_BODY_LENGTH = 1024

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    const game = env.GAME.getByName(GAME_NAME)

    if (pathname === '/api/teams' && request.method === 'POST') {
      return createTeam(request, game)
    }

    const join = pathname.match(/^\/api\/join\/(\w+)$/)
    if (join && request.method === 'GET') {
      const teamName = isJoinCode(join[1]) ? await game.findJoinCode(join[1]) : null
      return teamName
        ? Response.json({ teamName })
        : new Response('Join code not found', { status: 404 })
    }

    if (pathname === '/api/game/ws' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket', { status: 426 })
      }
      return game.fetch(request)
    }

    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

async function createTeam(request: Request, game: DurableObjectStub<Game>) {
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

  const raw = typeof body === 'object' && body !== null ? (body as { name?: unknown }).name : null
  const name = typeof raw === 'string' ? normalizeTeamName(raw) : ''
  if (!name) {
    return new Response('Invalid team name', { status: 400 })
  }

  const teamId = await game.createTeam(name)
  return teamId
    ? Response.json({ teamId }, { status: 201 })
    : new Response('Too many teams', { status: 503 })
}
