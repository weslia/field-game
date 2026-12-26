import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'

import { getDistanceMeters, type Coordinate } from '../../shared/geo.ts'
import {
  CLOSE_CODES,
  normalizeRoomCode,
  type AgentRoomView,
  type ServerMessage,
} from '../../shared/protocol.ts'
import Compass from '../agent/Compass.tsx'
import { getGuidance, INITIAL_GUIDANCE, type Guidance } from '../agent/guidance.ts'
import {
  requestOrientationPermission,
  useCompassHeading,
  useLocation,
  useWakeLock,
  type LocationFix,
} from '../agent/useSensors.ts'
import { forgetAgentIdentity, loadAgentIdentity, saveAgentIdentity } from '../net/storage.ts'
import { useRoom } from '../net/useRoom.ts'
import { playSound, unlockAudio } from '../ui/sound.ts'

const CLOSED_MESSAGES: Record<number, string> = {
  [CLOSE_CODES.ended]: '活動已結束，感謝參與！',
  [CLOSE_CODES.kicked]: '指揮官已將你移出房間。',
  [CLOSE_CODES.notFound]: '房間不存在或已過期。',
  [CLOSE_CODES.replaced]: '你已在另一個分頁或裝置上開啟任務。',
  [CLOSE_CODES.full]: '房間人數已滿。',
}

function AgentPage() {
  const code = normalizeRoomCode(useParams().code ?? '')
  const [identity] = useState(() => loadAgentIdentity(code))

  if (!identity) return <Navigate to={`/join/${code}`} replace />

  return <Mission code={code} nickname={identity.nickname} />
}

