// The chart screen's words (TV design 5.3). The sync line's sentences are the phone's
// (features/chart/hooks/useChartSetupNote.ts SETUP_COPY), with "phone" changed to "TV". Since task
// 9a (ruling M2-R18) the top bar is the active pane's controls, and chart sync says something only
// when it applies, in one line under the top bar (`syncNote`). The pane menu's words, the
// intervals in plain words and the named colours the remote picks a study's colour from are here
// too.
import type { ChartSyncStatus } from '~/core/chartsync/contract'
import { istClock, istDate } from '~/core/realtime/marketHours'
import type { Catalog, PaneInfo } from '~/dom/bridge/protocol'
import type { TvLayout } from './layouts'

/** A page not ready in time, or one whose first load failed without a message. */
export const TIMEOUT_COPY = "The chart didn't load."
/** The OS killed the WebView's renderer. */
export const GONE_COPY = 'The chart was closed to free memory.'

export const CHART_COPY = {
  reload: 'Reload',
  settings: 'Settings',
  layout: 'Layout',
  /** The Layout menu's mark on the layout on screen. */
  current: 'Current',
  /** A web layout larger than the grid's cap (TV design 7). */
  capped: (shown: number, total: number) =>
    `Showing ${shown} of the ${total} charts in your OpenAlgo web layout`,
  loading: 'Loading the chart…',
  synced: 'Chart setup comes from OpenAlgo web',
  syncedAsOf: (ms: number) =>
    `Chart setup comes from OpenAlgo web, as fetched on ${fetchedWhen(ms)}`,
  waiting: 'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
  empty: 'Open the chart on OpenAlgo web once to bring its setup here',
  changed: 'Chart setup changed on OpenAlgo web. Select Sync now to see it.',
  syncNow: 'Sync now',
  noScope:
    'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
  updateApp: 'Update the app to use your chart setup from OpenAlgo web',
} as const

/** Inside a pane (task 8): the plan's words. */
export const PANE_HINT =
  'Left and Right scroll, Up and Down zoom, Select for the menu, Back to leave'

/**
 * The hint line in the grid for the focused pane's place (task 9a, design 5.0: the hint is true):
 * Down reaches the chart tools from the bottom row only, and Up the top bar from the top row only;
 * otherwise they move to the pane below or above.
 */
export function gridHint(row: { top: boolean; bottom: boolean }): string {
  if (!row.top && !row.bottom) return 'OK: open chart · Up/Down: move'
  return [
    'OK: open chart',
    row.bottom ? 'Down: chart tools' : 'Down: move',
    row.top ? 'Up: top bar' : 'Up: move',
  ].join(' · ')
}

/**
 * The chart's hint line (ruling M2-R16 item 2): what the keys do where the focus is, in words.
 * The grid's, the pane's and the tools' are the owner's (ruling M2-R17); the top bar's is ruling
 * M2-R18's. Each is true for where the focus is (task 9a): the grid's for a pane in a single row
 * (gridHint for the others), the loading cover's, the pane notice's Reload, the line under the top
 * bar's Sync now, a page that cannot be shown (Reload, and the top bar over it), and inside the
 * pane menu (each panel and each kind of setting).
 */
export const HINT_COPY = {
  grid: gridHint({ top: true, bottom: true }),
  pane: PANE_HINT,
  toolbar: 'OK: apply · Up: back to the chart',
  topBar: 'OK: change · Left/Right: move · Down: chart',
  cover: 'The chart is loading · Up: top bar',
  reload: 'OK: reload · Up: top bar · Down: chart',
  syncNow: 'OK: sync now · Up: top bar · Down: chart',
  failed: 'OK: reload · Up: top bar',
  topBarFailed: 'OK: open · Left/Right: move · Down: reload',
  menu: 'OK: pick · Back: close',
  submenu: 'OK: pick · Back: go back',
  stepper: 'Left/Right: change · OK: apply · Back: go back',
  toggle: 'OK: switch · Back: go back',
  colour: 'OK: pick a colour · Back: go back',
  apply: 'OK: apply · Back: go back',
  back: 'OK: go back',
  /** A setting its study turns off while another one has some value (task 9b). */
  inactive: 'Off with these settings · Back: go back',
} as const

/** The top bar's buttons (ruling M2-R18): what each is, until the chart says what it shows. */
export const TOP_COPY = {
  symbol: 'Symbol',
  interval: 'Interval',
  chartType: 'Chart type',
  indicators: 'Indicators',
} as const

/** The longest symbol the top bar shows whole; a longer one ends in an ellipsis at this length. */
export const SYMBOL_CHARS = 16

/** A symbol as the top bar shows it: whole, or cut to SYMBOL_CHARS with an ellipsis. */
export function shortSymbol(symbol: string): string {
  return symbol.length <= SYMBOL_CHARS ? symbol : `${symbol.slice(0, SYMBOL_CHARS - 1)}…`
}

