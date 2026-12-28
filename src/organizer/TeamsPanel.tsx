import { Trash2 } from 'lucide-react'

import {
  isMissionVisible,
  type AgentSnapshot,
  type Arrival,
  type Mission,
  type TeamPermissions,
  type TeamSummary,
} from '../../shared/protocol.ts'
import { getAgentStatus } from '../commander/status.ts'

type TeamsPanelProps = {
  teams: TeamSummary[]
  agents: AgentSnapshot[]
  missions: Mission[]
  arrivals: Arrival[]
  teamColors: Record<string, string>
  serverNow: number
  disabled: boolean
  onPermissions: (teamId: string, permissions: TeamPermissions) => void
  onDelete: (team: TeamSummary) => void
}

export default function TeamsPanel({
  teams,
  agents,
  missions,
  arrivals,
  teamColors,
  serverNow,
  disabled,
  onPermissions,
  onDelete,
}: TeamsPanelProps) {
  if (teams.length === 0) {
    return <p className="muted">還沒有隊伍。指揮官在首頁選「指揮官」並輸入隊名後，隊伍會出現在這裡。</p>
  }

  return (
    <ul className="list">
      {teams.map((team) => {
        const members = agents.filter((agent) => agent.teamId === team.id)
        const online = members.filter((agent) => getAgentStatus(agent, serverNow) !== 'lost')
        const visible = missions.filter((mission) => isMissionVisible(mission, team.id))

        return (
          <li key={team.id} className="item">
            <div className="row wrap">
              <span className="team-dot" style={{ background: teamColors[team.id] }} />
              <strong className="grow">{team.name}</strong>
              <span className={team.commanderOnline ? 'chip good' : 'chip'}>
                指揮官{team.commanderOnline ? '在線' : '離線'}
              </span>
              <button
                className="button small icon"
                type="button"
                aria-label={`刪除隊伍 ${team.name}`}
                disabled={disabled}
                onClick={() => onDelete(team)}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <span className="muted">
              隊伍編號 <code>{team.id}</code>・特工 {online.length}/{members.length} 在線
              {team.joinCode && `・加入碼 ${team.joinCode.code}`}
            </span>
            <label className="row">
              <input
                type="checkbox"
                className="check"
                checked={team.permissions.createMissions}
                disabled={disabled}
                onChange={(event) =>
                  onPermissions(team.id, { ...team.permissions, createMissions: event.target.checked })
                }
              />
              可建立本隊任務
            </label>
            <label className="row">
              <input
                type="checkbox"
                className="check"
                checked={team.permissions.editShared}
                disabled={disabled}
                onChange={(event) =>
                  onPermissions(team.id, { ...team.permissions, editShared: event.target.checked })
                }
              />
              可編輯、刪除主辦任務（影響所有共用的隊伍）
            </label>
            <details>
              <summary>任務進度（{visible.length} 個任務）</summary>
              {members.length === 0 ? (
                <p className="muted">還沒有特工。</p>
              ) : (
                <ul className="progress">
                  {members.map((agent) => {
                    const done = visible.filter((mission) =>
                      arrivals.some(
                        (arrival) => arrival.agentId === agent.id && arrival.missionId === mission.id,
                      ),
                    )
                    return (
                      <li key={agent.id}>
                        <strong>{agent.nickname}</strong>（{done.length}/{visible.length}）
                        {done.length > 0 && `：${done.map((mission) => mission.name).join('、')}`}
                      </li>
                    )
                  })}
                </ul>
              )}
            </details>
          </li>
        )
      })}
    </ul>
  )
}
