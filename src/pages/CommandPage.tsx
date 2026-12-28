import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'

import type { Coordinate, Zone } from '../../shared/geo.ts'
import {
  CLOSE_CODES,
  DEFAULT_ARRIVAL_RADIUS,
  isTeamId,
  MAX_TEAM_NAME_LENGTH,
  normalizeTeamId,
  normalizeTeamName,
  TEAM_ID_LENGTH,
  type Arrival,
  type ClientMessage,
  type Mission,
  type ServerMessage,
  type TeamSummary,
} from '../../shared/protocol.ts'
import AgentPanel from '../commander/AgentPanel.tsx'
import MapView, { type MapMission } from '../commander/MapView.tsx'
import MissionPanel from '../commander/MissionPanel.tsx'
import TeamPanel from '../commander/TeamPanel.tsx'
import { forgetTeamId, loadTeamId, saveTeamId } from '../net/storage.ts'
import { useGame } from '../net/useGame.ts'
import { useLiveAgents } from '../net/useLiveAgents.ts'
import { playSound, unlockAudio } from '../ui/sound.ts'
import { useToasts } from '../ui/useToasts.ts'

type Tab = 'agents' | 'missions' | 'team'

type Live = {
  area: Coordinate[]
  missions: Mission[]
  team: TeamSummary | null
  arrivals: Arrival[]
}

const EMPTY_LIVE: Live = { area: [], missions: [], team: null, arrivals: [] }

function CommandPage() {
  const [teamId, setTeamId] = useState(loadTeamId)
  // 被其他裝置接手後，可以在這台裝置重新連線接回
  const [session, setSession] = useState(0)

  if (!teamId) {
    return (
      <TeamSetup
        onReady={(id) => {
          saveTeamId(id)
          setTeamId(id)
        }}
      />
    )
  }

  return (
    <Command
      key={`${teamId}:${session}`}
      teamId={teamId}
      onSignOut={() => {
        forgetTeamId()
        setTeamId(null)
      }}
      onRetry={() => setSession((value) => value + 1)}
    />
  )
}

function TeamSetup({ onReady }: { onReady: (teamId: string) => void }) {
  const [name, setName] = useState('')
  const [teamId, setTeamId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    const teamName = normalizeTeamName(name)
    if (!teamName) return setError('請輸入隊名。')

    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/teams', {
        method: 'POST',
        body: JSON.stringify({ name: teamName }),
      })
      if (response.status === 503) return setError('隊伍數量已達上限，請聯絡主辦。')
      if (!response.ok) throw new Error()
      onReady(((await response.json()) as { teamId: string }).teamId)
    } catch {
      setError('建立失敗，請確認網路後再試一次。')
    } finally {
      setBusy(false)
    }
  }

  function resume(event: React.FormEvent) {
    event.preventDefault()
    const id = normalizeTeamId(teamId)
    if (!isTeamId(id)) return setError(`隊伍編號是 ${TEAM_ID_LENGTH} 碼英數字。`)
    onReady(id)
  }

  return (
    <main className="page stack">
      <Link className="button icon" to="/" aria-label="回到首頁">
        <ArrowLeft size={20} />
      </Link>

      <form className="card stack" onSubmit={create}>
        <h1>建立隊伍</h1>
        <label className="stack">
          隊名（特工與主辦看得到）
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_TEAM_NAME_LENGTH}
            autoComplete="off"
          />
        </label>
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? '建立中…' : '建立並取得隊伍編號'}
        </button>
      </form>

      <form className="card stack" onSubmit={resume}>
        <h2>接手既有隊伍</h2>
        <p className="muted">換裝置或清除瀏覽器資料後，輸入隊伍編號繼續指揮。</p>
        <input
          className="room-code"
          value={teamId}
          aria-label="隊伍編號"
          onChange={(event) => setTeamId(normalizeTeamId(event.target.value))}
          maxLength={TEAM_ID_LENGTH}
          autoCapitalize="characters"
          autoComplete="off"
        />
        <button className="button" type="submit">
          接手
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}

type CommandProps = {
  teamId: string
  onSignOut: () => void
  onRetry: () => void
}

