import type { AgentSnapshot } from '../../shared/protocol.ts'

export type AgentStatus = 'outside' | 'lost' | 'waiting' | 'near' | 'inside'

const STALE_AFTER_MS = 20000

export const STATUS_LABELS: Record<AgentStatus, { text: string; tone: string }> = {
  outside: { text: '越界', tone: 'bad' },
  lost: { text: '失聯', tone: 'bad' },
  waiting: { text: '定位中', tone: 'warn' },
  near: { text: '靠近邊界', tone: 'warn' },
  inside: { text: '線上', tone: 'good' },
}

export function getAgentStatus(agent: AgentSnapshot, serverNow: number): AgentStatus {
  if (!agent.online) return 'lost'
  if (agent.lastSeen === null) return 'waiting'
  if (serverNow - agent.lastSeen > STALE_AFTER_MS) return 'lost'
  return agent.zone
}

export function formatAge(lastSeen: number | null, serverNow: number) {
  if (lastSeen === null) return '尚無定位'
  const seconds = Math.max(0, Math.round((serverNow - lastSeen) / 1000))
  return seconds < 60 ? `${seconds} 秒前` : `${Math.floor(seconds / 60)} 分鐘前`
}
