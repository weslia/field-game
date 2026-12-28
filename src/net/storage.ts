import { isJoinCode, isTeamId } from '../../shared/protocol.ts'

// 所有資料都只存在使用者自己的裝置上

/** 還沒連上時只有加入碼；第一次連上後改用 token 重新連線 */
export type AgentIdentity = {
  nickname: string
  teamName: string
  joinCode?: string
  token?: string
}

const TEAM_KEY = 'fg:team'
const AGENT_KEY = 'fg:agent'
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

export function loadTeamId() {
  const teamId = read(TEAM_KEY)
  return isTeamId(teamId) ? teamId : null
}

export function saveTeamId(teamId: string) {
  write(TEAM_KEY, teamId)
}

export function forgetTeamId() {
  write(TEAM_KEY, null)
}

export function loadAgentIdentity(): AgentIdentity | null {
  try {
    const value = JSON.parse(read(AGENT_KEY) ?? 'null') as Partial<AgentIdentity> | null
    if (!value || typeof value.nickname !== 'string' || typeof value.teamName !== 'string') {
      return null
    }
    const token = typeof value.token === 'string' ? value.token : undefined
    const joinCode = isJoinCode(value.joinCode) ? value.joinCode : undefined
    return token || joinCode
      ? { nickname: value.nickname, teamName: value.teamName, token, joinCode }
      : null
  } catch {
    return null
  }
}

export function saveAgentIdentity(identity: AgentIdentity) {
  write(AGENT_KEY, JSON.stringify(identity))
  write(LAST_NICKNAME_KEY, identity.nickname)
}

export function forgetAgentIdentity() {
  write(AGENT_KEY, null)
}

export function loadLastNickname() {
  return read(LAST_NICKNAME_KEY) ?? ''
}
