import { LocateFixed } from 'lucide-react'

import type { Coordinate } from '../../shared/geo.ts'
import type { AgentSnapshot, Arrival, Mission } from '../../shared/protocol.ts'
import { formatAge, getAgentStatus, STATUS_LABELS, type AgentStatus } from './status.ts'

type AgentPanelProps = {
  agents: AgentSnapshot[]
  missions: Mission[]
  arrivals: Arrival[]
  selectedIds: ReadonlySet<string>
  /** 選取「全隊」時，指派也會套用到之後加入的特工 */
  wholeTeam: boolean
  boxMode: boolean
  serverNow: number
  disabled: boolean
  onToggle: (agentId: string) => void
  onSelectTeam: () => void
  onClearSelection: () => void
  onToggleBoxMode: () => void
  onAssignMission: (missionId: string | null) => void
  onClearWaypoint: () => void
  onKick: (agentId: string) => void
  onLocate: (position: Coordinate) => void
}

// 需要指揮官注意的排前面
const STATUS_ORDER: AgentStatus[] = ['outside', 'lost', 'near', 'waiting', 'inside']

export default function AgentPanel({
  agents,
  missions,
  arrivals,
  selectedIds,
  wholeTeam,
  boxMode,
  serverNow,
  disabled,
  onToggle,
  onSelectTeam,
  onClearSelection,
  onToggleBoxMode,
  onAssignMission,
  onClearWaypoint,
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
  const missionName = (id: string | null) => missions.find((mission) => mission.id === id)?.name
  const hasTargets = wholeTeam || selectedIds.size > 0

  return (
    <div className="stack">
      <section className="card stack compact">
        <div className="row wrap">
          <strong className="grow">
            {wholeTeam ? '已選：全隊（含之後加入）' : `已選 ${selectedIds.size} 位`}
          </strong>
          <button className="button small" type="button" onClick={onSelectTeam}>
            全隊
          </button>
          <button className="button small" type="button" onClick={onClearSelection}>
            清除選取
          </button>
          <button
            className={boxMode ? 'button small active' : 'button small'}
            type="button"
            aria-pressed={boxMode}
            onClick={onToggleBoxMode}
          >
            框選模式
          </button>
        </div>
        <select
          aria-label="指派任務給已選特工"
          value=""
          disabled={disabled || !hasTargets}
          onChange={(event) => {
            const value = event.target.value
            if (value) onAssignMission(value === 'none' ? null : value)
          }}
        >
          <option value="">指派任務給已選特工…</option>
          <option value="none">（無任務）</option>
          {missions.map((mission) => (
            <option key={mission.id} value={mission.id}>
              {mission.name}
            </option>
          ))}
        </select>
        <button
          className="button small"
          type="button"
          disabled={disabled || !hasTargets}
          onClick={onClearWaypoint}
        >
          清除已選特工的前往點
        </button>
        <p className="muted">
          桌機：Alt＋拖曳框選、右鍵設定前往點。觸控：開啟框選模式後拖曳、長按地圖設定前往點。
          在任務點上設定會自動對準任務點。
        </p>
      </section>

      {rows.length === 0 && (
        <p className="muted">還沒有特工加入。請在「隊伍」分頁產生加入碼。</p>
      )}

      <ul className="list">
        {rows.map(({ agent, status }) => {
          const done = arrivals.filter((item) => item.agentId === agent.id).length
          const selected = wholeTeam || selectedIds.has(agent.id)

          return (
            <li key={agent.id} className={selected ? 'item current' : 'item'}>
              <div className="row wrap">
                <input
                  type="checkbox"
                  className="check"
                  checked={selected}
                  aria-label={`選取 ${agent.nickname}`}
                  onChange={() => onToggle(agent.id)}
                />
                <strong className="grow">{agent.nickname}</strong>
                <span className={`chip ${STATUS_LABELS[status].tone}`}>
                  {STATUS_LABELS[status].text}
                </span>
              </div>
              <div className="row wrap">
                <span className="chip">任務：{missionName(agent.missionId) ?? '無'}</span>
                <span className={agent.waypointReachedAt ? 'chip good' : 'chip'}>
                  {agent.waypoint === null
                    ? '無前往點'
                    : agent.waypointReachedAt
                      ? '已抵達前往點'
                      : '前往中'}
                </span>
                <span className="chip">
                  完成 {done}/{missions.length}
                </span>
              </div>
              <div className="row">
                <span className="muted grow">
                  {formatAge(agent.lastSeen, serverNow)}
                  {agent.accuracy !== null && `・精度約 ${Math.round(agent.accuracy)} 公尺`}
                </span>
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
    </div>
  )
}
