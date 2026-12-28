import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router'

import type { Coordinate, Zone } from '../../shared/geo.ts'
import {
  CLOSE_CODES,
  DEFAULT_ARRIVAL_RADIUS,
  MAX_AREA_POINTS,
  MAX_MISSIONS,
  parseConfig,
  type ActivityConfig,
  type Arrival,
  type Mission,
  type MissionTeams,
  type ServerMessage,
  type TeamSummary,
} from '../../shared/protocol.ts'
import MapView, { type MapMission } from '../commander/MapView.tsx'
import MissionPanel from '../commander/MissionPanel.tsx'
import TeamsPanel from '../organizer/TeamsPanel.tsx'
import { useGame } from '../net/useGame.ts'
import { useLiveAgents } from '../net/useLiveAgents.ts'
import { playSound, unlockAudio } from '../ui/sound.ts'
import { useToasts } from '../ui/useToasts.ts'

type Tab = 'missions' | 'area' | 'teams' | 'activity'

type Live = {
  area: Coordinate[]
  missions: Mission[]
  teams: TeamSummary[]
  arrivals: Arrival[]
}

const EMPTY_LIVE: Live = { area: [], missions: [], teams: [], arrivals: [] }
const TEAM_PALETTE = [
  '#f2c94c',
  '#64c2bd',
  '#e8a3c9',
  '#9fd47f',
  '#f59c6b',
  '#a8b8f0',
  '#d9c4a0',
  '#7fd1e8',
  '#e6e36f',
  '#c9a3e8',
]

