/** Domain types. No transport, no YT, no JSON. Validation enters here. */

import {
  type ClientInfo,
  REACTIONS,
  type Reaction,
  ROOM_CODE_RE,
  type RoomCode,
  VIDEO_ID_RE,
  type VideoId,
} from "../../../shared/messages.ts"

export { REACTIONS }
export type { Reaction, RoomCode, VideoId }

export type Viewer = Readonly<ClientInfo>

/** Pure parser: raw 11-char id, youtu.be, ?v=, /embed|shorts|v/ paths, fallback regex. */
export function parseVideoId(input: string): VideoId | null {
  const url = input.trim()
  if (!url) return null
  if (VIDEO_ID_RE.test(url)) return url as VideoId
  try {
    const u = new URL(url)
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.slice(1).split("/")[0].slice(0, 11)
      if (VIDEO_ID_RE.test(id)) return id as VideoId
    }
    const v = u.searchParams.get("v")
    if (v && VIDEO_ID_RE.test(v)) return v as VideoId
    const m = u.pathname.match(/\/(embed|shorts|v)\/([a-zA-Z0-9_-]{11})/)
    if (m) return m[2] as VideoId
  } catch {
    // not a URL; fall through to the raw-id regex below
  }
  const m = url.match(/[a-zA-Z0-9_-]{11}/)
  return m ? (m[0] as VideoId) : null
}

export const thumb = (id: VideoId): string =>
  `https://img.youtube.com/vi/${id}/mqdefault.jpg`

export type ConnectionStatus = "connecting" | "open" | "polling" | "offline"

/** What components read. Replaced wholesale by the session on every change. */
export type SyncSnapshot = {
  readonly videoId: VideoId | null
  readonly queue: readonly VideoId[]
  readonly queueIndex: number
  readonly isPlaying: boolean
  readonly playbackRate: number
  readonly shareUrl: string
  readonly viewerCount: number
  readonly connection: ConnectionStatus
  readonly roomCode: RoomCode | null
  readonly joined: boolean
  readonly viewers: readonly Viewer[]
  readonly isOwner: boolean
  readonly kicked: boolean
  /** set when the kick asked for the goodnight page; time is where the video stopped */
  readonly goodnight: { readonly seed: number; readonly time: number } | null
}

/** Share-link policy: room code is the only URL param, since the video lives in room state. */
export function composeShareUrl(roomCode: RoomCode | null): string {
  if (!roomCode) return location.origin
  return `${location.origin}/?room=${roomCode}`
}

export function parseRoomCode(input: string): RoomCode | null {
  const v = input.trim().toUpperCase()
  return ROOM_CODE_RE.test(v) ? (v as RoomCode) : null
}

export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}
