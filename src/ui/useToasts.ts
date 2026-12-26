import { useCallback, useState } from 'react'

export type Toast = { id: number; text: string; tone?: 'bad' }

let nextId = 0

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])

  const push = useCallback((text: string, tone?: 'bad') => {
    const id = nextId++
    setToasts((items) => [...items.slice(-4), { id, text, tone }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 6000)
  }, [])

  return { toasts, push }
}