function Command({ teamId, onSignOut, onRetry }: CommandProps) {
  const [live, setLive] = useState<Live>(EMPTY_LIVE)
  const { agents, serverNow, replaceAll, update, remove } = useLiveAgents()
  const [tab, setTab] = useState<Tab>('agents')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [wholeTeam, setWholeTeam] = useState(false)
  const [boxMode, setBoxMode] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [focus, setFocus] = useState<Coordinate | null>(null)
  const [celebrating, setCelebrating] = useState<string[]>([])
  const { toasts, push } = useToasts()
  const zonesRef = useRef(new Map<string, Zone>())
  const namesRef = useRef({ agents: new Map<string, string>(), missions: [] as Mission[] })

  useEffect(() => {
    namesRef.current.missions = live.missions
  }, [live.missions])

  const hello = useCallback(() => ({ type: 'hello', role: 'commander', teamId }) as const, [teamId])

  const onMessage = useCallback(
    (message: ServerMessage) => {
      const names = namesRef.current
      switch (message.type) {
        case 'welcomeCommander':
        case 'commanderState': {
          const { agents: list, ...rest } = message.state
          list.forEach((agent) => {
            names.agents.set(agent.id, agent.nickname)
            zonesRef.current.set(agent.id, agent.zone)
          })
          setLive(rest)
          replaceAll(list, message.serverTime)
          break
        }
        case 'agent': {
          const { agent } = message
          names.agents.set(agent.id, agent.nickname)
          if (agent.zone === 'outside' && zonesRef.current.get(agent.id) !== 'outside') {
            push(`⚠️ ${agent.nickname} 超出活動範圍`, 'bad')
            playSound('warning')
          }
          zonesRef.current.set(agent.id, agent.zone)
          update(agent, message.serverTime)
          break
        }
        case 'agentRemoved':
          remove(message.agentId)
          setSelected((current) => {
            const next = new Set(current)
            next.delete(message.agentId)
            return next
          })
          break
        case 'arrival': {
          const { arrival } = message
          const agent = names.agents.get(arrival.agentId) ?? '特工'
          const mission = names.missions.find((item) => item.id === arrival.missionId)
          setLive((current) => ({ ...current, arrivals: [...current.arrivals, arrival] }))
          push(`🎉 ${agent} 抵達任務「${mission?.name ?? '任務地點'}」`)
          playSound('arrive')
          setCelebrating((ids) => [...ids, arrival.missionId])
          window.setTimeout(() => setCelebrating((ids) => ids.slice(1)), 5000)
          break
        }
        case 'waypointReached':
          push(`📍 ${names.agents.get(message.agentId) ?? '特工'} 抵達前往點`)
          playSound('notice')
          break
      }
    },
    [push, replaceAll, update, remove],
  )

  const { status, closeCode, send } = useGame({ enabled: true, hello, onMessage })
  const disabled = status !== 'open'
  const { team } = live

  useEffect(() => {
    if (closeCode === CLOSE_CODES.unauthorized || closeCode === CLOSE_CODES.ended) forgetTeamId()
  }, [closeCode])

  const mapMissions = useMemo<MapMission[]>(
    () =>
      live.missions.map((mission) => ({
        ...mission,
        editable:
          team !== null &&
          (mission.ownerTeamId === team.id
            ? team.permissions.createMissions
            : team.permissions.editShared),
      })),
    [live.missions, team],
  )
  const activeMissionIds = useMemo(
    () => [...new Set(agents.map((agent) => agent.missionId).filter((id) => id !== null))],
    [agents],
  )
  const selectedIds = useMemo(
    () => (wholeTeam ? new Set(agents.map((agent) => agent.id)) : selected),
    [wholeTeam, agents, selected],
  )

  function assign(patch: Pick<Extract<ClientMessage, { type: 'assign' }>, 'missionId' | 'waypoint'>) {
    if (!wholeTeam && selected.size === 0) {
      push('請先選取特工（Alt＋拖曳框選，或在「特工」分頁勾選）', 'bad')
      return false
    }
    return send({ type: 'assign', agentIds: wholeTeam ? 'all' : [...selected], ...patch })
  }

  function setWaypoint(position: Coordinate) {
    if (assign({ waypoint: position })) {
      push(wholeTeam ? '已設定全隊的前往點' : `已設定 ${selected.size} 位特工的前往點`)
    }
  }

  function toggle(agentId: string) {
    const base = wholeTeam ? new Set(agents.map((agent) => agent.id)) : new Set(selected)
    if (base.has(agentId)) base.delete(agentId)
    else base.add(agentId)
    setWholeTeam(false)
    setSelected(base)
  }

  function placeMission(position: Coordinate) {
    setPlacing(false)
    const count = live.missions.filter((mission) => mission.ownerTeamId === teamId).length
    send({
      type: 'upsertMission',
      mission: {
        id: crypto.randomUUID(),
        name: `本隊任務 ${count + 1}`,
        position,
        radius: DEFAULT_ARRIVAL_RADIUS,
      },
    })
  }

  if (closeCode !== null) {
    const screens: Record<number, { title: string; retry: boolean }> = {
      [CLOSE_CODES.unauthorized]: { title: '找不到這個隊伍編號，隊伍可能已被刪除。', retry: false },
      [CLOSE_CODES.ended]: { title: '隊伍已解散，或主辦已結束活動。', retry: false },
      [CLOSE_CODES.replaced]: { title: '隊伍已在另一台裝置接手指揮。', retry: true },
    }
    const screen = screens[closeCode] ?? { title: '連線已中斷。', retry: true }

    return (
      <main className="page stack">
        <div className="card stack">
          <h1>{screen.title}</h1>
          {screen.retry && (
            <button className="button primary" type="button" onClick={onRetry}>
              在這台裝置重新接手
            </button>
          )}
          <button className="button" type="button" onClick={onSignOut}>
            {screen.retry ? '在這台裝置登出' : '建立或接手其他隊伍'}
          </button>
          <Link className="button" to="/">
            回到首頁
          </Link>
        </div>
      </main>
    )
  }

  const tabs: [Tab, string][] = [
    ['agents', `特工 ${agents.length}`],
    ['missions', `任務 ${live.missions.length}`],
    ['team', '隊伍'],
  ]

  return (
    <main className="command" onPointerDown={unlockAudio}>
      <section className="map-area">
        <MapView
          area={live.area}
          missions={mapMissions}
          activeMissionIds={activeMissionIds}
          celebrating={celebrating}
          agents={agents}
          serverNow={serverNow}
          editingArea={false}
          placing={placing}
          focus={focus}
          selection={{
            selectedIds,
            boxMode,
            onSelect: (ids, additive) => {
              const base = additive ? [...selectedIds] : []
              setWholeTeam(false)
              setSelected(new Set([...base, ...ids]))
            },
            onToggle: toggle,
            onWaypoint: setWaypoint,
          }}
          onPlace={placeMission}
          onMoveMission={(id, position) => {
            const mission = live.missions.find((item) => item.id === id)
            if (mission) send({ type: 'upsertMission', mission: { ...mission, position } })
          }}
        />
        {placing && <p className="map-hint">點一下地圖放置任務</p>}
        {boxMode && <p className="map-hint">框選模式：拖曳選取特工，再按一次「框選模式」恢復移動地圖</p>}
      </section>

      <aside className="panel">
        <header className="panel-header">
          <Link className="button small icon" to="/" aria-label="回到首頁">
            <ArrowLeft size={18} />
          </Link>
          <h2 className="grow">{team?.name ?? '指揮台'}</h2>
          <span className={`chip ${status === 'open' ? 'good' : 'warn'}`}>
            {status === 'open' ? '已連線' : '連線中…'}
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
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="panel-body">
          {tab === 'agents' && (
            <AgentPanel
              agents={agents}
              missions={live.missions}
              arrivals={live.arrivals}
              selectedIds={selected}
              wholeTeam={wholeTeam}
              boxMode={boxMode}
              serverNow={serverNow}
              disabled={disabled}
              onToggle={toggle}
              onSelectTeam={() => {
                setWholeTeam(true)
                setSelected(new Set())
              }}
              onClearSelection={() => {
                setWholeTeam(false)
                setSelected(new Set())
              }}
              onToggleBoxMode={() => setBoxMode((value) => !value)}
              onAssignMission={(missionId) => assign({ missionId })}
              onClearWaypoint={() => assign({ waypoint: null })}
              onKick={(agentId) => send({ type: 'kick', agentId })}
              onLocate={setFocus}
            />
          )}

          {tab === 'missions' && (
            <MissionPanel
              missions={mapMissions}
              canCreate={team?.permissions.createMissions ?? false}
              disabled={disabled}
              placing={placing}
              emptyText="主辦還沒有分配任務給本隊。"
              onTogglePlacing={() => setPlacing((value) => !value)}
              onUpdate={(mission) => send({ type: 'upsertMission', mission })}
              onRemove={(missionId) => send({ type: 'deleteMission', missionId })}
              renderExtra={(mission) => {
                const done = live.arrivals.filter((item) => item.missionId === mission.id).length
                return (
                  <>
                    <div className="row wrap">
                      <span className="chip">{mission.ownerTeamId ? '本隊任務' : '主辦任務'}</span>
                      <span className="chip">
                        已抵達 {done}/{agents.length} 位
                      </span>
                    </div>
                    <div className="row">
                      <button
                        className="button small grow"
                        type="button"
                        disabled={disabled}
                        onClick={() => assign({ missionId: mission.id })}
                      >
                        指派給已選
                      </button>
                      <button
                        className="button small grow"
                        type="button"
                        disabled={disabled}
                        onClick={() => setWaypoint({ ...mission.position })}
                      >
                        前往點設在此
                      </button>
                    </div>
                  </>
                )
              }}
            >
              <p className="muted">
                特工只看得到被指派的任務名稱；指南針指向你設定的前往點。
                {team?.permissions.createMissions ? '' : '建立任務需要主辦開放權限。'}
              </p>
            </MissionPanel>
          )}

          {tab === 'team' && team && (
            <TeamPanel
              team={team}
              serverNow={serverNow}
              disabled={disabled}
              onNewJoinCode={() => send({ type: 'newJoinCode' })}
              onSignOut={onSignOut}
              onDisband={() => {
                if (window.confirm('解散隊伍？所有隊員會離線，本隊資料立即刪除。')) {
                  send({ type: 'disbandTeam' })
                }
              }}
            />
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

export default CommandPage
