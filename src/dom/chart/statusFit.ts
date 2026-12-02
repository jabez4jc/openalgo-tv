// Each pane's info line never cuts a number or a word (Milestone 3, task 9c, from the owner's TV: at
// 2 x 2 the line read "MCX:CRUDEOIL18DEC26FUT 15m O 8,103.00 H 8,118.00 L 8,090.00 C 8").
//
// openalgo-charts 2.7.5 draws it in the widget's status line (statusline.ts `mountStatusline`):
// one flex row of whole items (the title, `EXCHANGE:SYMBOL` and the interval; O, H, L, C; the bar's
// change; volume; open interest; the bar's time; the market status; a message; the time zone),
// 10 px of padding a side, 12 px between items, no wrap, clipped at its right edge. It offers no
// compact form, no width hook and no priority: its only switches (the chart's status-line options)
// take O, H, L and C off together. So the page drops whole items from the least useful end until
// the row fits, by LINE_DROPS: the message (it would end in an ellipsis), the time zone, the bar's
// time, open interest, volume, the market status, O, H and L, the exchange (the symbol stays), and
// last the change. The symbol, the interval and C never go. A dropped item leaves the row's flow
// and is not painted, but keeps its box, so the page measures every item in one read.
//
// The page marks the row (`data-oa-drop`, its drops' names) and LINE_FIT_CSS does the rest; the
// title's symbol without its exchange is drawn from the title's `data-oa-sym`. Neither attribute
// is one the widget reads or writes, so its own updates go on as before.

/** The status line's items, by the widget's class for each (`oac-statusline__<key>`). */
export type LineItemKey =
  | 'title'
  | 'o'
  | 'h'
  | 'l'
  | 'c'
  | 'chg'
  | 'vol'
  | 'oi'
  | 'time'
  | 'market'
  | 'msg'
  | 'tz'
  | 'other'

/** What gives way, least useful first. */
export const LINE_DROPS = [
  'msg',
  'tz',
  'time',
  'oi',
  'vol',
  'market',
  'o',
  'hl',
  'ex',
  'chg',
] as const
export type LineDrop = (typeof LINE_DROPS)[number]

const DROPPED: Record<LineDrop, readonly LineItemKey[]> = {
  msg: ['msg'],
  tz: ['tz'],
  time: ['time'],
  oi: ['oi'],
  vol: ['vol'],
  market: ['market'],
  o: ['o'],
  hl: ['h', 'l'],
  ex: [],
  chg: ['chg'],
}

/**
 * A line as measured: the room inside its padding, the gap between items, the width the
 * exchange's prefix (`MCX:`) takes in the title (0 without one), and each item the widget shows,
 * in order, at its whole width.
 */
export type LineParts = {
  room: number
  gap: number
  prefix: number
  items: ReadonlyArray<{ key: LineItemKey; width: number }>
}

/** The line's width with `drops` taken out. */
export function lineWidth(line: LineParts, drops: readonly LineDrop[]): number {
  const gone = new Set(drops.flatMap((d) => DROPPED[d]))
  const shown = line.items.filter((item) => !gone.has(item.key))
  const ex = drops.includes('ex') ? line.prefix : 0
  const widths = shown.map((item) => (item.key === 'title' ? item.width - ex : item.width))
  return widths.reduce((a, b) => a + b, 0) + line.gap * Math.max(0, shown.length - 1)
}

/** What the line gave way to fit: no more than it needs, in order, of what it holds. */
function holds(line: LineParts, drop: LineDrop): boolean {
  if (drop === 'ex') return line.prefix > 0 && line.items.some((item) => item.key === 'title')
  return line.items.some((item) => DROPPED[drop].includes(item.key))
}

/** A fraction of a pixel the browser's own rounding may add. */
const SLACK = 0.5

/** The fewest drops, in LINE_DROPS order, that fit the line in its room. */
export function lineDrops(line: LineParts): LineDrop[] {
  const held = LINE_DROPS.filter((d) => holds(line, d))
  for (let k = 0; k <= held.length; k++) {
    const drops = held.slice(0, k)
    if (lineWidth(line, drops) <= line.room + SLACK) return drops
  }
  return held
}

const ITEM_KEYS: readonly LineItemKey[] = [
  'title',
  'o',
  'h',
  'l',
  'c',
  'chg',
  'vol',
  'oi',
  'time',
  'market',
  'msg',
  'tz',
]
const LINE = '.oac-statusline'
const ITEM = (key: LineItemKey) => `${LINE}__${key}`

/**
 * The page's rule for a dropped item: out of the row's flow and unpainted, with its box kept so it
 * can be measured; with the exchange dropped, the title draws its symbol alone, styled as the
 * widget styles the symbol.
 */
