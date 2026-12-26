import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { Link } from 'react-router'

import { loadLastRoom } from '../net/storage.ts'

type RoomPanelProps = {
  code: string | null
  disabled: boolean
  creating: boolean
  onCreate: () => void
  onEnd: () => void
  onExport: () => void
  onImport: (file: File) => void
}

export default function RoomPanel({
  code,
  disabled,
  creating,
  onCreate,
  onEnd,
  onExport,
  onImport,
}: RoomPanelProps) {
  const [copied, setCopied] = useState(false)
  const activeRoom = code ? null : loadLastRoom()
  const joinUrl = code ? `${location.origin}/join/${code}` : ''

  return (
    <div className="stack">
      {code ? (
        <>
          <p className="muted">特工掃描 QR code，或在首頁輸入房號：</p>
          <p className="room-code">{code}</p>
          <div className="qr">
            <QRCodeSVG value={joinUrl} size={200} fgColor="#22333b" title="加入房間" />
          </div>
          <button
            className="button"
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(joinUrl)
              setCopied(true)
            }}
          >
            {copied ? '已複製連結' : '複製加入連結'}
          </button>
        </>
      ) : (
        <>
          <p>先規劃任務與範圍，準備好再開房。內容會自動存在這台裝置。</p>
          {activeRoom && (
            <p className="banner" data-tone="warn">
              你還有進行中的房間 <Link to={`/command/${activeRoom}`}>{activeRoom}</Link>
              ，回到該房間會以房間內容取代目前的草稿。
            </p>
          )}
          <button className="button primary" type="button" onClick={onCreate} disabled={creating}>
            {creating ? '開房中…' : '開房'}
          </button>
        </>
      )}

      <div className="row">
        <button className="button grow" type="button" onClick={onExport}>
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
              if (file) onImport(file)
              event.target.value = ''
            }}
          />
        </label>
      </div>

      {code && (
        <button className="button danger" type="button" onClick={onEnd} disabled={disabled}>
          結束活動並刪除房間
        </button>
      )}
    </div>
  )
}
