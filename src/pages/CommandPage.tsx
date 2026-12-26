import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import type { Coordinate } from '../../shared/geo.ts'
import {
  CLOSE_CODES,
  DEFAULT_ARRIVAL_RADIUS,
  MAX_AREA_POINTS,
  MAX_MISSIONS,
  normalizeRoomCode,
  parseConfig,
  type ActivityConfig,
  type AgentSnapshot,
  type Arrival,
  type CommanderState,
  type ServerMessage,
} from '../../shared/protocol.ts'
import AgentPanel from '../commander/AgentPanel.tsx'
import MapView from '../commander/MapView.tsx'
import MissionPanel from '../commander/MissionPanel.tsx'
import RoomPanel from '../commander/RoomPanel.tsx'
import {
  forgetRoom,
  loadCommanderKey,
  loadDraft,
  saveCommanderKey,
  saveDraft,
} from '../net/storage.ts'
import { useRoom } from '../net/useRoom.ts'
import { playSound, unlockAudio } from '../ui/sound.ts'
import { useToasts } from '../ui/useToasts.ts'

type Tab = 'missions' | 'area' | 'agents' | 'room'

type Live = {
  globalMissionId: string | null
  agents: Record<string, AgentSnapshot>
  arrivals: Arrival[]
}

const EMPTY_LIVE: Live = { globalMissionId: null, agents: {}, arrivals: [] }
const AGENT_FLUSH_MS = 500

function CommandPage() {
  const params = useParams()
  const code = params.code ? normalizeRoomCode(params.code) : null

  return <Command key={code ?? 'draft'} code={code} />
}

