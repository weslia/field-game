import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { MAX_MISSION_NAME_LENGTH, type Mission } from '../../shared/protocol.ts'
import type { MapMission } from './MapView.tsx'

const RADIUS_OPTIONS = [10, 15, 25, 40, 60, 100]

type MissionPanelProps = {
  missions: MapMission[]
  canCreate: boolean
  disabled: boolean
  placing: boolean
  emptyText: string
  onTogglePlacing: () => void
  onUpdate: (mission: Mission) => void
  onRemove: (id: string) => void
  /** 各任務下方的額外資訊或操作 */
  renderExtra?: (mission: MapMission) => ReactNode
  /** 清單上方的內容 */
  children?: ReactNode
}

export default function MissionPanel({
  missions,
  canCreate,
  disabled,
  placing,
  emptyText,
  onTogglePlacing,
  onUpdate,
  onRemove,
  renderExtra,
  children,
}: MissionPanelProps) {
  return (
    <div className="stack">
      {canCreate && (
        <button
          className={placing ? 'button active' : 'button primary'}
          type="button"
          onClick={onTogglePlacing}
          disabled={disabled}
        >
          {placing ? '取消放置' : '＋ 在地圖上新增任務'}
        </button>
      )}

      {children}

      {missions.length === 0 && <p className="muted">{emptyText}</p>}

      <ul className="list">
        {missions.map((mission) => (
          <li key={mission.id} className="item">
            {mission.editable ? (
              <>
                <div className="row">
                  <input
                    // 伺服器回傳新名稱時重設輸入框
                    key={mission.name}
                    defaultValue={mission.name}
                    maxLength={MAX_MISSION_NAME_LENGTH}
                    aria-label="任務名稱"
                    disabled={disabled}
                    onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                    onBlur={(event) => {
                      const name = event.target.value.trim()
                      if (!name) event.target.value = mission.name
                      else if (name !== mission.name) onUpdate({ ...mission, name })
                    }}
                  />
                  <button
                    className="button small icon"
                    type="button"
                    aria-label={`刪除 ${mission.name}`}
                    disabled={disabled}
                    onClick={() => {
                      if (window.confirm(`刪除任務「${mission.name}」？`)) onRemove(mission.id)
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <label className="row muted">
                  抵達半徑
                  <select
                    className="grow"
                    value={mission.radius}
                    disabled={disabled}
                    onChange={(event) =>
                      onUpdate({ ...mission, radius: Number(event.target.value) })
                    }
                  >
                    {[...new Set([...RADIUS_OPTIONS, mission.radius])]
                      .sort((a, b) => a - b)
                      .map((radius) => (
                        <option key={radius} value={radius}>
                          {radius} 公尺
                        </option>
                      ))}
                  </select>
                </label>
              </>
            ) : (
              <div className="row">
                <strong className="grow">{mission.name}</strong>
                <span className="muted">半徑 {mission.radius} 公尺</span>
              </div>
            )}
            {renderExtra?.(mission)}
          </li>
        ))}
      </ul>
    </div>
  )
}
