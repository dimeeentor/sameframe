import { createSignal } from "solid-js"

// Theater: the player takes the whole screen (and the browser goes
// fullscreen where it allows).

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