function AdminPage() {
  const key = useParams().key ?? ''
  const [live, setLive] = useState<Live>(EMPTY_LIVE)
  const { agents, serverNow, replaceAll, update, remove } = useLiveAgents()
  const [tab, setTab] = useState<Tab>('missions')
  const [editingArea, setEditingArea] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [celebrating, setCelebrating] = useState<string[]>([])
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [batchTeams, setBatchTeams] = useState<MissionTeams>('all')
  const { toasts, push } = useToasts()
  const zonesRef = useRef(new Map<string, Zone>())
  const liveRef = useRef(live)

  useEffect(() => {
    liveRef.current = live
  }, [live])

  const hello = useCallback(() => ({ type: 'hello', role: 'organizer', key }) as const, [key])

  const onMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case 'welcomeOrganizer':
        case 'organizerState': {
          const { agents: list, ...rest } = message.state
          list.forEach((agent) => zonesRef.current.set(agent.id, agent.zone))
          setLive(rest)
          replaceAll(list, message.serverTime)
          break
        }
        case 'agent': {
          const { agent } = message
          if (agent.zone === 'outside' && zonesRef.current.get(agent.id) !== 'outside') {
            const team = liveRef.current.teams.find((item) => item.id === agent.teamId)
            push(`⚠️ ${team?.name ?? ''} ${agent.nickname} 超出活動範圍`, 'bad')
            playSound('warning')
          }
          zonesRef.current.set(agent.id, agent.zone)
          update(agent, message.serverTime)
          break
        }
        case 'agentRemoved':
          remove(message.agentId)
          break
        case 'arrival': {
          const { arrival } = message
          const mission = liveRef.current.missions.find((item) => item.id === arrival.missionId)
          setLive((current) => ({ ...current, arrivals: [...current.arrivals, arrival] }))
          push(`🎉 有特工抵達任務「${mission?.name ?? '任務地點'}」`)
          setCelebrating((ids) => [...ids, arrival.missionId])
          window.setTimeout(() => setCelebrating((ids) => ids.slice(1)), 5000)
          break
        }
      }
    },
    [push, replaceAll, update, remove],
  )

  const { status, closeCode, send } = useGame({ enabled: key !== '', hello, onMessage })
  const disabled = status !== 'open'

  const teamColors = useMemo(
    () =>
      Object.fromEntries(
        [...live.teams]
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((team, index) => [team.id, TEAM_PALETTE[index % TEAM_PALETTE.length]]),
      ),
    [live.teams],
  )
  const mapMissions = useMemo<MapMission[]>(
    () => live.missions.map((mission) => ({ ...mission, editable: true })),
    [live.missions],
  )
  const activeMissionIds = useMemo(
    () => [...new Set(agents.map((agent) => agent.missionId).filter((id) => id !== null))],
    [agents],
  )
  const teamName = (teamId: string) => live.teams.find((team) => team.id === teamId)?.name ?? '?'

  function placeMission(position: Coordinate) {
    setPlacing(false)
    if (live.missions.length >= MAX_MISSIONS) return push('任務數量已達上限', 'bad')
    send({
      type: 'upsertMission',
      mission: {
        id: crypto.randomUUID(),
        name: `任務 ${live.missions.length + 1}`,
        position,
        radius: DEFAULT_ARRIVAL_RADIUS,
        teams: 'all',
      },
    })
  }

  function exportConfig() {
    const config: ActivityConfig = {
      area: live.area,
      missions: live.missions.filter((mission) => mission.ownerTeamId === null),
    }
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'field-game-activity.json'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  async function importConfig(file: File) {
    let config: ActivityConfig | null = null
    try {
      config = parseConfig(JSON.parse(await file.text()))
    } catch {
      // 不是 JSON
    }
    if (!config) return push('這不是有效的活動檔', 'bad')
    if (!window.confirm('匯入會取代目前的範圍與主辦任務（各隊自建的任務會保留），確定嗎？')) return

    setEditingArea(false)
    send({ type: 'importConfig', config })
    push('已匯入活動內容')
  }

  function describeTeams(mission: Mission) {
    if (mission.ownerTeamId) return `「${teamName(mission.ownerTeamId)}」自建，僅該隊可見`
    if (mission.teams === 'all') return '分配給：全部隊伍'
    return `分配給：${mission.teams.map(teamName).join('、') || '（尚未分配）'}`
  }

  if (!key || closeCode === CLOSE_CODES.unauthorized) {
    return (
      <main className="page stack">
        <div className="card stack">
          <h1>網址不正確</h1>
          <p className="muted">請使用主辦專用的完整網址。</p>
        </div>
      </main>
    )
  }

  const tabs: [Tab, string][] = [
    ['missions', `任務 ${live.missions.length}`],
    ['area', '範圍'],
    ['teams', `隊伍 ${live.teams.length}`],
    ['activity', '活動'],
  ]
  const sharedMissions = live.missions.filter((mission) => mission.ownerTeamId === null)

  return (
    <main className="command" onPointerDown={unlockAudio}>
      <section className="map-area">
        <MapView
          area={live.area}
          missions={mapMissions}
          activeMissionIds={activeMissionIds}
          celebrating={celebrating}
          agents={agents}
          teamColors={teamColors}
          serverNow={serverNow}
          editingArea={editingArea}
          placing={placing}
          focus={null}
          onAreaChange={(area) => {
            if (area.length > MAX_AREA_POINTS) return push(`範圍最多 ${MAX_AREA_POINTS} 個頂點`, 'bad')
            send({ type: 'setArea', area })
          }}
          onPlace={placeMission}
          onMoveMission={(id, position) => {
            const mission = live.missions.find((item) => item.id === id)
            if (mission) send({ type: 'upsertMission', mission: { ...mission, position } })
          }}
        />
        {placing && <p className="map-hint">點一下地圖放置任務</p>}
        {editingArea && (
          <p className="map-hint">
            {live.area.length ? '拖曳頂點調整範圍' : '依序點出邊界，點回起點完成'}
          </p>
        )}
      </section>

      <aside className="panel">
        <header className="panel-header">
          <h2 className="grow">主辦後台</h2>
          <span className={`chip ${status === 'open' ? 'good' : 'warn'}`}>
            {status === 'open' ? `特工 ${agents.length}` : '連線中…'}
          </span>
        </header>

        <nav className="panel-tabs">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'button small active' : 'button small'}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id)
                setPlacing(false)
                if (id !== 'area') setEditingArea(false)
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="panel-body">
          {tab === 'missions' && (
            <MissionPanel
              missions={mapMissions}
              canCreate
              disabled={disabled}
              placing={placing}
              emptyText="還沒有任務。任務座標可在地圖上拖曳調整。"
              onTogglePlacing={() => setPlacing((value) => !value)}
              onUpdate={(mission) => send({ type: 'upsertMission', mission })}
              onRemove={(missionId) => send({ type: 'deleteMission', missionId })}
              renderExtra={(mission) => (
                <>
                  <div className="row">
                    {mission.ownerTeamId === null && (
                      <input
                        type="checkbox"
                        className="check"
                        aria-label={`勾選 ${mission.name}`}
                        checked={checked.has(mission.id)}
                        onChange={() =>
                          setChecked((current) => {
                            const next = new Set(current)
                            if (next.has(mission.id)) next.delete(mission.id)
                            else next.add(mission.id)
                            return next
                          })
                        }
                      />
                    )}
                    <span className="muted grow">{describeTeams(mission)}</span>
                  </div>
                  <span className="muted">
                    已抵達 {live.arrivals.filter((item) => item.missionId === mission.id).length} 位特工
                  </span>
                </>
              )}
            >
              {sharedMissions.length > 0 && (
                <section className="card stack compact">
                  <div className="row wrap">
                    <strong className="grow">已勾選 {checked.size} 個主辦任務</strong>
                    <button
                      className="button small"
                      type="button"
                      onClick={() => setChecked(new Set(sharedMissions.map((mission) => mission.id)))}
                    >
                      全選
                    </button>
                    <button className="button small" type="button" onClick={() => setChecked(new Set())}>
                      清除
                    </button>
                  </div>
                  <label className="row">
                    <input
                      type="checkbox"
                      className="check"
                      checked={batchTeams === 'all'}
                      onChange={(event) => setBatchTeams(event.target.checked ? 'all' : [])}
                    />
                    全部隊伍（含之後建立的隊伍）
                  </label>
                  {batchTeams !== 'all' &&
                    live.teams.map((team) => (
                      <label key={team.id} className="row">
                        <input
                          type="checkbox"
                          className="check"
                          checked={batchTeams.includes(team.id)}
                          onChange={(event) =>
                            setBatchTeams(
                              event.target.checked
                                ? [...batchTeams, team.id]
                                : batchTeams.filter((id) => id !== team.id),
                            )
                          }
                        />
                        <span className="team-dot" style={{ background: teamColors[team.id] }} />
                        {team.name}
                      </label>
                    ))}
                  <button
                    className="button"
                    type="button"
                    disabled={disabled || checked.size === 0}
                    onClick={() => {
                      send({ type: 'setMissionTeams', missionIds: [...checked], teams: batchTeams })
                      push(`已更新 ${checked.size} 個任務的分配`)
                      setChecked(new Set())
                    }}
                  >
                    分配給以上隊伍
                  </button>
                </section>
              )}
            </MissionPanel>
          )}

          {tab === 'area' && (
            <div className="stack">
              <button
                className={editingArea ? 'button active' : 'button primary'}
                type="button"
                disabled={disabled}
                onClick={() => setEditingArea((value) => !value)}
              >
                {editingArea ? '完成編輯' : live.area.length ? '編輯範圍' : '畫活動範圍'}
              </button>
              <button
                className="button"
                type="button"
                disabled={disabled || live.area.length === 0}
                onClick={() => {
                  if (!window.confirm('清除活動範圍？')) return
                  setEditingArea(false)
                  send({ type: 'setArea', area: [] })
                }}
              >
                清除範圍
              </button>
              <p className="muted">
                所有隊伍共用這個範圍。特工接近邊界會收到提醒；超出範圍時，指南針會優先引導返回。
              </p>
            </div>
          )}

          {tab === 'teams' && (
            <TeamsPanel
              teams={live.teams}
              agents={agents}
              missions={live.missions}
              arrivals={live.arrivals}
              teamColors={teamColors}
              serverNow={serverNow}
              disabled={disabled}
              onPermissions={(teamId, permissions) =>
                send({ type: 'setPermissions', teamId, permissions })
              }
              onDelete={(team) => {
                if (window.confirm(`刪除隊伍「${team.name}」？隊員會離線，該隊資料立即刪除。`)) {
                  send({ type: 'deleteTeam', teamId: team.id })
                }
              }}
            />
          )}

          {tab === 'activity' && (
            <div className="stack">
              <p className="muted">活動檔包含範圍與主辦任務，可事先準備或留到下次使用。</p>
              <div className="row">
                <button className="button grow" type="button" onClick={exportConfig}>
                  匯出活動檔
                </button>
                <label className="button grow">
                  匯入活動檔
                  <input
                    type="file"
                    accept="application/json,.json"
                    hidden
                    disabled={disabled}
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) void importConfig(file)
                      event.target.value = ''
                    }}
                  />
                </label>
              </div>
              <button
                className="button danger"
                type="button"
                disabled={disabled || live.teams.length === 0}
                onClick={() => {
                  if (
                    window.confirm('結束活動？所有隊伍與特工會被清除並離線；範圍與任務會保留。')
                  ) {
                    send({ type: 'endActivity' })
                  }
                }}
              >
                結束活動
              </button>
              <p className="muted">閒置 24 小時後也會自動清除隊伍與特工。</p>
            </div>
          )}
        </div>
      </aside>

      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <p key={toast.id} className={toast.tone ? 'toast bad' : 'toast'}>
            {toast.text}
          </p>
        ))}
      </div>
    </main>
  )
}

export default AdminPage
