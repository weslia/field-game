import { Trash2 } from 'lucide-react'

import { MAX_MISSION_NAME_LENGTH, type Mission } from '../../shared/protocol.ts'

const RADIUS_OPTIONS = [10, 15, 25, 40, 60, 100]

type MissionPanelProps = {
  missions: Mission[]
  currentId: string | null
  live: boolean
  disabled: boolean
  placing: boolean
  onTogglePlacing: () => void
  onUpdate: (mission: Mission) => void
  onRemove: (id: string) => void
  onAssignAll: (id: string | null) => void
}

export default function MissionPanel({
  missions,
  currentId,
  live,
  disabled,
  placing,
  onTogglePlacing,
  onUpdate,
  onRemove,
  onAssignAll,
}: MissionPanelProps) {
  return (
    <div className="stack">
      <button
        className={placing ? 'button active' : 'button primary'}
        type="button"
        onClick={onTogglePlacing}
        disabled={disabled}
      >
        {placing ? '取消放置' : '＋ 在地圖上新增任務'}
      </button>

      {live && (
        <button
          className="button"
          type="button"
          onClick={() => onAssignAll(null)}
          disabled={disabled || currentId === null}
        >
          {currentId === null ? '目前全體待命中' : '讓全體待命'}
        </button>
      )}

      {missions.length === 0 && <p className="muted">還沒有任務。任務座標可在地圖上拖曳調整。</p>}

      <ul className="list">
        {missions.map((mission) => (
          <li key={mission.id} className={mission.id === currentId ? 'item current' : 'item'}>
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
                onChange={(event) => onUpdate({ ...mission, radius: Number(event.target.value) })}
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
            <span className="muted">
              {mission.position.lat.toFixed(6)}, {mission.position.lng.toFixed(6)}
            </span>
            {live &&
              (mission.id === currentId ? (
                <span className="chip warn">全體目前任務</span>
              ) : (
                <button
                  className="button small"
                  type="button"
                  disabled={disabled}
                  onClick={() => onAssignAll(mission.id)}
                >
                  指派給全體
                </button>
              ))}
          </li>
        ))}
      </ul>
    </div>
  )
}
