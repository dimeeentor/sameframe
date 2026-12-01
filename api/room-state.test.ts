import { expect, test } from "vite-plus/test"
import { applyClientMsg, emptyRoomState, type RoomState } from "./room-state.ts"
import type { RoomCode, VideoId } from "../shared/messages.ts"

const [a, b, c, d] = [
  "aaaaaaaaaaa",
  "bbbbbbbbbbb",
  "ccccccccccc",
  "ddddddddddd",
] as VideoId[]

function room(over: Partial<RoomState>): RoomState {
  return { ...emptyRoomState("ABC123" as RoomCode), ...over }
}

test("last video ending pauses the room at the end", () => {
  const s = room({ videoId: a, queue: [a], queueIndex: 0, isPlaying: true })
  const { next, effects } = applyClientMsg(s, {
    type: "ended",
    videoId: a,
    currentTime: 19,
  })
  expect(next).toMatchObject({
    isPlaying: false,
    currentTime: 19,
    rev: s.rev + 1,
  })
  expect(effects[0]?.msg).toMatchObject({ type: "pause", currentTime: 19 })
})

test("ended in a paused room changes nothing", () => {
  const s = room({ videoId: a, queue: [a, b], queueIndex: 0, isPlaying: false })
  expect(applyClientMsg(s, { type: "ended", videoId: a }).next).toBeNull()
})

test("ended advances the queue once, however many viewers report it", () => {
  const s = room({
    videoId: a,
    queue: [a, b, c],
    queueIndex: 0,
    isPlaying: true,
  })
  const first = applyClientMsg(s, { type: "ended", videoId: a }).next!
  expect(first).toMatchObject({ videoId: b, queueIndex: 1 })
  expect(applyClientMsg(first, { type: "ended", videoId: a }).next).toBeNull()
})

test("two removes of the same video delete only that video", () => {
  const s = room({ videoId: a, queue: [a, b, c, d], queueIndex: 0 })
  const once = applyClientMsg(s, { type: "queue_remove", videoId: c }).next!
  expect(once.queue).toEqual([a, b, d])
  expect(
    applyClientMsg(once, { type: "queue_remove", videoId: c }).next,
  ).toBeNull()
})

test("reorder moves the named video", () => {
  const s = room({ videoId: a, queue: [a, b, c], queueIndex: 0 })
  const { next } = applyClientMsg(s, {
    type: "queue_reorder",
    videoId: c,
    to: 0,
  })
  expect(next).toMatchObject({ queue: [c, a, b], queueIndex: 1 })
})
