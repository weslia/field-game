import type { ActivityConfig } from '../../shared/protocol.ts'
import { parseConfig } from '../../shared/protocol.ts'

// 所有資料都只存在使用者自己的裝置上

export type AgentIdentity = { nickname: string; token?: string }

const DRAFT_KEY = 'fg:draft'
const LAST_ROOM_KEY = 'fg:lastRoom'
const LAST_NICKNAME_KEY = 'fg:nickname'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // 私密瀏覽等情況無法儲存時，功能仍可使用
  }
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(read(key) ?? 'null')
  } catch {
    return null
  }
}

export function loadDraft(): ActivityConfig {
  return parseConfig(readJson(DRAFT_KEY)) ?? { area: [], missions: [] }
}

export function saveDraft(config: ActivityConfig) {
  write(DRAFT_KEY, JSON.stringify(config))
}

export function loadCommanderKey(code: string) {
  return read(`fg:room:${code}`)
}

export function saveCommanderKey(code: string, key: string) {
  write(`fg:room:${code}`, key)
  write(LAST_ROOM_KEY, code)
}

export function loadLastRoom() {
  const code = read(LAST_ROOM_KEY)
  return code && loadCommanderKey(code) ? code : null
}

export function forgetRoom(code: string) {
  write(`fg:room:${code}`, null)
  if (read(LAST_ROOM_KEY) === code) write(LAST_ROOM_KEY, null)
}

export function loadAgentIdentity(code: string): AgentIdentity | null {
  const value = readJson(`fg:agent:${code}`) as AgentIdentity | null
  return value && typeof value.nickname === 'string' ? value : null
}

export function saveAgentIdentity(code: string, identity: AgentIdentity) {
  write(`fg:agent:${code}`, JSON.stringify(identity))
  write(LAST_NICKNAME_KEY, identity.nickname)
}

export function forgetAgentIdentity(code: string) {
  write(`fg:agent:${code}`, null)
}

export function loadLastNickname() {
  return read(LAST_NICKNAME_KEY) ?? ''
}
