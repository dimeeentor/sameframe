import { createSignal, For, Show } from "solid-js"
import { thumb } from "../app/domain"
import { session, view } from "../state/session"
import { titleOf } from "../state/titles"
import Icon from "./Icon"

// Theater: the player takes the whole screen (and the browser goes
// fullscreen where it allows). While the room plays there is only the video;
// the moment it pauses, an intermission comes up with the queue as posters.

const [theater, setTheaterSig] = createSignal(false)
export { theater }

export function setTheater(on: boolean) {
  if (on === theater()) return
  setTheaterSig(on)
  // fullscreen is a bonus: where it's refused (iOS) the theater still fills the tab
  if (on && !document.fullscreenElement)
    document.documentElement
      .requestFullscreen?.({ navigationUI: "hide" })
      .catch(() => {})
  if (!on && document.fullscreenElement)
    document.exitFullscreen().catch(() => {})
}

// Esc in fullscreen belongs to the browser; follow it out of the theater too
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && theater()) setTheaterSig(false)
})

/** Goes inside .player-wrap; shows while the theater is open and the room is paused. */
export function Intermission() {
  const upcoming = () =>
    view.queue.slice(view.queueIndex + 1, view.queueIndex + 5)

  return (
    <Show when={theater() && view.videoId && !view.isPlaying}>
      <div class="im">
        <div class="im-body">
          <p class="im-kicker">Paused</p>
          <h2 class="im-title">{titleOf(view.videoId!)}</h2>
          <div class="im-actions">
            <button
              class="btn primary large im-go"
              type="button"
              onClick={() => session.togglePlay()}
            >
              <Icon name="play" />
              Resume for everyone
            </button>
            <button
              class="btn subtle large im-leave"
              type="button"
              onClick={() => setTheater(false)}
            >
              Leave theater
            </button>
          </div>

          <Show when={upcoming().length}>
            <ol class="im-posters" aria-label="Up next">
              <For each={upcoming()}>
                {(id, k) => (
                  <li style={{ "--k": k() }}>
                    <button
                      class="im-poster"
                      type="button"
                      onClick={() => session.loadVideo(id)}
                    >
                      <span class="im-poster-img">
                        <img src={thumb(id)} loading="lazy" alt="" />
                      </span>
                      <span class="im-poster-title">{titleOf(id)}</span>
                    </button>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </div>
      </div>
    </Show>
  )
}
