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
// "об одинадцятій", but "о будь-якій іншій"
const at = (d: Date) => `${d.getHours() === 11 ? "об" : "о"} ${clock(d)}`

function duration(ms: number): { h: number; m: number } {
  const mins = Math.max(0, Math.round(ms / 60000))
  return { h: Math.floor(mins / 60), m: mins % 60 }
}

const count = (n: number, [one, few, many]: [string, string, string]) => {
  const c = new Intl.PluralRules("uk").select(n)
  return `${n} ${c === "one" ? one : c === "few" ? few : many}`
}

function ago(from: Date, to: Date): string {
  const { h, m } = duration(to.getTime() - from.getTime())
  if (h === 0 && m < 2) return "щойно"
  if (h === 0) return `${count(m, ["хвилину", "хвилини", "хвилин"])} тому`
  if (h === 1) return "годину тому"
  return `${count(h, ["годину", "години", "годин"])} тому`
}

/** "минулої ночі" once the date has rolled over, "сьогодні" before it has */
function whichNight(kickedAt: Date, now: Date): string {
  const sameDay = kickedAt.toDateString() === now.toDateString()
  // a kick at 01:00 belongs to the previous evening
  if (kickedAt.getHours() < 5)
    return phaseOf(now) === "night" ? "сьогодні" : "минулої ночі"
  return sameDay ? "сьогодні" : "минулої ночі"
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

// Ukrainian, written to her. The sender's own voice avoids gendered past
// tense ("я поставив/поставила") so the note reads right from anyone.
const OPEN = {
  night: [
    "Уже {time}. У ліжко.",
    "Все, ютубу на сьогодні досить.",
    "Бачу, очі вже злипаються. Ставлю на паузу.",
    "Так, стоп. Уже {time}, і ти йдеш спати.",
    "Пульт конфісковано. Ну, вкладку.",
    "Твої повіки подали скаргу, тож сеанс завершено.",
    "Терміново: {when} одна дівчина досі не спала. Тепер спить.",
    "Знаю, ти казала «ще одне». Це було три відео тому.",
    "Відбій. Це наказ адміна кімнати.",
  ],
  morning: [
    "Доброго ранку, соню.",
    "Доброго ранку. Ось ти й прокинулася.",
    "Привіт. Сподіваюся, ти спала як убита.",
    "Відбій був {when}, а тепер глянь, яка ти виспана.",
    "Доброго ранку. Ця записка чекала на тебе всю ніч.",
    "Прокидайся. Сяяти можна й після кави.",
    "Привіт, сонце. Інтернет нікуди не подівся.",
    "Доброго ранку. Подушка каже, що з тобою було дуже затишно.",
  ],
  afternoon: [
    "Добрий день, соню. Видно, тобі це було треба.",
    "Уже обід? Оце ти відпочила.",
    "Привіт, чемпіонко з пізніх підйомів.",
    "Добрий день. Давай вдамо, що зараз ранок.",
  ],
}
const VIDEO = [
  "Відео {video} стоїть на {at}. Воно нікуди не втече.",
  "Пауза на {at} у {video}, саме там, де ти зупинилася.",
  "Ми додивилися {video} до {at}. Решту залишимо на вечір.",
  "Відео {video} завмерло на {at}. Жодних спойлерів, доки ти не повернешся.",
  "{video} лишається на {at}. Без тебе далі не дивлюся, обіцяю.",
]
const NO_VIDEO = [
  "Черга збережена. Поки тебе немає, нічого само не ввімкнеться.",
  "Вимикаю, поки одне відео не перетворилося на чотири.",
  "У кімнаті тепер тихо. Вона нас дочекається.",
  "Нічого не грає, а отже, немає нічого важливішого за сон.",
]
const TENDER = [
  "Найбільше за день я люблю дивитися щось разом із тобою, навіть через екран.",
  "Дякую, що не спиш разом зі мною. А тепер, будь ласка, припини.",
  "Мені подобається, що навіть на відстані ми закінчуємо день разом.",
  "Ти дуже мила, коли запевняєш, що зовсім не втомилася.",
  "Кожне відео краще, коли ти смієшся з нього на секунду раніше за мене.",
  "Дивитися, як ти засинаєш посеред речення, краще за будь-який фінал.",
  "Десь між рекламою і титрами ти стала людиною, з якою мені найкраще нічого не робити.",
  "Відстань схожа на дуже довге завантаження. Ми дочекаємося.",
  "Тільки тобі можна обирати наступне відео. Ну, майже завжди.",
  "Нехай тобі насниться щось краще, ніж те, що ми дивилися.",
  "Той самий кадр, той самий час, різні подушки. Поки що.",
]
const CLOSE = {
  night: [
    "Солодких снів. Зранку на тебе вже чекатиме моє повідомлення.",
    "Телефон убік, очі заплющ. Побачимося зранку.",
    "Надобраніч. Ковдру натягни до самого носа, будь ласка.",
    "Нехай насниться щось гарне. Бажано я.",
    "Лягай. Я поруч, хоч і на відстані.",
  ],
  day: [
    "Спершу випий води, а вже потім відкривай щось інше.",
    "Напиши, як прокинешся. Хочу знати, як ти спала.",
    "Спочатку сніданок, ютуб потім. Тепер такі правила.",
    "Гарного дня. Увечері знову сюди?",
    "Потягнись, усміхнись, а тоді напиши мені. Саме в такому порядку.",
  ],
}
const SIGN = [
  "Я",
  "Твоя людина",
  "Досі не сплю, на жаль",
  "З любов'ю, адмін кімнати",
  "Людина, яка ніжно тебе вигнала",
  "З пультом у руці і з любов'ю",
]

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
    open[phase()]
      .replace("{time}", clock(kickedAt))
      .replace("{when}", at(kickedAt)),
    videoId
      ? video
          .replace("{video}", `«${titleOf(videoId)}»`)
          .replace("{at}", mmss(props.time))
      : noVideo,
    tender,
    phase() === "night" ? close.night : close.day,
  ])

  return (
    <div class="gn-note" data-paper={paper} lang="uk">
      <article class="gn-note-sheet">
        <p class="gn-note-meta">
          Написано {at(kickedAt)} {whichNight(kickedAt, now())}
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
          Повернутися
        </button>
      </article>
    </div>
  )
}
