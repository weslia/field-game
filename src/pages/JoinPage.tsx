import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import {
  isJoinCode,
  JOIN_CODE_LENGTH,
  MAX_NICKNAME_LENGTH,
  normalizeJoinCode,
  normalizeNickname,
} from '../../shared/protocol.ts'
import { loadAgentIdentity, loadLastNickname, saveAgentIdentity } from '../net/storage.ts'

function JoinPage() {
  const navigate = useNavigate()
  const params = useParams()
  const [code, setCode] = useState(normalizeJoinCode(params.code ?? ''))
  const [nickname, setNickname] = useState(loadLastNickname)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [current] = useState(loadAgentIdentity)

  async function join(event: React.FormEvent) {
    event.preventDefault()
    const name = normalizeNickname(nickname)

    if (!isJoinCode(code)) return setError(`加入碼是 ${JOIN_CODE_LENGTH} 位數字。`)
    if (!name) return setError('請輸入暱稱。')

    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/join/${code}`)
      if (response.status === 404) {
        return setError('加入碼不存在或已過期，請向指揮官索取新的加入碼。')
      }
      if (!response.ok) throw new Error()

      const { teamName } = (await response.json()) as { teamName: string }
      saveAgentIdentity({ nickname: name, teamName, joinCode: code })
      navigate('/agent')
    } catch {
      setError('連線失敗，請確認網路後再試一次。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page stack">
      <Link className="button icon" to="/" aria-label="回到首頁">
        <ArrowLeft size={20} />
      </Link>

      {current?.token && (
        <div className="banner stack" data-tone="warn">
          <p>你目前在「{current.teamName}」的任務中，加入其他隊伍會離開原本的隊伍。</p>
          <Link className="button" to="/agent">
            回到任務
          </Link>
        </div>
      )}

      <form className="card stack" onSubmit={join}>
        <h1>加入隊伍</h1>
        <label className="stack">
          加入碼（向指揮官索取，5 分鐘內有效）
          <input
            className="room-code"
            value={code}
            onChange={(event) => setCode(normalizeJoinCode(event.target.value))}
            maxLength={JOIN_CODE_LENGTH}
            inputMode="numeric"
            autoComplete="off"
          />
        </label>
        <label className="stack">
          暱稱（指揮官看得到，請勿使用真實姓名）
          <input
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            maxLength={MAX_NICKNAME_LENGTH}
            autoComplete="off"
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? '確認中…' : '加入'}
        </button>
      </form>
    </main>
  )
}

export default JoinPage