export const LINE_FIT_CSS = [
  `${[
    ...LINE_DROPS.flatMap((d) =>
      DROPPED[d].map((key) => `${LINE}[data-oa-drop~="${d}"] > ${ITEM(key)}`),
    ),
    `${LINE}[data-oa-drop~="ex"] ${ITEM('title')} > ${LINE}__sym`,
  ].join(',')}{position:absolute;left:0;top:0;visibility:hidden;pointer-events:none}`,
  `${LINE}[data-oa-drop~="ex"] ${ITEM('title')}::before{content:attr(data-oa-sym);` +
    'color:var(--oac-tx-strong);font-weight:600;letter-spacing:.3px}',
].join('\n')

const keyOf = (el: Element): LineItemKey =>
  ITEM_KEYS.find((key) => el.classList.contains(`oac-statusline__${key}`)) ?? 'other'

const px = (value: string, fallback: number) => {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : fallback
}

/** The widget's own padding (10 px a side) and gap (12 px), when the page cannot read them. */
const PAD = 10
const GAP = 12

/** The symbol's text node and where its exchange's prefix ends (after the colon), or null. */
function symbolText(line: HTMLElement): { text: Text; end: number } | null {
  const node = line.querySelector(`${ITEM('title')} > ${LINE}__sym`)?.firstChild
  if (!(node instanceof Text)) return null
  const colon = node.data.indexOf(':')
  return { text: node, end: colon > 0 ? colon + 1 : 0 }
}

/** The width the exchange's prefix takes, measured as the browser draws it. */
function prefixWidth(line: HTMLElement, at: { text: Text; end: number }): number {
  if (at.end === 0) return 0
  const range = line.ownerDocument.createRange()
  range.setStart(at.text, 0)
  range.setEnd(at.text, at.end)
  const measured =
    typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : NaN
  if (Number.isFinite(measured) && measured > 0) return measured
  // a browser that cannot measure a range: the symbol's width, by its share of the characters
  const sym = at.text.parentElement?.getBoundingClientRect().width ?? 0
  return (sym * at.end) / Math.max(1, at.text.data.length)
}

/** The line as it stands, each item whole. */
function measure(line: HTMLElement): LineParts {
  const style = line.ownerDocument.defaultView?.getComputedStyle(line)
  const pad = style ? px(style.paddingLeft, PAD) + px(style.paddingRight, PAD) : PAD * 2
  const gap = style ? px(style.columnGap, GAP) : GAP
  const at = symbolText(line)
  const prefix = at === null ? 0 : prefixWidth(line, at)
  const exDropped = (line.dataset.oaDrop ?? '').split(' ').includes('ex')
  const items = [...line.children].flatMap((el) => {
    if (!(el instanceof HTMLElement) || el.hidden) return []
    const key = keyOf(el)
    // the message shrinks and ends in an ellipsis rather than overflow: its text's whole width
    const width = key === 'msg' ? el.scrollWidth : el.getBoundingClientRect().width
    // the title without its symbol's prefix while that is dropped: its whole width again
    return [{ key, width: key === 'title' && exDropped ? width + prefix : width }]
  })
  return { room: line.clientWidth - pad, gap, prefix, items }
}

/** Fits one line now: its drops, and its symbol without the exchange for the title to draw. */
export function fitLine(line: HTMLElement): void {
  if (!line.isConnected || line.clientWidth <= 0) return
  const at = symbolText(line)
  const title = line.querySelector<HTMLElement>(ITEM('title'))
  const symbol = at === null ? '' : at.text.data.slice(at.end)
  if (title !== null && title.dataset.oaSym !== symbol) title.dataset.oaSym = symbol
  const drops = lineDrops(measure(line)).join(' ')
  if ((line.dataset.oaDrop ?? '') !== drops) line.dataset.oaDrop = drops
}

export type LineFitter = {
  /** Keeps the line fitted from now on: on what the widget writes in it and on its size. */
  watch(line: HTMLElement): void
  dispose(): void
}

export function createLineFitter(): LineFitter {
  const due = new Set<HTMLElement>()
  const watched = new WeakSet<HTMLElement>()
  let frame: number | null = null
  const flush = () => {
    frame = null
    const lines = [...due]
    due.clear()
    for (const line of lines) fitLine(line)
  }
  // once a frame at most: a live price rewrites the line on every tick
  const soon = (line: HTMLElement) => {
    due.add(line)
    if (frame === null) frame = requestAnimationFrame(flush)
  }
  const mutations = new MutationObserver((records) => {
    for (const r of records) {
      const line = (r.target instanceof Element ? r.target : r.target.parentElement)?.closest(LINE)
      if (line instanceof HTMLElement) soon(line)
    }
  })
  const sizes =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          for (const e of entries) if (e.target instanceof HTMLElement) soon(e.target)
        })
      : null
  return {
    watch(line) {
      if (watched.has(line)) return
      watched.add(line)
      // the widget's text and its hidden switches; the page's own attributes are not watched
      mutations.observe(line, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden'],
      })
      sizes?.observe(line)
      soon(line)
    },
    dispose() {
      mutations.disconnect()
      sizes?.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      due.clear()
    },
  }
}
