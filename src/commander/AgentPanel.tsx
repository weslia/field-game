import { LocateFixed } from 'lucide-react'

import type { Coordinate } from '../../shared/geo.ts'
import type { AgentSnapshot, Arrival, Mission } from '../../shared/protocol.ts'
import { formatAge, getAgentStatus, STATUS_LABELS, type AgentStatus } from './status.ts'

type AgentPanelProps = {
  agents: AgentSnapshot[]
  missions: Mission[]
  arrivals: Arrival[]
  globalMissionId: string | null
  serverNow: number
  disabled: boolean
  onAssign: (agentId: string, missionId: string | null) => void
  onKick: (agentId: string) => void
  onLocate: (position: Coordinate) => void
}

// 需要指揮官注意的排前面
const STATUS_ORDER: AgentStatus[] = ['outside', 'lost', 'near', 'waiting', 'inside']

export default function AgentPanel({
  agents,
  missions,
  arrivals,
  globalMissionId,
  serverNow,
  disabled,
  onAssign,
  onKick,
  onLocate,
}: AgentPanelProps) {
  const rows = agents
    .map((agent) => ({ agent, status: getAgentStatus(agent, serverNow) }))
    .sort(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        a.agent.nickname.localeCompare(b.agent.nickname, 'zh-Hant'),
    )

  if (rows.length === 0) return <p className="muted">還沒有特工加入。請讓特工掃描房間 QR code。</p>

  const hasArrived = (missionId: string | null, agentId: string) =>
    arrivals.some((item) => item.agentId === agentId && item.missionId === missionId)

  return (
    <ul className="list">
      {rows.map(({ agent, status }) => {
        const missionId = agent.overrideMissionId ?? globalMissionId

        return (
          <li key={agent.id} className="item">
            <div className="row wrap">
              <strong className="grow">{agent.nickname}</strong>
              {hasArrived(missionId, agent.id) && <span className="chip good">已抵達</span>}
              <span className={`chip ${STATUS_LABELS[status].tone}`}>
                {STATUS_LABELS[status].text}
              </span>
            </div>
            <span className="muted">
              最後回報：{formatAge(agent.lastSeen, serverNow)}
              {agent.accuracy !== null && `・精度約 ${Math.round(agent.accuracy)} 公尺`}
            </span>
            <div className="row">
              <select
                className="grow"
                aria-label={`指派 ${agent.nickname} 的任務`}
                value={agent.overrideMissionId ?? ''}
                disabled={disabled}
                onChange={(event) => onAssign(agent.id, event.target.value || null)}
              >
                <option value="">跟隨全體</option>
                {missions.map((mission) => (
                  <option key={mission.id} value={mission.id}>
                    單獨指派：{mission.name}
                  </option>
                ))}
              </select>
              <button
                className="button small icon"
                type="button"
                aria-label={`在地圖上找 ${agent.nickname}`}
                disabled={!agent.position}
                onClick={() => agent.position && onLocate({ ...agent.position })}
              >
                <LocateFixed size={16} />
              </button>
              <button
                className="button small"
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (window.confirm(`移除特工「${agent.nickname}」？`)) onKick(agent.id)
                }}
              >
                移除
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
