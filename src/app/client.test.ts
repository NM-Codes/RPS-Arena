import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY } from '../lib/WebSocketGameClient'
import { getClient, resetClient } from './client'

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  readonly url: string
  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }
  send(data: string): void {
    this.sent.push(data)
  }
  close(): void {
    this.closed = true
    this.readyState = 3
  }
}

const SESSION = { code: 'ABCD', playerId: 'p1', token: 't1' }

beforeEach(() => {
  vi.useFakeTimers()
  FakeWebSocket.instances = []
  const data = new Map<string, string>([[SESSION_KEY, JSON.stringify(SESSION)]])
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('window', {
    location: { origin: 'http://localhost:5173' },
    localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  })
})

afterEach(() => {
  resetClient()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('getClient', () => {
  it('builds one client however often it is called (StrictMode double render), so the seat is resumed once', () => {
    const first = getClient()
    const second = getClient()
    expect(second).toBe(first)
    expect(FakeWebSocket.instances).toHaveLength(1)
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe('ws://localhost:5173/ws/ABCD')
    socket.readyState = 1
    socket.onopen?.()
    expect(socket.sent.filter((s) => s.includes('"resume"'))).toHaveLength(1)
  })

  it('resetClient (HMR dispose) closes the old socket, keeps the seat and never reconnects the old one', () => {
    const old = getClient()
    const oldSocket = FakeWebSocket.instances[0]
    resetClient()
    expect(oldSocket.closed).toBe(true)
    oldSocket.onclose?.({ code: 1006 })
    vi.advanceTimersByTime(60_000)
    expect(FakeWebSocket.instances).toHaveLength(1)

    const fresh = getClient()
    expect(fresh).not.toBe(old)
    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(window.localStorage.getItem(SESSION_KEY)).not.toBeNull()
  })
})