/**
 * An option or a future as OpenAlgo writes it: the underlying, the expiry (day, month, year), then
 * a strike with CE or PE, or FUT (`NIFTY02DEC2626000CE`, `NIFTY29DEC26FUT`).
 */
const DERIVATIVE =
  /^([A-Z0-9&_-]+?)(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})(?:(\d+(?:\.\d+)?)(CE|PE)|FUT)$/

/**
 * A symbol as the top bar and the pane menu show it (task 9b, from task 9a's review): an option is
 * its underlying, strike and side, then its expiry as the symbol writes it (`NIFTY 26000 CE
 * 02DEC26`); a future its underlying, FUT and expiry (`NIFTY FUT 29DEC26`). What a trader needs
 * comes first, so it is never the part cut off, and two contracts never look the same. Any other
 * symbol is shown as shortSymbol shows it.
 */
export function symbolLabel(symbol: string): string {
  const m = DERIVATIVE.exec(symbol)
  if (m === null) return shortSymbol(symbol)
  const [, under, day, month, year, strike, side] = m
  const expiry = `${day}${month}${year}`
  return strike === undefined ? `${under} FUT ${expiry}` : `${under} ${strike} ${side} ${expiry}`
}

/** The pane menu's words (task 9a, rulings M2-R14 and M2-R18). */
export const MENU_COPY = {
  symbol: 'Symbol',
  interval: 'Interval',
  chartType: 'Chart type',
  indicators: 'Indicators',
  fullScreen: 'Full screen',
  exitFullScreen: 'Exit full screen',
  reset: 'Reset view',
  syncNow: 'Sync now',
  add: 'Add indicator',
  remove: 'Remove indicator',
  settings: 'Indicator settings',
  apply: 'Apply',
  back: 'Back',
  on: 'On',
  off: 'Off',
  /** A colour that is none of the named ones (one the web set). */
  custom: 'Custom',
  /** The mark on what the pane shows now. */
  current: 'Current',
  /** A study without a group of its own. */
  other: 'Other',
} as const

/**
 * The colours a study's colour setting is picked from with the remote (ruling M2-R14): plain names,
 * each one colour. Blue and Red are the TradingView pair studies such as HalfTrend default to.
 */
export const NAMED_COLOURS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Blue', hex: '#2962ff' },
  { name: 'Red', hex: '#ef5350' },
  { name: 'Green', hex: '#00a63e' },
  { name: 'Orange', hex: '#ff9800' },
  { name: 'Purple', hex: '#9c27b0' },
  { name: 'Teal', hex: '#26a69a' },
  { name: 'Grey', hex: '#9e9e9e' },
  { name: 'Black', hex: '#000000' },
  { name: 'White', hex: '#ffffff' },
]

/** A colour by its name, or Custom for one that is none of them. */
export function colourName(value: string): string {
  const v = value.trim().toLowerCase()
  return NAMED_COLOURS.find((c) => c.hex === v)?.name ?? MENU_COPY.custom
}

/** The words of an interval's unit, one and many. */
const UNITS: Readonly<Record<string, [string, string]>> = {
  s: ['second', 'seconds'],
  m: ['minute', 'minutes'],
  h: ['hour', 'hours'],
  D: ['day', 'days'],
  W: ['week', 'weeks'],
  M: ['month', 'months'],
}

/**
 * An interval in plain words (design 5.0 item 6): `15m` is "15 minutes", `1h` "1 hour", `D` "1
 * day", `W` "1 week", `3M` "3 months". A code it does not know is shown as it is.
 */
export function intervalName(code: string): string {
  const m = /^(\d*)([smhDWM])$/.exec(code)
  const unit = m ? UNITS[m[2] as string] : undefined
  if (!m || unit === undefined) return code
  const n = m[1] === '' ? 1 : Number(m[1])
  return `${n} ${n === 1 ? unit[0] : unit[1]}`
}

/** The symbol search's words (task 9b; TV design 5.3, 5.6). */
export const SEARCH_COPY = {
  /** The microphone button, and the words on Google's voice input overlay. */
  mic: 'Say a symbol',
  prompt: 'Say a symbol',
  field: 'Symbol',
  retry: 'Retry',
  empty: (query: string) => `No symbols match ${query}`,
  heardNothing: 'Nothing was heard. Try again, or type the symbol.',
  voiceFailed: 'Voice input did not work. Type the symbol instead.',
  /** A search that failed with no sentence of the server's. */
  failed: 'The search did not work. Try again.',
} as const

/** The symbol search's hint line, true for where the focus is (ruling M2-R16 item 2). */
export const SEARCH_HINT = {
  mic: 'OK: speak · Down: type',
  field: 'Type a symbol · Down: results',
  list: 'OK: open chart · Back: return to chart',
  retry: 'OK: try again · Back: return to chart',
} as const

