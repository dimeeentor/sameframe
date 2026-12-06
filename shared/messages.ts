/** Wire protocol shared by the API and the frontend. One definition so the
 *  two sides cannot drift. Owns the VideoId brand, both message unions, and
 *  the boundary parsers that turn unknown JSON into validated messages.
 *  Importers trust the types; `Record<string, unknown>` stops here. */

declare const __videoId: unique symbol
export type VideoId = string & { readonly [__videoId]: true }

export const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/

declare const __roomCode: unique symbol
export type RoomCode = string & { readonly [__roomCode]: true }

export const ROOM_CODE_RE = /^[A-Z0-9]{6}$/

export function isRoomCode(v: string): v is RoomCode {
  return ROOM_CODE_RE.test(v)
}

export type RoomMetadata = {
  code: RoomCode
  createdAt: number
}

export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

export type ClientInfo = {
  id: string
  label: string
  isOwner: boolean
  isYou: boolean
}

/** The only emoji a viewer can send, so a reaction can't carry arbitrary text. */
export const REACTIONS = ["😂", "🥰", "😮", "😭", "🔥", "👀"] as const
export type Reaction = (typeof REACTIONS)[number]

function asReaction(v: unknown): Reaction | null {
  return REACTIONS.includes(v as Reaction) ? (v as Reaction) : null
}

export type ServerMsg =
  | { type: "clients"; count: number; clients: ClientInfo[] }
  | { type: "react"; emoji: Reaction; from: string }
  | { type: "kicked"; goodnight?: number }
  | {
      type: "load"
      videoId: VideoId
      currentTime: number
      isPlaying: boolean
      rev: number
      queue: VideoId[]
      queueIndex: number
    }
  | { type: "queue"; queue: VideoId[]; queueIndex: number }
  | {
      type: "sync"
      videoId: VideoId | null
      currentTime: number
      isPlaying: boolean
      playbackRate: number
      rev: number
      queue: VideoId[]
      queueIndex: number
    }
  | { type: "play"; currentTime: number; rev: number }
  | { type: "pause"; currentTime: number; rev: number }
  | { type: "seek"; currentTime: number; rev: number }
  | { type: "rate"; playbackRate: number; rev: number }
  | { type: "ack"; rev: number }

export type ClientMsg =
  | { type: "load"; videoId: VideoId }
  | { type: "queue_add"; videoId: VideoId }
  // by id, not index: an index means a different video once someone else's
  // edit lands first, so concurrent removes would delete the wrong entry
  | { type: "queue_remove"; videoId: VideoId }
  | { type: "queue_reorder"; videoId: VideoId; to: number }
  | { type: "queue_clear" }
  | { type: "play"; currentTime: number; rev?: number }
  | { type: "pause"; currentTime: number; rev?: number }
  | { type: "seek"; currentTime: number; rev?: number }
  | { type: "rate"; playbackRate: number; rev?: number }
  | { type: "ended"; videoId: VideoId; currentTime?: number }
  | { type: "sync_request" }
  | { type: "kick"; clientId: string; goodnight?: number }
  | { type: "react"; emoji: Reaction }

function asId(v: unknown): VideoId | null {
  return typeof v === "string" && VIDEO_ID_RE.test(v) ? (v as VideoId) : null
}

function asQueue(v: unknown): VideoId[] {
  if (!Array.isArray(v)) return []
  return v.filter(
    (x): x is VideoId => typeof x === "string" && VIDEO_ID_RE.test(x),
  )
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback
}

/** the last rev the client saw; omitted when absent so old clients still work */
function optRev(v: unknown): { rev?: number } {
  return typeof v === "number" && Number.isFinite(v) ? { rev: v } : {}
}

/** seed for the goodnight page the kicked client shows instead of the plain one */
function optSeed(v: unknown): { goodnight?: number } {
  return Number.isInteger(v) &&
    (v as number) >= 0 &&
    (v as number) <= 0xffffffff
    ? { goodnight: v as number }
    : {}
}

function isIndex(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0
}

function asClients(v: unknown): ClientInfo[] {
  if (!Array.isArray(v)) return []
  const out: ClientInfo[] = []
  for (const x of v) {
    if (typeof x !== "object" || x === null) continue
    const c = x as Record<string, unknown>
    if (typeof c.id !== "string" || typeof c.label !== "string") continue
    out.push({
      id: c.id,
      label: c.label,
      isOwner: c.isOwner === true,
      isYou: c.isYou === true,
    })
  }
  return out
}