function Mission({ code, nickname }: { code: string; nickname: string }) {
  const navigate = useNavigate()
  const [started, setStarted] = useState(false)
  const [view, setView] = useState<AgentRoomView | null>(null)
  const { fix, error: locationError } = useLocation(started)
  const compassHeading = useCompassHeading(started)
  const wakeLockSupported = useWakeLock(started)

  const hello = useCallback(() => {
    const identity = loadAgentIdentity(code)
    return { type: 'hello', role: 'agent', nickname, token: identity?.token } as const
  }, [code, nickname])

  const onMessage = useCallback(
    (message: ServerMessage) => {
      if (message.type === 'welcomeAgent') {
        saveAgentIdentity(code, { nickname, token: message.token })
        setView(message.view)
      } else if (message.type === 'view') {
        setView(message.view)
      }
    },
    [code, nickname],
  )

  const { status, closeCode, send } = useRoom({ code, enabled: started, hello, onMessage })
  usePositionReports(fix, status === 'open', send)

  // 導引結果需要參考前一次（避免燈號與邊界警示閃爍），在輸入改變時更新
  const [tracked, setTracked] = useState<{
    view: AgentRoomView | null
    fix: LocationFix | null
    guidance: Guidance
  }>({ view: null, fix: null, guidance: INITIAL_GUIDANCE })

  if (tracked.view !== view || tracked.fix !== fix) {
    setTracked({ view, fix, guidance: getGuidance(view, fix, tracked.guidance) })
  }
  const { guidance } = tracked

  useGuidanceSounds(guidance)

  useEffect(() => {
    const roomGone = closeCode === CLOSE_CODES.ended || closeCode === CLOSE_CODES.notFound
    // 被移除的裝置要重新填寫暱稱才能再加入
    if (roomGone || closeCode === CLOSE_CODES.kicked) forgetAgentIdentity(code)
  }, [closeCode, code])

  async function start() {
    unlockAudio()
    await requestOrientationPermission()
    setStarted(true)
  }

  function leave() {
    if (!window.confirm('確定要離開任務嗎？')) return
    send({ type: 'leave' })
    forgetAgentIdentity(code)
    navigate('/')
  }

  if (closeCode !== null) {
    return (
      <main className="page stack">
        <div className="card stack">
          <h1>{CLOSED_MESSAGES[closeCode] ?? '連線已中斷。'}</h1>
          <Link className="button primary" to="/">
            回到首頁
          </Link>
        </div>
      </main>
    )
  }

  if (!started) {
    return (
      <main className="page stack">
        <div className="card stack">
          <h1>準備出發，{nickname}</h1>
          <p>
            任務中會使用你的<strong>定位與手機方向</strong>。指揮官可以在地圖上看到你的位置。
          </p>
          <p className="muted">
            請保持這個畫面開啟、不要鎖屏，否則定位會中斷。建議攜帶行動電源，並隨時注意周遭安全。
          </p>
          <button className="button primary" type="button" onClick={start}>
            同意並開始任務
          </button>
          <Link className="button" to="/">
            先不要
          </Link>
        </div>
      </main>
    )
  }

  const heading = compassHeading ?? fix?.course ?? null
  const angle = guidance.bearing === null ? null : (guidance.bearing - (heading ?? 0) + 360) % 360
  const banner = getBanner(guidance, view)

  return (
    <main className="agent">
      <header className="row">
        <span className="chip">{nickname}</span>
        <span className="chip">房號 {code}</span>
        <span className={`chip ${status === 'open' ? 'good' : 'warn'}`}>
          {status === 'open' ? '已連線' : '連線中…'}
        </span>
        <span className="grow" />
        <button className="button small" type="button" onClick={leave}>
          離開
        </button>
      </header>

      <section className="banner" data-tone={banner.tone} aria-live="assertive">
        <h2>{banner.title}</h2>
        <p>{banner.detail}</p>
      </section>

      <Compass
        angle={angle}
        north={(360 - (heading ?? 0)) % 360}
        mode={guidance.mode}
        level={guidance.level}
      />

      <div
        className="lamps"
        role="meter"
        aria-label="接近程度"
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={guidance.level}
      >
        {[1, 2, 3, 4, 5].map((lamp) => (
          <span key={lamp} className={lamp <= guidance.level ? 'lamp on' : 'lamp'} />
        ))}
      </div>

      {locationError && (
        <p className="banner" data-tone="warn" role="alert">
          {locationError}
        </p>
      )}
      {fix && compassHeading === null && (
        <p className="muted">
          {fix.course === null
            ? '讀不到電子羅盤：畫面上方視為北方，走幾步後會自動校正。'
            : '讀不到電子羅盤：依你的行進方向指示。'}
        </p>
      )}
      {fix && fix.accuracy > 30 && <p className="muted">定位訊號較弱，方向可能不準。</p>}
      {!wakeLockSupported && (
        <p className="muted">此瀏覽器無法保持螢幕常亮，請手動關閉自動鎖定。</p>
      )}

      {view && view.missions.length > 0 && (
        <section className="card stack">
          <h2>任務清單</h2>
          <ul className="list">
            {view.missions.map((mission) => (
              <li
                key={mission.id}
                className={mission.id === view.current?.id ? 'item current' : 'item'}
              >
                <span>
                  {mission.completed ? '✅ ' : ''}
                  {mission.name}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

function getBanner(guidance: Guidance, view: AgentRoomView | null) {
  const name = view?.current?.name ?? ''
  const nearEdge = guidance.zone === 'near'

  switch (guidance.mode) {
    case 'locating':
      return { tone: 'info', title: '定位中…', detail: '請到空曠處等待訊號。' }
    case 'return':
      return { tone: 'danger', title: '超出活動範圍！', detail: '跟著紅色指針回到範圍內。' }
    case 'arrived':
      return {
        tone: nearEdge ? 'warn' : 'success',
        title: `抵達「${name}」！`,
        detail: nearEdge ? '注意：你靠近活動範圍邊界。' : '已通知指揮官，等待下一個任務。',
      }
    case 'standby':
      return {
        tone: nearEdge ? 'warn' : 'info',
        title: '待命中',
        detail: nearEdge ? '你靠近活動範圍邊界了。' : '等待指揮官指定任務。',
      }
    case 'mission':
      return nearEdge
        ? { tone: 'warn', title: '接近範圍邊界', detail: `目前任務：${name}` }
        : { tone: 'info', title: name, detail: '朝指針方向前進。' }
  }
}

function useGuidanceSounds({ mode, zone, missionId }: Guidance) {
  useEffect(() => {
    if (mode === 'arrived') playSound('arrive')
  }, [mode, missionId])

  useEffect(() => {
    if (zone === 'outside') playSound('warning')
    else if (zone === 'near') playSound('notice')
  }, [zone])

  useEffect(() => {
    if (missionId) playSound('notice')
  }, [missionId])
}

/** 移動時較常回報，靜止時保持心跳 */
function usePositionReports(
  fix: LocationFix | null,
  connected: boolean,
  send: ReturnType<typeof useRoom>['send'],
) {
  const fixRef = useRef(fix)

  useEffect(() => {
    fixRef.current = fix
  }, [fix])

  useEffect(() => {
    if (!connected) return

    let last: { position: Coordinate; at: number } | null = null

    function report() {
      const current = fixRef.current
      const now = Date.now()
      // 太舊的定位不再回報，讓指揮官看得出失聯
      if (!current || now - current.receivedAt > 60000) return

      if (last) {
        const elapsed = now - last.at
        const moved = getDistanceMeters(last.position, current.position)
        if (elapsed < 2500 || (moved < 3 && elapsed < 5000)) return
      }

      const sent = send({
        type: 'position',
        position: current.position,
        accuracy: current.accuracy,
      })
      if (sent) last = { position: current.position, at: now }
    }

    report()
    const timer = window.setInterval(report, 500)
    return () => window.clearInterval(timer)
  }, [connected, send])
}

export default AgentPage
