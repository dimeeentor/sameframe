/** WS lifecycle + HTTP polling fallback, reduced to one ServerMsg stream.
 *  Nothing downstream can tell which transport produced a message.
 *  Room-aware: connects to /ws/:code and polls /api/sync?room=CODE. */
import type { ConnectionStatus, RoomCode } from "./domain.ts"
import { type ClientMsg, parseServerMsg, type ServerMsg } from "./wire.ts"

export type Transport = {
  start(): void
  stop(): void
  /** True if it went out now. While the WS is down, queue edits (and a video
   *  picked before the first connect) are held for reconnect; the rest drop. */
  send(msg: ClientMsg): boolean
  onMessage(cb: (m: ServerMsg) => void): void
  onStatus(cb: (s: ConnectionStatus) => void): void
  onKicked(cb: () => void): void
}

export type TransportOpts = { ownerToken?: () => string | null }

const KICKED_CODE = 4003

export function deviceLabel(ua = navigator.userAgent): string {
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "Device"
  const browser = /Edg|EdgiOS|EdgA/.test(ua)
    ? "Edge"
    : /Firefox|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : "Browser"
  return `${os} · ${browser}`
}

const RECONNECT_MS = 1500
const POLL_MS = 2000
const PING_MS = 15000
const SILENCE_MS = 2 * PING_MS + 5000
// the room answers this from the Durable Object auto-response table, so it
// keeps idle proxies from dropping the socket without waking the room
const PING = JSON.stringify({ type: "ping" })

export function createTransport(
  roomCode: RoomCode,
  opts: TransportOpts = {},
): Transport {
  let ws: WebSocket | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let pingTimer: ReturnType<typeof setInterval> | null = null
  let stopped = false
  let lastHeard = 0
  let status: ConnectionStatus = "connecting"
  const msgSubs = new Set<(m: ServerMsg) => void>()
  const statusSubs = new Set<(s: ConnectionStatus) => void>()
  const kickSubs = new Set<() => void>()
  const held: ClientMsg[] = []
  const clientId = crypto.randomUUID()
  const label = deviceLabel()

  function isOpen(): boolean {
    return ws?.readyState === WebSocket.OPEN
  }

  function setStatus(next: ConnectionStatus) {
    if (status === next) return
    status = next
    statusSubs.forEach((cb) => cb(next))
  }

  function emit(raw: unknown) {
    const msg = parseServerMsg(raw)
    if (!msg) return
    msgSubs.forEach((cb) => cb(msg))
  }

  async function pollOnce() {
    try {
      const res = await fetch(`/api/sync?room=${roomCode}`)
      if (res.ok) emit(await res.json())
    } catch {
      // network hiccup; next poll tick retries
    }
  }

  function startPolling() {
    if (pollTimer !== null) return
    setStatus("polling")
    void pollOnce()
    pollTimer = setInterval(() => {
      if (!isOpen()) void pollOnce()
    }, POLL_MS)
  }

  function stopPolling() {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  function startPing() {
    stopPing()
    pingTimer = setInterval(() => {
      if (!isOpen()) return
      if (Date.now() - lastHeard > SILENCE_MS) {
        drop()
        return
      }
      ws?.send(PING)
    }, PING_MS)
  }

  function drop() {
    const dead = ws
    ws = null
    if (dead) {
      dead.onclose = null
      dead.onmessage = null
      try {
        dead.close()
      } catch {}
    }
    onDisconnect()
  }

  function onClose(e: CloseEvent) {
    if (e.code === KICKED_CODE) {
      kicked()
      return
    }
    onDisconnect()
  }

  function kicked() {
    if (stopped) return
    api.stop()
    kickSubs.forEach((cb) => cb())
  }

  function onDisconnect() {
    stopPing()
    // stop() closes the socket, so without this the resulting onclose
    // restarts the poll loop we just tore down and leaves it running
    if (stopped) return
    setStatus("offline")
    startPolling()
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = setTimeout(connect, RECONNECT_MS)
  }

  function onPageHide() {
    ws?.close(1000, "page hidden")
  }

  function stopPing() {
    if (pingTimer !== null) {
      clearInterval(pingTimer)
      pingTimer = null
    }
  }

  function sendClient(msg: ClientMsg): boolean {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
      return true
    }
    // queue edits still make sense late. A picked video only before the first
    // connect: after a long drop, switching videos on reconnect would surprise
    // everyone. A late play/pause would clobber newer state
    if (
      msg.type.startsWith("queue_") ||
      (msg.type === "load" && status === "connecting")
    )
      held.push(msg)
    return false
  }

  function connect() {
    if (stopped) return
    const proto = location.protocol === "https:" ? "wss:" : "ws:"
    try {
      const q = new URLSearchParams({ clientId, label })
      const owner = opts.ownerToken?.()
      if (owner) q.set("owner", owner)
      ws = new WebSocket(`${proto}//${location.host}/ws/${roomCode}?${q}`)
    } catch {
      setStatus("offline")
      startPolling()
      retryTimer = setTimeout(connect, RECONNECT_MS)
      return
    }
    ws.onopen = () => {
      lastHeard = Date.now()
      setStatus("open")
      stopPolling()
      startPing()
      sendClient({ type: "sync_request" })
      for (const m of held.splice(0)) sendClient(m)
    }
    ws.onclose = onClose
    ws.onmessage = (e) => {
      lastHeard = Date.now()
      try {
        emit(JSON.parse(e.data))
      } catch {
        // malformed frame; drop it
      }
    }
  }

  const api: Transport = {
    start() {
      stopped = false
      addEventListener("pagehide", onPageHide)
      connect()
    },
    stop() {
      stopped = true
      removeEventListener("pagehide", onPageHide)
      stopPolling()
      stopPing()
      if (retryTimer) clearTimeout(retryTimer)
      ws?.close()
      ws = null
    },
    send: sendClient,
    onMessage(cb) {
      msgSubs.add(cb)
    },
    onStatus(cb) {
      statusSubs.add(cb)
    },
    onKicked(cb) {
      kickSubs.add(cb)
    },
  }
  return api
}
