import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'

import { JOIN_CODE_TTL_MS, type TeamSummary } from '../../shared/protocol.ts'

type TeamPanelProps = {
  team: TeamSummary
  serverNow: number
  disabled: boolean
  onNewJoinCode: () => void
  onSignOut: () => void
  onDisband: () => void
}

export default function TeamPanel({
  team,
  serverNow,
  disabled,
  onNewJoinCode,
  onSignOut,
  onDisband,
}: TeamPanelProps) {
  const [showId, setShowId] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const remaining = team.joinCode ? team.joinCode.expiresAt - serverNow : 0
  const joinCode = remaining > 0 ? team.joinCode!.code : null
  const joinUrl = joinCode ? `${location.origin}/join/${joinCode}` : ''

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text)
    setCopied(label)
  }

  return (
    <div className="stack">
      <h2>{team.name}</h2>

      <section className="card stack compact">
        <h3>加入碼</h3>
        {joinCode ? (
          <>
            <p className="muted">特工掃描 QR code，或在首頁「特工」輸入加入碼：</p>
            <p className="room-code">{joinCode}</p>
            <p className="muted" aria-live="polite">
              剩下 {formatCountdown(remaining)}，過期後已加入的特工不受影響
            </p>
            <div className="qr">
              <QRCodeSVG value={joinUrl} size={200} fgColor="#22333b" title="加入隊伍" />
            </div>
            <div className="row">
              <button className="button grow" type="button" onClick={() => copy('link', joinUrl)}>
                {copied === 'link' ? '已複製連結' : '複製加入連結'}
              </button>
              <button
                className="button grow"
                type="button"
                disabled={disabled}
                onClick={onNewJoinCode}
              >
                重新產生
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">加入碼 5 分鐘內有效，可供多位特工使用；重新產生後舊碼立即失效。</p>
            <button className="button primary" type="button" disabled={disabled} onClick={onNewJoinCode}>
              產生加入碼
            </button>
          </>
        )}
      </section>

      <section className="card stack compact">
        <h3>隊伍編號</h3>
        <p className="muted">
          換裝置時輸入這組編號即可接手指揮，原裝置會被登出。主辦看得到，<strong>請勿告訴特工</strong>。
        </p>
        <p className="room-code">{showId ? team.id : '••••••••'}</p>
        <div className="row">
          <button className="button grow" type="button" onClick={() => setShowId((value) => !value)}>
            {showId ? '隱藏' : '顯示'}
          </button>
          <button className="button grow" type="button" onClick={() => copy('id', team.id)}>
            {copied === 'id' ? '已複製' : '複製編號'}
          </button>
        </div>
      </section>

      <section className="card stack compact">
        <h3>主辦給予的權限</h3>
        <div className="row wrap">
          <span className={team.permissions.createMissions ? 'chip good' : 'chip'}>
            {team.permissions.createMissions ? '可' : '不可'}建立本隊任務
          </span>
          <span className={team.permissions.editShared ? 'chip good' : 'chip'}>
            {team.permissions.editShared ? '可' : '不可'}編輯主辦任務
          </span>
        </div>
      </section>

      <button
        className="button"
        type="button"
        onClick={() => {
          if (window.confirm('在這台裝置登出？隊伍會繼續存在，之後可用隊伍編號接手。')) onSignOut()
        }}
      >
        在這台裝置登出
      </button>
      <button className="button danger" type="button" disabled={disabled} onClick={onDisband}>
        解散隊伍
      </button>
    </div>
  )
}

function formatCountdown(ms: number) {
  // 與伺服器的時間差可能讓剛產生的碼顯示超過 5 分鐘
  const seconds = Math.ceil(Math.min(ms, JOIN_CODE_TTL_MS) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
