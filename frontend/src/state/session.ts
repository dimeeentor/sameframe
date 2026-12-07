/** Reactive boundary. Owns room boot (create-or-join via ?room=). */
import { createSignal, createStore, flush, reconcile } from "solid-js"
import { createSession } from "../app/session.ts"
import { createTransport } from "../app/transport.ts"
import { createPlayer } from "../app/player.ts"
import { composeShareUrl, parseRoomCode } from "../app/domain.ts"
import type {
  Reaction,
  RoomCode,
  SyncSnapshot,
  VideoId,
} from "../app/domain.ts"

const ownerKey = (code: string) => `sameframe:owner:${code}`
const getToken = (code: string | null): string | null => {
  try {
    return code ? localStorage.getItem(ownerKey(code)) : null
  } catch {
    return null
  }
}
const saveToken = (code: string, token: string) => {
  try {
    localStorage.setItem(ownerKey(code), token)
  } catch {}
}

function getRoomFromUrl(): RoomCode | null {
  const v = new URLSearchParams(location.search).get("room")
  if (!v) return null
  return parseRoomCode(v)
}

function claimFromHash() {
  const m = location.hash.match(/^#claim=([^&]+)/)
  const code = getRoomFromUrl()
  if (!m) return
  if (code) saveToken(code, decodeURIComponent(m[1]))
  history.replaceState(null, "", location.pathname + location.search)
}
claimFromHash()

// The room code is taken out of the URL so browser history only ever learns the
// bare origin. This tab's room is kept in sessionStorage so a reload stays put.
const TAB_ROOM_KEY = "sameframe:tabRoom"
const setTabRoom = (code: RoomCode | null) => {
  try {
    if (code) sessionStorage.setItem(TAB_ROOM_KEY, code)
    else sessionStorage.removeItem(TAB_ROOM_KEY)
  } catch {}
}
function takeInitialRoom(): RoomCode | null {
  const fromUrl = getRoomFromUrl()
  if (location.search) history.replaceState(null, "", location.pathname)
  if (fromUrl) return fromUrl
  // only a reload returns to the tab's room; typing the bare URL offers resume
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined
  if (nav?.type !== "reload") return null
  try {
    return parseRoomCode(sessionStorage.getItem(TAB_ROOM_KEY) ?? "")
  } catch {
    return null
  }
}
const initialRoom = takeInitialRoom()

// The room itself (queue, video, position) lives server-side for 3 days, so the
// only thing worth remembering locally is which room we were in.
const LAST_ROOM_KEY = "sameframe:lastRoom"

/** The saved room, if the server still has it. */
async function findResumable(): Promise<RoomCode | null> {
  try {
    const code = parseRoomCode(localStorage.getItem(LAST_ROOM_KEY) ?? "")
    if (!code) return null
    const res = await fetch(`/api/rooms/${code}`)
    if (res.ok) return code
    if (res.status === 404) localStorage.removeItem(LAST_ROOM_KEY)
  } catch {}
  return null
}

/** Set while a bare-URL visit waits on the user's continue/start-fresh choice. */
export const [resumeCode, setResumeCode] = createSignal<RoomCode | null>(null)
let answerResume: (cont: boolean) => void = () => {}

export function chooseResume(cont: boolean) {
  answerResume(cont)
  whenReady((s) => {
    // join() may wait for the first sync; keep the card up until it lands
    const off = s.subscribe((snap) => {
      if (snap.joined) {
        off()
        setResumeCode(null)
      }
    })
    s.join()
  })
}

export const [notFoundCode, setNotFoundCode] = createSignal<RoomCode | null>(
  null,
)

async function ensureRoomCode(): Promise<RoomCode | null> {
  const existing = initialRoom
  if (existing) {
    const res = await fetch(`/api/rooms/${existing}`).catch(() => null)
    if (res?.status === 404) {
      setTabRoom(null)
      setNotFoundCode(existing)
      return null
    }
    setTabRoom(existing)
    return existing
  }

  // no room yet: offer the previous room, else create one
  let code = await findResumable()
  if (code) {
    setResumeCode(code)
    if (!(await new Promise<boolean>((r) => (answerResume = r)))) code = null
  }
  if (!code) {
    const res = await fetch("/api/rooms", { method: "POST" })
    if (!res.ok) throw new Error("failed to create room")
    const data = (await res.json()) as { code: string; ownerToken?: string }
    code = parseRoomCode(data.code)
    if (!code) throw new Error("invalid room code from server")
    if (data.ownerToken) saveToken(code, data.ownerToken)
  }
  setTabRoom(code)
  return code
}

let _session: ReturnType<typeof createSession> | null = null
// lives outside the session so listeners survive a rejoin's fresh session
const reactSubs = new Set<(emoji: Reaction, from: string) => void>()
let _code: RoomCode | null = initialRoom

type Session = ReturnType<typeof createSession>

/** Run once the session exists; actions arriving during room boot are queued
 *  on `ready` instead of throwing. */
function whenReady(fn: (s: Session) => void) {
  if (_session) fn(_session)
  else {
    void ready.then(() => {
      if (_session) fn(_session)
    })
  }
}

export const [view, setView] = createStore<SyncSnapshot>({
  videoId: null,
  queue: [],
  queueIndex: -1,
  isPlaying: false,
  playbackRate: 1,
  shareUrl: composeShareUrl(initialRoom),
  viewerCount: 0,
  connection: "connecting",
  roomCode: null,
  joined: false,
  viewers: [],
  isOwner: false,
  kicked: false,
  goodnight: null,
})

// The iframe alone doesn't reliably keep the screen awake, so hold a wake lock
// while a joined, non-kicked viewer is playing.
// Holds the pending request so a release issued mid-request still reaches the lock.
let wakeLock: Promise<WakeLockSentinel | void> | null = null

function syncWakeLock(v: SyncSnapshot = view) {
  if (!navigator.wakeLock) return
  const want =
    v.isPlaying &&
    v.joined &&
    !v.kicked &&
    document.visibilityState === "visible"
  if (want && !wakeLock) {
    const p: Promise<WakeLockSentinel | void> = navigator.wakeLock
      .request("screen")
      .then((l) => {
        // The browser drops the lock when the tab hides; clear it so we re-request.
        l.addEventListener("release", () => {
          if (wakeLock === p) wakeLock = null
        })
        return l
      })
      .catch(() => {
        if (wakeLock === p) wakeLock = null
      })
    wakeLock = p
  } else if (!want && wakeLock) {
    const p = wakeLock
    wakeLock = null
    void p.then((l) => l?.release()).catch(() => {})
  }
}
document.addEventListener("visibilitychange", () => syncWakeLock())

function startSession(code: RoomCode) {
  const transport = createTransport(code, { ownerToken: () => getToken(code) })
  _session = createSession(transport, createPlayer(), code)
  _session.subscribe((snap) => {
    // reconcile, not Object.assign: a fresh array would re-run every reader of queue/viewers
    setView((d) => void reconcile(snap, "id")(d))
    // the store write is staged, so read the fresh snapshot
    syncWakeLock(snap)
    // an empty room isn't worth resuming, and must not displace one that is
    if (snap.videoId || snap.queue.length) {
      try {
        localStorage.setItem(LAST_ROOM_KEY, code)
      } catch {}
    }
  })
  _session.onReaction((e, from) => reactSubs.forEach((cb) => cb(e, from)))
  _session.start()
}

const ready: Promise<void> = (async () => {
  const code = await ensureRoomCode()
  if (!code) return
  _code = code
  startSession(code)
})().catch((e) => console.error("[sameframe] room init failed", e))

export const session = {
  start() {},
  stop() {
    _session?.stop()
  },
  attachPlayer(host: HTMLElement) {
    whenReady((s) => s.attachPlayer(host))
  },
  join() {
    whenReady((s) => s.join())
  },
  loadVideo(id: VideoId) {
    whenReady((s) => s.loadVideo(id))
  },
  addToQueue(id: VideoId) {
    whenReady((s) => s.addToQueue(id))
  },
  removeFromQueue(i: number) {
    whenReady((s) => s.removeFromQueue(i))
  },
  reorderQueue(a: number, b: number) {
    whenReady((s) => s.reorderQueue(a, b))
  },
  clearQueue() {
    whenReady((s) => s.clearQueue())
  },
  togglePlay() {
    whenReady((s) => s.togglePlay())
  },
  seekBy(d: number) {
    whenReady((s) => s.seekBy(d))
  },
  toggleFullscreen() {
    whenReady((s) => s.toggleFullscreen())
  },
  kick(clientId: string, goodnight?: number) {
    whenReady((s) => s.kick(clientId, goodnight))
  },
  react(emoji: Reaction) {
    whenReady((s) => s.react(emoji))
  },
  onReaction(cb: (emoji: Reaction, from: string) => void) {
    reactSubs.add(cb)
    return () => void reactSubs.delete(cb)
  },
  ownerLink(): string | null {
    const token = getToken(_code)
    return token ? `${location.origin}/?room=${_code}#claim=${token}` : null
  },
  rejoin() {
    if (!_code || !view.kicked) return
    _session?.stop()
    startSession(_code)
    setView((d) => void Object.assign(d, { kicked: false }))
    flush() // mount the player so join() finds its host
    _session?.join()
  },
  async createNewRoom() {
    const res = await fetch("/api/rooms", { method: "POST" })
    if (!res.ok) throw new Error("failed to create room")
    const data = (await res.json()) as { code: string; ownerToken?: string }
    const code = parseRoomCode(data.code)
    if (code && data.ownerToken) saveToken(code, data.ownerToken)
    location.href = `${location.origin}/?room=${data.code}`
  },
  async joinRoom(code: string) {
    const parsed = parseRoomCode(code)
    if (!parsed) throw new Error("invalid room code")
    const res = await fetch(`/api/rooms/${parsed}`)
    if (!res.ok) throw new Error("That room doesn't exist")
    location.href = `${location.origin}/?room=${parsed}`
  },
  get roomCode() {
    return _code
  },
}
