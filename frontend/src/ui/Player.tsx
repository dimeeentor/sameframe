import {
  createEffect,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from "solid-js"
import { chooseResume, resumeCode, session, view } from "../state/session"
import { titleOf } from "../state/titles"
import Icon from "./Icon"
import { ReactionLayer, ReactionTray } from "./Reactions"
import { Intermission, setTheater, theater } from "./Theater"
import { Transition } from "./Transition"
import { fade, replayOn, swap } from "./motion"

const pad = (n: number) => String(n).padStart(2, "0")

export default function Player(props: { onheight?: (px: number) => void }) {
  const gateHint = () =>
    view.videoId
      ? `${titleOf(view.videoId)} is already playing. Join to pick it up in sync.`
      : "Join the room, then paste a YouTube link to start."

  let stage!: HTMLDivElement
  onSettled(() => {
    const ro = new ResizeObserver(() => props.onheight?.(stage.clientHeight))
    ro.observe(stage)
    return () => ro.disconnect()
  })

  // the theater needs something to show; leaving the room or the video closes it
  createEffect(
    () => view.joined && !!view.videoId,
    (ok) => void (ok || setTheater(false)),
  )
  onCleanup(() => setTheater(false))

  return (
    <div
      class={[
        "stage",
        { playing: view.isPlaying && !!view.videoId, theater: theater() },
      ]}
      ref={(el) => (stage = el)}
    >
      <div class="frame">
        <div class={["player-wrap", { dimmed: !view.joined }]}>
          <div ref={(el) => session.attachPlayer(el)} id="player"></div>

          <Show when={view.joined && view.videoId}>
            <ReactionLayer />
            <Intermission />
          </Show>

          {/* one persistent placeholder so the leader keeps sweeping while only the copy swaps */}
          <Transition
            enter={(el) => fade(el, { duration: 200 })}
            exit={(el) => fade(el, { duration: 260, out: true })}
          >
            <Show when={!view.joined || !view.videoId}>
              <div class="placeholder">
                <div class="leader" aria-hidden="true">
                  <span class="leader-sweep"></span>
                  <span class="leader-ring"></span>
                  <span class="leader-ring inner"></span>
                  <span class="leader-cross"></span>
                </div>
                <div
                  class="placeholder-inner"
                  ref={replayOn(
                    () => (resumeCode() ? "resume" : view.joined),
                    swap,
                  )}
                >
                  <Switch>
                    <Match when={resumeCode()}>
                      <h2>Pick up where you left off?</h2>
                      <p>
                        Room <span class="resume-code">{resumeCode()}</span> is
                        still open.
                      </p>
                      <div class="resume-actions">
                        <button
                          class="btn primary large"
                          type="button"
                          onClick={() => chooseResume(true)}
                        >
                          Continue
                        </button>
                        <button
                          class="btn subtle large"
                          type="button"
                          onClick={() => chooseResume(false)}
                        >
                          Start fresh
                        </button>
                      </div>
                    </Match>
                    <Match when={!view.joined}>
                      <h2>Watch together</h2>
                      <p>{gateHint()}</p>
                      <button
                        class="btn primary large"
                        type="button"
                        onClick={() => session.join()}
                      >
                        Join room
                      </button>
                    </Match>
                    <Match when={true}>
                      <h2>Nothing on screen yet</h2>
                      <p>Paste a YouTube link to start the show.</p>
                    </Match>
                  </Switch>
                </div>
              </div>
            </Show>
          </Transition>
        </div>
      </div>

      <Transition
        enter={(el) => fade(el, { duration: 160 })}
        exit={(el) => fade(el, { duration: 160, out: true })}
      >
        <Show when={view.videoId}>
          {(id) => (
            <div class="strip">
              <span
                class="strip-state"
                title={view.isPlaying ? "Playing" : "Paused"}
              >
                <Show
                  when={view.isPlaying}
                  fallback={<Icon name="pause" stroke={2.4} />}
                >
                  <span class="bars" aria-hidden="true">
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                  </span>
                </Show>
              </span>
              <span class="strip-title-cell">
                <span class="strip-title" ref={replayOn(id, swap)}>
                  {titleOf(id())}
                </span>
              </span>
              <Show when={view.queueIndex >= 0}>
                <span
                  class="strip-pos"
                  aria-label={`Video ${view.queueIndex + 1} of ${view.queue.length}`}
                >
                  {pad(view.queueIndex + 1)}
                  <i>/</i>
                  {pad(view.queue.length)}
                </span>
              </Show>
              <Show when={view.joined}>
                <ReactionTray />
                <button
                  class="btn subtle theater-btn"
                  type="button"
                  title="Theater (T)"
                  onClick={() => setTheater(true)}
                >
                  <Icon name="theater" />
                  Theater
                </button>
              </Show>
            </div>
          )}
        </Show>
      </Transition>
    </div>
  )
}
