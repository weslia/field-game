import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { AgentSnapshot } from '../../shared/protocol.ts'

const FLUSH_MS = 500

/** 上百位特工頻繁回報，先暫存再批次更新畫面；也換算伺服器時間 */
export function useLiveAgents() {
  const [byId, setById] = useState<Record<string, AgentSnapshot>>({})
  const [serverOffset, setServerOffset] = useState(0)
  const [clock, setClock] = useState(() => Date.now())
  const pendingRef = useRef(new Map<string, AgentSnapshot>())

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (pendingRef.current.size === 0) return
      const updates = Object.fromEntries(pendingRef.current)
      pendingRef.current.clear()
      setById((current) => ({ ...current, ...updates }))
    }, FLUSH_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const replaceAll = useCallback((agents: AgentSnapshot[], serverTime: number) => {
    pendingRef.current.clear()
    setServerOffset(serverTime - Date.now())
    setById(Object.fromEntries(agents.map((agent) => [agent.id, agent])))
  }, [])

  const update = useCallback((agent: AgentSnapshot, serverTime: number) => {
    setServerOffset(serverTime - Date.now())
    pendingRef.current.set(agent.id, agent)
  }, [])

  const remove = useCallback((agentId: string) => {
    pendingRef.current.delete(agentId)
    setById((current) => {
      const next = { ...current }
      delete next[agentId]
      return next
    })
  }, [])

  const agents = useMemo(() => Object.values(byId), [byId])

  return { agents, serverNow: clock + serverOffset, replaceAll, update, remove }
}
