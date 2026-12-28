import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'

import { getDistanceMeters, type Coordinate } from '../../shared/geo.ts'
import {
  CLOSE_CODES,
  type AgentView,
  type ClientMessage,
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
import {
  forgetAgentIdentity,
  loadAgentIdentity,
  saveAgentIdentity,
  type AgentIdentity,
} from '../net/storage.ts'
import { useGame } from '../net/useGame.ts'
import { playSound, unlockAudio } from '../ui/sound.ts'

const NOTICE_MS = 8000

const CLOSED_MESSAGES: Record<number, string> = {
  [CLOSE_CODES.ended]: '隊伍已解散或活動已結束，感謝參與！',
  [CLOSE_CODES.kicked]: '指揮官已將你移出隊伍。',
  [CLOSE_CODES.notFound]: '找不到你的特工身分，請重新加入。',
  [CLOSE_CODES.badJoinCode]: '加入碼已過期或無效，請向指揮官索取新的加入碼。',
  [CLOSE_CODES.replaced]: '你已在另一個分頁或裝置上開啟任務。',
  [CLOSE_CODES.full]: '活動人數已滿。',
}
// 這些情況下這台裝置的特工身分已失效
const FORGET_CODES: number[] = [
  CLOSE_CODES.ended,
  CLOSE_CODES.kicked,
  CLOSE_CODES.notFound,
  CLOSE_CODES.badJoinCode,
]

function AgentPage() {
  const [identity] = useState(loadAgentIdentity)

  if (!identity) return <Navigate to="/join" replace />

  return <Mission identity={identity} />
}

function Mission({ identity }: { identity: AgentIdentity }) {
  const navigate = useNavigate()
  const [started, setStarted] = useState(false)
  const [view, setView] = useState<AgentView | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { fix, error: locationError } = useLocation(started)
  const compassHeading = useCompassHeading(started)
  const wakeLockSupported = useWakeLock(started)

  const hello = useCallback((): ClientMessage => {
    const current = loadAgentIdentity() ?? identity
    return current.token
      ? { type: 'hello', role: 'agent', token: current.token }
      : { type: 'hello', role: 'agent', joinCode: current.joinCode ?? '', nickname: current.nickname }
  }, [identity])

  const onMessage = useCallback((message: ServerMessage) => {
    if (message.type === 'welcomeAgent') {
      saveAgentIdentity({
        nickname: message.nickname,
        teamName: message.view.teamName,
        token: message.token,
      })
      setView(message.view)
    } else if (message.type === 'view') {
      setView(message.view)
    } else if (message.type === 'missionArrived') {
      setNotice(message.name)
      playSound('arrive')
    }
  }, [])

  const { status, closeCode, send } = useGame({ enabled: started, hello, onMessage })
  usePositionReports(fix, status === 'open', send)

  // 導引結果需要參考前一次（避免燈號與邊界警示閃爍），在輸入改變時更新
  const [tracked, setTracked] = useState<{
    view: AgentView | null
    fix: LocationFix | null
    guidance: Guidance
  }>({ view: null, fix: null, guidance: INITIAL_GUIDANCE })

  if (tracked.view !== view || tracked.fix !== fix) {
    setTracked({ view, fix, guidance: getGuidance(view, fix, tracked.guidance) })
  }
  const { guidance } = tracked

  useGuidanceSounds(guidance)

  useEffect(() => {
    if (notice === null) return
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (closeCode !== null && FORGET_CODES.includes(closeCode)) forgetAgentIdentity()
  }, [closeCode])

  async function start() {
    unlockAudio()
    await requestOrientationPermission()
    setStarted(true)
  }

  function leave() {
    if (!window.confirm('確定要離開隊伍嗎？')) return
    send({ type: 'leave' })
    forgetAgentIdentity()
    navigate('/')
  }

  if (closeCode !== null) {
    const rejoin = closeCode === CLOSE_CODES.notFound || closeCode === CLOSE_CODES.badJoinCode

    return (
      <main className="page stack">
        <div className="card stack">
          <h1>{CLOSED_MESSAGES[closeCode] ?? '連線已中斷。'}</h1>
          {rejoin && (
            <Link className="button primary" to="/join">
              重新加入
            </Link>
          )}
          <Link className={rejoin ? 'button' : 'button primary'} to="/">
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
          <h1>準備出發，{identity.nickname}</h1>
          <p>
            你即將加入「{identity.teamName}」。任務中會使用你的<strong>定位與手機方向</strong>
            ，指揮官與主辦可以在地圖上看到你的位置。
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
  const banner = getBanner(guidance)

  return (
    <main className="agent">
      <header className="row wrap">
        <span className="chip">{identity.nickname}</span>
        <span className="chip">{view?.teamName ?? identity.teamName}</span>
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

      {notice && (
        <p className="banner" data-tone="success" role="status">
          🎉 已抵達任務：{notice}
        </p>
      )}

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

      <section className="card stack">
        <h2>目前任務</h2>
        {view?.mission ? (
          <p className="row wrap center">
            <strong>{view.mission.name}</strong>
            {view.mission.arrived && <span className="chip good">已抵達任務</span>}
          </p>
        ) : (
          <p className="muted">指揮官還沒有指派任務。</p>
        )}
      </section>
    </main>
  )
}

function getBanner(guidance: Guidance) {
  const nearEdge = guidance.zone === 'near'

  switch (guidance.mode) {
    case 'locating':
      return { tone: 'info', title: '定位中…', detail: '請到空曠處等待訊號。' }
    case 'return':
      return { tone: 'danger', title: '超出活動範圍！', detail: '跟著紅色指針回到範圍內。' }
    case 'arrived':
      return {
        tone: nearEdge ? 'warn' : 'success',
        title: '已抵達前往點',
        detail: nearEdge ? '注意：你靠近活動範圍邊界。' : '已通知指揮官，等待下一步指示。',
      }
    case 'standby':
      return {
        tone: nearEdge ? 'warn' : 'info',
        title: '待命中',
        detail: nearEdge ? '你靠近活動範圍邊界了。' : '等待指揮官指示前往的地點。',
      }
    case 'guiding':
      return nearEdge
        ? { tone: 'warn', title: '接近範圍邊界', detail: '小心不要超出活動範圍。' }
        : { tone: 'info', title: '前往指定地點', detail: '朝指針方向前進。' }
  }
}

function useGuidanceSounds({ mode, zone, target }: Guidance) {
  useEffect(() => {
    if (mode === 'arrived') playSound('arrive')
  }, [mode, target])

  useEffect(() => {
    if (zone === 'outside') playSound('warning')
    else if (zone === 'near') playSound('notice')
  }, [zone])

  useEffect(() => {
    if (target) playSound('notice')
  }, [target])
}

/** 移動時較常回報，靜止時保持心跳 */
function usePositionReports(
  fix: LocationFix | null,
  connected: boolean,
  send: ReturnType<typeof useGame>['send'],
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
