import { useCallback, useEffect, useRef, useState } from 'react'

import { CLOSE_CODES, type ClientMessage, type ServerMessage } from '../../shared/protocol.ts'

export type RoomStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

const PING_INTERVAL_MS = 15000
const PONG_TIMEOUT_MS = 8000
const TERMINAL_CODES: number[] = Object.values(CLOSE_CODES)

type Options = {
  code: string
  enabled: boolean
  /** 每次（重新）連線時呼叫，取得身分訊息 */
  hello: () => ClientMessage
  onMessage: (message: ServerMessage) => void
}

export function useRoom({ code, enabled, hello, onMessage }: Options) {
  const [status, setStatus] = useState<RoomStatus>('connecting')
  const [closeCode, setCloseCode] = useState<number | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const helloRef = useRef(hello)
  const onMessageRef = useRef(onMessage)

  useEffect(() => {
    helloRef.current = hello
    onMessageRef.current = onMessage
  })

  useEffect(() => {
    if (!enabled) return

    let stopped = false
    let attempts = 0
    let retryTimer = 0
    let pingTimer = 0
    let pongTimer = 0

    function connect() {
      window.clearTimeout(retryTimer)
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws'
      const socket = new WebSocket(`${protocol}://${location.host}/api/rooms/${code}/ws`)
      socketRef.current = socket

      socket.onopen = () => {
        socket.send(JSON.stringify(helloRef.current()))
        pingTimer = window.setInterval(() => {
          socket.send('ping')
          window.clearTimeout(pongTimer)
          // 訊號不良時連線可能無聲斷掉，沒收到回應就主動重連
          pongTimer = window.setTimeout(() => drop(socket, 1006), PONG_TIMEOUT_MS)
        }, PING_INTERVAL_MS)
      }

      socket.onmessage = (event) => {
        window.clearTimeout(pongTimer)
        if (event.data === 'pong') return

        attempts = 0
        setStatus('open')
        onMessageRef.current(JSON.parse(event.data) as ServerMessage)
      }

      socket.onclose = (event) => drop(socket, event.code)
    }

    function drop(socket: WebSocket, code: number) {
      if (socket !== socketRef.current) return

      socketRef.current = null
      socket.onmessage = null
      socket.onclose = null
      socket.close()
      window.clearInterval(pingTimer)
      window.clearTimeout(pongTimer)
      if (stopped) return

      if (TERMINAL_CODES.includes(code)) {
        stopped = true
        setStatus('closed')
        setCloseCode(code)
        return
      }

      setStatus('reconnecting')
      retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts++, 10000))
    }

    function reconnectNow() {
      if (!stopped && !socketRef.current && document.visibilityState === 'visible') connect()
    }

    connect()
    window.addEventListener('online', reconnectNow)
    document.addEventListener('visibilitychange', reconnectNow)

    return () => {
      stopped = true
      window.removeEventListener('online', reconnectNow)
      document.removeEventListener('visibilitychange', reconnectNow)
      window.clearTimeout(retryTimer)
      if (socketRef.current) drop(socketRef.current, 1000)
    }
  }, [code, enabled])

  const send = useCallback((message: ClientMessage) => {
    if (socketRef.current?.readyState !== WebSocket.OPEN) return false
    socketRef.current.send(JSON.stringify(message))
    return true
  }, [])

  return { status, closeCode, send }
}
