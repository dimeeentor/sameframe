import { createMemo, createSignal, For, onCleanup } from "solid-js"
import { session, view } from "../state/session"
import { titleOf } from "../state/titles"

// The page a viewer sees after being sent to bed. Everything that varies comes
// from the seed the sender picked, and the wording follows the clock, so the
// note left at night says good morning when she opens the laptop.

type Phase = "night" | "morning" | "afternoon"
type Rng = () => number

function rng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(r: Rng, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]
}
const between = (r: Rng, lo: number, hi: number) => lo + r() * (hi - lo)
function phaseOf(d: Date): Phase {
  const h = d.getHours()
  if (h >= 5 && h < 12) return "morning"
  if (h >= 12 && h < 18) return "afternoon"
  return "night"
}

const clock = (d: Date) =>
  d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })

function duration(ms: number): { h: number; m: number } {
  const mins = Math.max(0, Math.round(ms / 60000))
  return { h: Math.floor(mins / 60), m: mins % 60 }
}

function ago(from: Date, to: Date): string {
  const { h, m } = duration(to.getTime() - from.getTime())
  if (h === 0 && m < 2) return "just now"
  if (h === 0) return `${m} minutes ago`
  if (h === 1) return "an hour ago"
  return `${h} hours ago`
}

/** "last night" once the date has rolled over, "tonight" before it has */
function whichNight(kickedAt: Date, now: Date): string {
  const sameDay = kickedAt.toDateString() === now.toDateString()
  // a kick at 01:00 belongs to the previous evening
  if (kickedAt.getHours() < 5)
    return phaseOf(now) === "night" ? "tonight" : "last night"
  return sameDay ? "tonight" : "last night"
}

const mmss = (s: number) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const mm = String(m).padStart(h ? 2 : 1, "0")
  return `${h ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`
}

// Pillowcase tints; one per note.
const PAPERS = ["lavender", "mist", "sage", "rose"] as const

const OPEN = {
  night: [
    "It's {time}. Bed.",
    "Okay, that's enough YouTube for one night.",
    "You were doing the slow blink again, so I paused it.",
  ],
  morning: [
    "Good morning, sleepyhead.",
    "Morning. You made it through the night.",
    "Hi. I hope you slept like a rock.",
  ],
  afternoon: [
    "Good afternoon, sleepyhead. You must have needed that.",
    "Afternoon already? Look at you, resting.",
  ],
}
const VIDEO = [
  "I stopped {video} at {at}. It'll wait for you.",
  "{video} is paused at {at}, right where you left it.",
]
const NO_VIDEO = [
  "The queue's saved. Nothing will autoplay while you're gone.",
  "I turned it off before one more video could turn into four.",
]
const TENDER = [
  "Watching things with you is my favourite part of the day, even through a screen.",
  "Thanks for staying up with me. Now please stop doing that.",
  "I like that our days end in the same place, even when we don't.",
  "You're very cute when you insist you're not tired.",
]
const CLOSE = {
  night: [
    "Sleep well. I'll be the first message you see.",
    "Phone down, eyes closed. See you in the morning.",
  ],
  day: [
    "Drink some water before you open anything else.",
    "Text me when you're up. I want to hear how you slept.",
  ],
}
const SIGN = ["Me", "Yours", "Still awake, unfortunately"]

/** a hand-drawn-looking polyline: points nudged by noise, drawn twice */
function wobble(r: Rng, pts: [number, number][], j = 1.6): string {
  return pts
    .map(
      ([x, y], i) =>
        `${i ? "L" : "M"}${(x + between(r, -j, j)).toFixed(1)} ${(y + between(r, -j, j)).toFixed(1)}`,
    )
    .join("")
}

