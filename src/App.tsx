import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import HomePage from './pages/HomePage.tsx'
import JoinPage from './pages/JoinPage.tsx'

// 地圖與 3D 函式庫較大，進到該頁面才下載
const CommandPage = lazy(() => import('./pages/CommandPage.tsx'))
const AgentPage = lazy(() => import('./pages/AgentPage.tsx'))
const AdminPage = lazy(() => import('./pages/AdminPage.tsx'))

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="page">載入中…</p>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/join/:code?" element={<JoinPage />} />
          <Route path="/command" element={<CommandPage />} />
          <Route path="/agent" element={<AgentPage />} />
          {/* 主辦頁面不從首頁連結，只有知道含密鑰網址的人能進入 */}
          <Route path="/admin/:key" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
