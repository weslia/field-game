import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import HomePage from './pages/HomePage.tsx'
import JoinPage from './pages/JoinPage.tsx'

// 地圖與 3D 函式庫較大，進到該頁面才下載
const CommandPage = lazy(() => import('./pages/CommandPage.tsx'))
const AgentPage = lazy(() => import('./pages/AgentPage.tsx'))

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="page">載入中…</p>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/join/:code?" element={<JoinPage />} />
          <Route path="/command/:code?" element={<CommandPage />} />
          <Route path="/agent/:code" element={<AgentPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