function Command({ code }: { code: string | null }) {
  const navigate = useNavigate()
  const [key] = useState(() => (code ? loadCommanderKey(code) : null))
  const [config, setConfig] = useState<ActivityConfig>(loadDraft)
  const [live, setLive] = useState<Live>(EMPTY_LIVE)
  const [tab, setTab] = useState<Tab>(code ? 'room' : 'missions')
  const [editingArea, setEditingArea] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [focus, setFocus] = useState<Coordinate | null>(null)
  const [celebrating, setCelebrating] = useState<string[]>([])
  const [clock, setClock] = useState(() => Date.now())
  const [serverOffset, setServerOffset] = useState(0)
  const { toasts, push } = useToasts()
  // 上百位特工頻繁回報，先暫存再批次更新畫面
  const pendingRef = useRef(new Map<string, AgentSnapshot>())
  const zonesRef = useRef(new Map<string, AgentSnapshot['zone']>())
  const namesRef = useRef({ agents: new Map<string, string>(), missions: config.missions })

  useEffect(() => {
    namesRef.current.missions = config.missions
  }, [config.missions])

  const applyState = useCallback((state: CommanderState, serverTime: number) => {
    const next = { area: state.area, missions: state.missions }
    setServerOffset(serverTime - Date.now())
    setConfig(next)
    saveDraft(next)
    pendingRef.current.clear()
    state.agents.forEach((agent) => {
      namesRef.current.agents.set(agent.id, agent.nickname)
      zonesRef.current.set(agent.id, agent.zone)
    })
    setLive({
      globalMissionId: state.globalMissionId,
      agents: Object.fromEntries(state.agents.map((agent) => [agent.id, agent])),
      arrivals: state.arrivals,
    })
  }, [])

  const hello = useCallback(
    () => ({ type: 'hello', role: 'commander', key: key ?? '' }) as const,
    [key],
  )

  const onMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case 'welcomeCommander':
        case 'state':
          applyState(message.state, message.serverTime)
          break
        case 'agent': {
          const { agent } = message
          setServerOffset(message.serverTime - Date.now())
          namesRef.current.agents.set(agent.id, agent.nickname)
          if (agent.zone === 'outside' && zonesRef.current.get(agent.id) !== 'outside') {
            push(`⚠️ ${agent.nickname} 超出活動範圍`, 'bad')
            playSound('warning')
          }
          zonesRef.current.set(agent.id, agent.zone)
          pendingRef.current.set(agent.id, agent)
          break
        }
        case 'agentRemoved':
          pendingRef.current.delete(message.agentId)
          setLive((current) => {
            const agents = { ...current.agents }
            delete agents[message.agentId]
            return { ...current, agents }
          })
          break
        case 'arrival': {
          const { arrival } = message
          const agent = namesRef.current.agents.get(arrival.agentId) ?? '特工'
          const mission = namesRef.current.missions.find((item) => item.id === arrival.missionId)
          setLive((current) => ({ ...current, arrivals: [...current.arrivals, arrival] }))
          push(`🎉 ${agent} 抵達「${mission?.name ?? '任務地點'}」`)
          playSound('arrive')
          setCelebrating((ids) => [...ids, arrival.missionId])
          window.setTimeout(() => setCelebrating((ids) => ids.slice(1)), 5000)
          break
        }
      }
    },
    [applyState, push],
  )

  const enabled = code !== null && key !== null
  const { status, closeCode, send } = useRoom({ code: code ?? '', enabled, hello, onMessage })
  const disabled = code !== null && status !== 'open'

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (pendingRef.current.size === 0) return
      const updates = Object.fromEntries(pendingRef.current)
      pendingRef.current.clear()
      setLive((current) => ({ ...current, agents: { ...current.agents, ...updates } }))
    }, AGENT_FLUSH_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (code && (closeCode === CLOSE_CODES.ended || closeCode === CLOSE_CODES.notFound)) {
      forgetRoom(code)
    }
  }, [closeCode, code])

  function updateConfig(next: ActivityConfig) {
    setConfig(next)
    saveDraft(next)
    if (code) send({ type: 'setConfig', config: next })
  }

  function changeArea(area: Coordinate[]) {
    if (area.length > MAX_AREA_POINTS) {
      return push(`範圍最多 ${MAX_AREA_POINTS} 個頂點`, 'bad')
    }
    updateConfig({ ...config, area })
  }

  function placeMission(position: Coordinate) {
    setPlacing(false)
    if (config.missions.length >= MAX_MISSIONS) return push('任務數量已達上限', 'bad')

    const mission = {
      id: crypto.randomUUID(),
      name: `任務 ${config.missions.length + 1}`,
      position,
      radius: DEFAULT_ARRIVAL_RADIUS,
    }
    updateConfig({ ...config, missions: [...config.missions, mission] })
    setTab('missions')
  }

  async function createRoom() {
    setCreating(true)
    try {
      const response = await fetch('/api/rooms', { method: 'POST', body: JSON.stringify(config) })
      if (!response.ok) throw new Error()
      const room = (await response.json()) as { code: string; key: string }
      saveCommanderKey(room.code, room.key)
      navigate(`/command/${room.code}`)
    } catch {
      push('開房失敗，請確認網路後再試一次', 'bad')
      setCreating(false)
    }
  }

  function exportConfig() {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'field-game-activity.json'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  async function importConfig(file: File) {
    let imported: ActivityConfig | null = null
    try {
      imported = parseConfig(JSON.parse(await file.text()))
    } catch {
      // 不是 JSON
    }
    if (!imported) return push('這不是有效的活動檔', 'bad')

    setEditingArea(false)
    updateConfig(imported)
    push('已匯入活動內容')
  }

  function selectTab(next: Tab) {
    setTab(next)
    setPlacing(false)
    if (next !== 'area') setEditingArea(false)
  }

  if (code && (!key || closeCode !== null)) {
    const reason =
      closeCode === CLOSE_CODES.ended
        ? '活動已結束，房間資料已刪除。'
        : closeCode === CLOSE_CODES.notFound
          ? '房間不存在或已過期。'
          : '這台裝置沒有這個房間的指揮官權限。'

    return (
      <main className="page stack">
        <div className="card stack">
          <h1>{reason}</h1>
          <p className="muted">任務與範圍仍保存在開房的裝置上，可以直接開新房間。</p>
          <Link className="button primary" to="/command">
            規劃新活動
          </Link>
          <Link className="button" to="/">
            回到首頁
          </Link>
        </div>
      </main>
    )
  }

  const serverNow = clock + serverOffset
  const agents = Object.values(live.agents)
  const tabs: [Tab, string][] = [
    ['missions', '任務'],
    ['area', '範圍'],
    ...(code ? [['agents', `特工 ${agents.length}`] as [Tab, string]] : []),
    ['room', code ? '房間' : '開房'],
  ]

  return (
    <main className="command" onPointerDown={unlockAudio}>
      <section className="map-area">
        <MapView
          area={config.area}
          missions={config.missions}
          currentId={live.globalMissionId}
          celebrating={celebrating}
          agents={agents}
          serverNow={serverNow}
          editingArea={editingArea}
          placing={placing}
          focus={focus}
          onAreaChange={changeArea}
          onPlace={placeMission}
          onMoveMission={(id, position) =>
            updateConfig({
              ...config,
              missions: config.missions.map((item) =>
                item.id === id ? { ...item, position } : item,
              ),
            })
          }
        />
        {placing && <p className="map-hint">點一下地圖放置任務</p>}
        {editingArea && (
          <p className="map-hint">
            {config.area.length ? '拖曳頂點調整範圍' : '依序點出邊界，點回起點完成'}
          </p>
        )}
      </section>

      <aside className="panel">
        <header className="panel-header">
          <Link className="button small icon" to="/" aria-label="回到首頁">
            <ArrowLeft size={18} />
          </Link>
          <h2 className="grow">指揮台</h2>
          {code && (
            <span className={`chip ${status === 'open' ? 'good' : 'warn'}`}>
              {status === 'open' ? `房號 ${code}` : '連線中…'}
            </span>
          )}
        </header>

        <nav className="panel-tabs">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'button small active' : 'button small'}
              aria-pressed={tab === id}
              onClick={() => selectTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="panel-body">
          {tab === 'missions' && (
            <MissionPanel
              missions={config.missions}
              currentId={live.globalMissionId}
              live={code !== null}
              disabled={disabled}
              placing={placing}
              onTogglePlacing={() => setPlacing((value) => !value)}
              onUpdate={(mission) =>
                updateConfig({
                  ...config,
                  missions: config.missions.map((item) =>
                    item.id === mission.id ? mission : item,
                  ),
                })
              }
              onRemove={(id) =>
                updateConfig({
                  ...config,
                  missions: config.missions.filter((item) => item.id !== id),
                })
              }
              onAssignAll={(missionId) => send({ type: 'setGlobalMission', missionId })}
            />
          )}

          {tab === 'area' && (
            <div className="stack">
              <button
                className={editingArea ? 'button active' : 'button primary'}
                type="button"
                disabled={disabled}
                onClick={() => setEditingArea((value) => !value)}
              >
                {editingArea ? '完成編輯' : config.area.length ? '編輯範圍' : '畫活動範圍'}
              </button>
              <button
                className="button"
                type="button"
                disabled={disabled || config.area.length === 0}
                onClick={() => {
                  if (!window.confirm('清除活動範圍？')) return
                  setEditingArea(false)
                  updateConfig({ ...config, area: [] })
                }}
              >
                清除範圍
              </button>
              <p className="muted">
                特工接近邊界會收到提醒；超出範圍時，指南針會優先引導返回。
              </p>
            </div>
          )}

          {tab === 'agents' && (
            <AgentPanel
              agents={agents}
              missions={config.missions}
              arrivals={live.arrivals}
              globalMissionId={live.globalMissionId}
              serverNow={serverNow}
              disabled={disabled}
              onAssign={(agentId, missionId) => send({ type: 'assign', agentId, missionId })}
              onKick={(agentId) => send({ type: 'kick', agentId })}
              onLocate={setFocus}
            />
          )}

          {tab === 'room' && (
            <RoomPanel
              code={code}
              disabled={disabled}
              creating={creating}
              onCreate={createRoom}
              onEnd={() => {
                if (window.confirm('結束活動？所有特工會離線，房間資料立即刪除。')) {
                  send({ type: 'endRoom' })
                }
              }}
              onExport={exportConfig}
              onImport={importConfig}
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