/** Boundary validation, server → client: null on anything unexpected
 *  (dropped upstream). */
export function parseServerMsg(raw: unknown): ServerMsg | null {
  if (typeof raw !== "object" || raw === null) return null
  const m = raw as Record<string, unknown>
  switch (m.type) {
    case "clients":
      return typeof m.count === "number"
        ? { type: "clients", count: m.count, clients: asClients(m.clients) }
        : null
    case "kicked":
      return { type: "kicked", ...optSeed(m.goodnight) }
    case "react": {
      const emoji = asReaction(m.emoji)
      return emoji && typeof m.from === "string"
        ? { type: "react", emoji, from: m.from.slice(0, 40) }
        : null
    }
    case "load": {
      const videoId = asId(m.videoId)
      if (!videoId) return null
      return {
        type: "load",
        videoId,
        currentTime: num(m.currentTime, 0),
        isPlaying: m.isPlaying !== false,
        rev: num(m.rev, 0),
        queue: asQueue(m.queue),
        queueIndex: num(m.queueIndex, -1),
      }
    }
    case "queue":
      return {
        type: "queue",
        queue: asQueue(m.queue),
        queueIndex: num(m.queueIndex, -1),
      }
    case "sync": {
      const videoId = m.videoId === null ? null : asId(m.videoId)
      if (m.videoId != null && !videoId) return null
      return {
        type: "sync",
        videoId,
        currentTime: num(m.currentTime, 0),
        isPlaying: m.isPlaying === true,
        playbackRate: num(m.playbackRate, 1),
        rev: num(m.rev, 0),
        queue: asQueue(m.queue),
        queueIndex: num(m.queueIndex, -1),
      }
    }
    case "play":
      return {
        type: "play",
        currentTime: num(m.currentTime, 0),
        rev: num(m.rev, 0),
      }
    case "pause":
      return {
        type: "pause",
        currentTime: num(m.currentTime, 0),
        rev: num(m.rev, 0),
      }
    case "seek":
      return {
        type: "seek",
        currentTime: num(m.currentTime, 0),
        rev: num(m.rev, 0),
      }
    case "rate":
      return {
        type: "rate",
        playbackRate: num(m.playbackRate, 1),
        rev: num(m.rev, 0),
      }
    case "ack":
      return typeof m.rev === "number" && Number.isFinite(m.rev)
        ? { type: "ack", rev: m.rev }
        : null
    default:
      return null
  }
}

/** Boundary validation, client → server: null on anything unexpected. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (typeof raw !== "object" || raw === null) return null
  const m = raw as Record<string, unknown>
  switch (m.type) {
    case "load":
    case "queue_add": {
      const videoId = asId(m.videoId)
      return videoId ? { type: m.type, videoId } : null
    }
    case "queue_remove": {
      const videoId = asId(m.videoId)
      return videoId ? { type: "queue_remove", videoId } : null
    }
    case "queue_reorder": {
      const videoId = asId(m.videoId)
      return videoId && isIndex(m.to)
        ? { type: "queue_reorder", videoId, to: m.to }
        : null
    }
    case "queue_clear":
      return { type: "queue_clear" }
    case "play":
    case "pause":
    case "seek":
      return {
        type: m.type,
        currentTime: num(m.currentTime, 0),
        ...optRev(m.rev),
      }
    case "rate":
      return typeof m.playbackRate === "number" &&
        Number.isFinite(m.playbackRate) &&
        m.playbackRate > 0
        ? { type: "rate", playbackRate: m.playbackRate, ...optRev(m.rev) }
        : null
    case "ended": {
      // named so the server can drop the reports that lose the race
      const videoId = asId(m.videoId)
      if (!videoId) return null
      return typeof m.currentTime === "number" && Number.isFinite(m.currentTime)
        ? { type: "ended", videoId, currentTime: m.currentTime }
        : { type: "ended", videoId }
    }
    case "sync_request":
      return { type: "sync_request" }
    case "kick":
      return typeof m.clientId === "string" && CLIENT_ID_RE.test(m.clientId)
        ? { type: "kick", clientId: m.clientId, ...optSeed(m.goodnight) }
        : null
    case "react": {
      const emoji = asReaction(m.emoji)
      return emoji ? { type: "react", emoji } : null
    }
    default:
      return null
  }
}