function doodle(r: Rng): string[] {
  const kind = pick(r, ["moon", "star", "heart", "zzz"] as const)
  const ring = (
    cx: number,
    cy: number,
    rad: number,
    a0: number,
    a1: number,
    n = 28,
  ) =>
    Array.from({ length: n + 1 }, (_, i): [number, number] => {
      const a = a0 + ((a1 - a0) * i) / n
      return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]
    })
  let shape: [number, number][][]
  if (kind === "moon") {
    const outer = ring(50, 50, 34, -2.1, 2.1)
    const inner = ring(64, 50, 28, 1.9, -1.9)
    shape = [[...outer, ...inner, outer[0]]]
  } else if (kind === "star") {
    shape = [
      Array.from({ length: 11 }, (_, i): [number, number] => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const rad = i % 2 ? 15 : 36
        return [50 + Math.cos(a) * rad, 52 + Math.sin(a) * rad]
      }),
    ]
  } else if (kind === "heart") {
    shape = [
      Array.from({ length: 41 }, (_, i): [number, number] => {
        const t = (i / 40) * Math.PI * 2
        return [
          50 + 2.1 * 16 * Math.sin(t) ** 3,
          48 -
            2.1 *
              (13 * Math.cos(t) -
                5 * Math.cos(2 * t) -
                2 * Math.cos(3 * t) -
                Math.cos(4 * t)),
        ]
      }),
    ]
  } else {
    const z = (x: number, y: number, s: number): [number, number][] => [
      [x, y],
      [x + s, y],
      [x, y + s],
      [x + s, y + s],
    ]
    shape = [z(14, 58, 22), z(46, 34, 17), z(72, 16, 12)]
  }
  return shape.flatMap((s) => [wobble(r, s), wobble(r, s, 2.4)])
}

export default function Goodnight(props: { seed: number; time: number }) {
  const r = rng(props.seed)
  const paper = pick(r, PAPERS)
  const open = {
    night: pick(r, OPEN.night),
    morning: pick(r, OPEN.morning),
    afternoon: pick(r, OPEN.afternoon),
  }
  const video = pick(r, VIDEO)
  const noVideo = pick(r, NO_VIDEO)
  const tender = pick(r, TENDER)
  const close = { night: pick(r, CLOSE.night), day: pick(r, CLOSE.day) }
  const sign = pick(r, SIGN)
  const sketch = doodle(r)
  const tilt = between(r, -8, 8)
  const videoId = view.videoId

  const kickedAt = new Date()
  const [now, setNow] = createSignal(kickedAt)
  const tick = () => setNow(new Date())
  // the laptop sleeps through the night; catch up the moment it wakes
  const timer = setInterval(tick, 60_000)
  document.addEventListener("visibilitychange", tick)
  onCleanup(() => {
    clearInterval(timer)
    document.removeEventListener("visibilitychange", tick)
  })

  const phase = createMemo(() => phaseOf(now()))
  const lines = createMemo(() => [
    open[phase()].replace("{time}", clock(kickedAt)),
    videoId
      ? video
          .replace("{video}", `\u201c${titleOf(videoId)}\u201d`)
          .replace("{at}", mmss(props.time))
      : noVideo,
    tender,
    phase() === "night" ? close.night : close.day,
  ])

  return (
    <div class="gn-note" data-paper={paper}>
      <article class="gn-note-sheet">
        <p class="gn-note-meta">
          Left at {clock(kickedAt)} {whichNight(kickedAt, now())}
          {phase() === "night" ? "" : `, ${ago(kickedAt, now())}`}
        </p>
        <For each={lines().map((l, i) => ({ l, i }))}>
          {({ l, i }) => (
            <p class="gn-note-line" style={{ "--i": i }}>
              {l}
            </p>
          )}
        </For>
        <p class="gn-note-sign" style={{ "--i": 4 }}>
          {sign}
        </p>
        <svg
          class="gn-note-doodle"
          viewBox="0 0 100 100"
          style={{ rotate: `${tilt}deg` }}
          aria-hidden="true"
        >
          <For each={sketch}>{(d) => <path d={d} pathLength="1" />}</For>
        </svg>
        <button
          class="gn-note-btn"
          type="button"
          onClick={() => session.rejoin()}
        >
          Rejoin
        </button>
      </article>
    </div>
  )
}
