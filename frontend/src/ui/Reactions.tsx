import { createSignal, For, onCleanup, Show } from "solid-js"
import { REACTIONS, type Reaction } from "../app/domain"
import { session } from "../state/session"

// Emoji that float up over the picture: yours on the right, theirs on the
// left with their device label under it. Never stored; gone in ~3s.

const NAMES: Record<Reaction, string> = {
  "😂": "Laughing",
  "🥰": "Love",
  "😮": "Wow",
  "😭": "Crying",
  "🔥": "Fire",
  "👀": "Look",
}

type Bubble = {
  id: number
  emoji: Reaction
  /** null for your own */
  from: string | null
  x: number
  drift: number
  rot: number
  dur: number
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)

// module-level: the now-row tray and the fullscreen tray feed the same layer
const [bubbles, setBubbles] = createSignal<Bubble[]>([])
const [announce, setAnnounce] = createSignal("")
let n = 0

function show(emoji: Reaction, from: string | null) {
  const b: Bubble = {
    id: n++,
    emoji,
    from,
    x: rand(0, 9),
    drift: rand(-26, 26),
    rot: rand(-14, 14),
    dur: rand(2200, 2900),
  }
  // cap what's on screen so a tap storm can't bury the picture
  setBubbles((bs) => [...bs.slice(-17), b])
}

export function ReactionTray() {
  return (
    <div class="emotes" role="group" aria-label="Send a reaction">
      <For each={REACTIONS}>
        {(emoji) => (
          <button
            class="emote"
            type="button"
            title={NAMES[emoji]}
            aria-label={`Send ${NAMES[emoji]}`}
            onClick={() => {
              show(emoji, null)
              session.react(emoji)
            }}
          >
            {emoji}
          </button>
        )}
      </For>
    </div>
  )
}

/** Goes inside .player-wrap so it comes along into fullscreen. */
export function ReactionLayer() {
  onCleanup(
    session.onReaction((emoji, from) => {
      show(emoji, from)
      setAnnounce(`${from} reacted ${NAMES[emoji]}`)
    }),
  )
  onCleanup(() => setBubbles([]))

  return (
    <>
      <div class="emote-layer" aria-hidden="true">
        <For each={bubbles()}>
          {(b) => (
            <span
              class={["emote-float", b.from === null ? "mine" : "theirs"]}
              style={{
                "--x": `${b.x}%`,
                "--drift": `${b.drift}px`,
                "--rot": `${b.rot}deg`,
                "--dur": `${b.dur}ms`,
              }}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget)
                  setBubbles((bs) => bs.filter((x) => x.id !== b.id))
              }}
            >
              <span class="emote-glyph">{b.emoji}</span>
              <Show when={b.from}>
                <span class="emote-who">{b.from}</span>
              </Show>
            </span>
          )}
        </For>
      </div>
      <span class="sr-only" aria-live="polite">
        {announce()}
      </span>
      {/* the now row is hidden in fullscreen, so sending moves to the edge */}
      <div class="emotes-edge">
        <ReactionTray />
      </div>
    </>
  )
}
