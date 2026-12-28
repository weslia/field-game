import { Compass, Map } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { loadAgentIdentity, loadTeamId } from '../net/storage.ts'

function HomePage() {
  const [hasTeam] = useState(() => loadTeamId() !== null)
  const [agent] = useState(loadAgentIdentity)

  return (
    <main className="home">
      <header className="stack">
        <h1>大地任務</h1>
        <p>戶外大地遊戲的指揮台與指南針</p>
      </header>

      <HeroArt />

      <nav className="role-grid" aria-label="選擇身分">
        <Link className="card role-card" to="/command">
          <Map size={44} />
          <h2>指揮官</h2>
          <p>建立隊伍、引導特工前往任務地點。</p>
        </Link>
        <Link className="card role-card" to="/join">
          <Compass size={44} />
          <h2>特工</h2>
          <p>輸入加入碼，跟著指南針出發。</p>
        </Link>
      </nav>

      {hasTeam && (
        <Link className="button primary" to="/command">
          回到我的隊伍指揮台
        </Link>
      )}
      {agent?.token && (
        <Link className="button primary" to="/agent">
          回到「{agent.teamName}」的任務
        </Link>
      )}

      <p className="muted">
        不需註冊。活動中只使用暱稱與定位，活動結束或閒置 24 小時後即刪除。
      </p>
    </main>
  )
}

function HeroArt() {
  return (
    <svg className="home-art" viewBox="0 0 400 240" aria-hidden="true">
      <g stroke="#22333b" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
        <ellipse cx="200" cy="176" rx="178" ry="52" fill="#e3c58f" />
        <ellipse cx="200" cy="160" rx="178" ry="52" fill="#9ccf86" />
        <path d="M70 172C130 130 170 196 230 160S300 130 330 150" fill="none" stroke="#fbf5e6" />
        <path d="M108 150V82" />
        <path d="M108 84l52 14-52 20z" fill="#e8664f" />
        <path d="M292 140V60" />
        <path d="M292 62l56 14-56 22z" fill="#f2c94c" />
        <circle cx="68" cy="132" r="22" fill="#5fa36a" />
        <circle cx="338" cy="178" r="18" fill="#5fa36a" />
        <circle cx="204" cy="94" r="54" fill="#fbf5e6" />
        <circle cx="204" cy="94" r="40" fill="#64c2bd" />
        <path d="M224 64l-10 40-20-20z" fill="#e8664f" />
        <path d="M184 124l10-40 20 20z" fill="#fbf5e6" />
      </g>
    </svg>
  )
}

export default HomePage
