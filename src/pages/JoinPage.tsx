import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import {
  isRoomCode,
  MAX_NICKNAME_LENGTH,
  normalizeNickname,
  normalizeRoomCode,
  ROOM_CODE_LENGTH,
} from '../../shared/protocol.ts'
import { loadAgentIdentity, loadLastNickname, saveAgentIdentity } from '../net/storage.ts'

function JoinPage() {
  const navigate = useNavigate()
  const params = useParams()
  const [code, setCode] = useState(normalizeRoomCode(params.code ?? ''))
  const [nickname, setNickname] = useState(loadLastNickname)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function join(event: React.FormEvent) {
    event.preventDefault()
    const name = normalizeNickname(nickname)

    if (!isRoomCode(code)) return setError(`房號是 ${ROOM_CODE_LENGTH} 碼英數字。`)
    if (!name) return setError('請輸入暱稱。')

    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/rooms/${code}`)
      if (response.status === 404) return setError('找不到這個房間，請確認房號。')
      if (!response.ok) throw new Error()

      saveAgentIdentity(code, { ...loadAgentIdentity(code), nickname: name })
      navigate(`/agent/${code}`)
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

      <form className="card stack" onSubmit={join}>
        <h1>加入任務</h1>
        <label className="stack">
          房號
          <input
            className="room-code"
            value={code}
            onChange={(event) => setCode(normalizeRoomCode(event.target.value))}
            maxLength={ROOM_CODE_LENGTH}
            autoCapitalize="characters"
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