/** A row of the search: `RELIANCE · NSE · RELIANCE INDUSTRIES`. */
export function searchRow(r: { symbol: string; exchange: string; name?: string | null }): string {
  return [r.symbol, r.exchange, r.name ?? ''].filter((part) => part !== '').join(' · ')
}

/**
 * A change the page refused (task 9b, from task 9a's review): one line that names what did not
 * change, shown for REFUSED_MS, instead of nothing at all.
 */
export const refusedLine = (thing: string) => `Could not change ${thing}`
export const REFUSED_COPY = {
  symbol: 'the symbol',
  interval: 'the interval',
  chartType: 'the chart type',
  indicators: 'the indicators',
  settings: (study: string) => `the ${study} settings`,
} as const

/** The chart tools under the chart (ruling M2-R17): plain words, and the grid lines as they are. */
export const TOOL_COPY = {
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  reset: 'Reset view',
  gridLines: (on: boolean) => `Grid lines: ${on ? 'On' : 'Off'}`,
} as const

/** The Layout menu's names (owner, 2026-11-30). */
export const LAYOUT_COPY: Readonly<Record<TvLayout, string>> = {
  web: 'Web layout',
  '1x1': '1 x 1',
  '2h': '2 side by side',
  '2v': '2 stacked',
  '1+2': '1 + 2',
  '2x2': '2 x 2',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '28 Nov at 4:42 pm', in IST. */
export function fetchedWhen(ms: number): string {
  const [, m, d] = istDate(ms).split('-')
  const { hh, mm } = istClock(ms)
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? '?'} at ${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`
}

/**
 * What the line under the top bar says of chart sync, only when it applies (task 9a, ruling
 * M2-R18), and whether Sync now can help: nothing while the web's setup is on the TV as fetched
 * now (or chart sync is off), nor while an app open's first read is still out (nothing has failed
 * yet: fix rounds 1 and 2); a sentence for an empty web setup; a sentence with Sync now for a
 * setup the TV could not fetch (a read of this run gave no answer), or one that changed on the
 * web; a sentence alone where only the trader can help (a device without Charts, an app too old).
 */
export function syncNote(
  status: ChartSyncStatus | null,
): { line: string; syncNow: boolean } | null {
  if (status === null) return null
  switch (status.kind) {
    case 'off':
      return null
    case 'synced':
      return status.asOf === null
        ? null
        : { line: CHART_COPY.syncedAsOf(status.asOf), syncNow: true }
    case 'empty':
      return { line: CHART_COPY.empty, syncNow: false }
    case 'waiting':
      return status.failed ? { line: CHART_COPY.waiting, syncNow: true } : null
    case 'changed':
      return { line: CHART_COPY.changed, syncNow: true }
    case 'no_scope':
    case 'update_app':
      return { line: syncLine(status) as string, syncNow: false }
  }
}

/** What chart sync's status says in words: null where it is off (an older server, no provider). */
export function syncLine(status: ChartSyncStatus | null): string | null {
  if (status === null) return null
  switch (status.kind) {
    case 'off':
      return null
    case 'no_scope':
      return status.message ?? CHART_COPY.noScope
    case 'update_app':
      return CHART_COPY.updateApp
    case 'waiting':
      return CHART_COPY.waiting
    case 'empty':
      return CHART_COPY.empty
    case 'changed':
      return CHART_COPY.changed
    case 'synced':
      return status.asOf === null ? CHART_COPY.synced : CHART_COPY.syncedAsOf(status.asOf)
  }
}

/** A pane as the top bar names it: `NIFTY · 5m · Candles` (the chart type by the catalog's name). */
export function paneLine(pane: PaneInfo, catalog: Catalog | null): string {
  const type = catalog?.chartTypes.find((t) => t.id === pane.chartType)?.name ?? pane.chartType
  return [pane.symbol, pane.interval, type].filter((part) => part !== '').join(' · ')
}

/** The library's prefix on its own errors, which the trader has no use for. */
const LIBRARY_PREFIX = /^openalgo-charts:\s*/

/**
 * A pane's problem as its notice says it on one line (task 7b), or null when it has none: a load
 * that failed, candles that may be behind because a refresh failed in session, or no candles.
 */
export function paneProblem(pane: PaneInfo): string | null {
  const name = [pane.symbol, pane.interval].filter((part) => part !== '').join(' ')
  const why = (pane.message ?? '').replace(LIBRARY_PREFIX, '')
  switch (pane.status) {
    case 'error':
      return why === '' ? `Could not load ${name}` : `Could not load ${name}: ${why}`
    case 'stale':
      return why === '' ? `${name} may be out of date` : `${name} may be out of date: ${why}`
    case 'empty':
      return `No candles for ${name} yet`
    default:
      return null
  }
}
