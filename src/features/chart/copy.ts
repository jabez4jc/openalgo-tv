// The chart screen's words (TV design 5.3). The sync line's sentences are the phone's
// (features/chart/hooks/useChartSetupNote.ts SETUP_COPY), with "phone" changed to "TV". Since task
// 9a (ruling M2-R18) the top bar is the active pane's controls, and chart sync says something only
// when it applies, in one line under the top bar (`syncNote`), and in Settings (`statusLine`, and
// the studies left out, `droppedLine`: the phone's sheet sentences with "on this TV", task 10).
// The pane menu's words, the intervals in plain words and the named colours the remote picks a
// study's colour from are here too.
import type { ChartSyncStatus, SkippedModule } from '~/core/chartsync/contract'
import { istClock, istDate } from '~/core/realtime/marketHours'
import type { Catalog, DroppedReason, PaneDropped, PaneInfo } from '~/dom/bridge/protocol'
import { derivativeOf } from '~/market/instruments/derivative'
import type { TvLayout } from './layouts'

/** A page not ready in time, or one whose first load failed without a message. */
export const TIMEOUT_COPY = "The chart didn't load."
/** The OS killed the WebView's renderer. */
export const GONE_COPY = 'The chart was closed to free memory.'

export const CHART_COPY = {
  reload: 'Reload',
  settings: 'Settings',
  layout: 'Layout',
  /** The bottom row's first button (Milestone 3, ruling M3-R1): the web's watchlists. */
  watchlist: 'Watchlist',
  /** The bottom row's second (Milestone 3, task 8): the option chain of the active pane. */
  optionChain: 'Option chain',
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

/**
 * Inside a pane (task 8), in the app's own form since Milestone 3, task 8 (from the owner's TV,
 * 2026-12-02: the only hint not in it, and the only one saying "Select"). Back leaves the pane to
 * the grid, in 1 x 1 too (its one pane).
 */
export const PANE_HINT = 'OK: menu · Left/Right: scroll · Up/Down: zoom · Back: grid'

/**
 * Inside a pane: PANE_HINT, but in a full-screen pane (`full`: maximized in a grid of more than
 * one) Back leaves the pane and it stays full screen, so Back there is done, not the grid (task 9d,
 * from the owner's TV on 2026-12-02; design 5.3: Back in the grid restores a maximized pane).
 */
export function paneHint(o: { full: boolean }): string {
  return o.full ? 'OK: menu · Left/Right: scroll · Up/Down: zoom · Back: done' : PANE_HINT
}

/**
 * The hint line in the grid for the focused pane's place (task 9a, design 5.0: the hint is true):
 * Down reaches the bottom row from the bottom row of panes only, where it lands on Watchlist, the
 * row's first button (Milestone 3, task 8, from task 5's review: it said "chart tools"), and Up
 * the top bar from the top row only; otherwise they move to the pane below or above. A full-screen
 * pane (`full`, alone on screen, so in the top and bottom rows) names Back too, the way back to the
 * other panes (task 9d, from the owner's TV: its hint did not say how they come back).
 */
export function gridHint(row: { top: boolean; bottom: boolean; full?: boolean }): string {
  if (!row.top && !row.bottom) return 'OK: open chart · Up/Down: move'
  return [
    'OK: open chart',
    row.bottom ? 'Down: watchlist and tools' : 'Down: move',
    row.top ? 'Up: top bar' : 'Up: move',
    ...(row.full === true ? ['Back: all panes'] : []),
  ].join(' · ')
}

/**
 * The chart's hint line (ruling M2-R16 item 2): what the keys do where the focus is, in words.
 * The grid's, the pane's and the tools' are the owner's (ruling M2-R17); the top bar's is ruling
 * M2-R18's. Each is true for where the focus is (task 9a): the grid's for a pane in a single row
 * (gridHint for the others), the loading cover's, the pane notice's Reload, the line under the top
 * bar's Sync now, a page that cannot be shown (Reload, and the top bar over it), and inside the
 * pane menu (each panel and each kind of setting). Milestone 3, task 5: Left and Right move along
 * the bottom row, so its hints say so; the top bar's Layout and Settings open something, so theirs
 * says "OK: open" (design 5.3), where its value buttons say "OK: change".
 */
/**
 * The top bar's hint (ruling M2-R18; Layout and Settings say "OK: open") with where Down goes: the
 * chart's active pane, or while the line under the top bar shows a button, that button (0.1.1, from
 * the review: the notice's Reload or Sync now), which Down from the top bar reaches first.
 */
export function topBarHint(open: boolean, down: 'noticeReload' | 'syncNow' | null = null): string {
  const to = down === 'noticeReload' ? 'reload' : down === 'syncNow' ? 'sync now' : 'chart'
  return `OK: ${open ? 'open' : 'change'} · Left/Right: move · Down: ${to}`
}

export const HINT_COPY = {
  /**
   * Back from a screen over the chart, until a place of the chart reports the focus: the line names
   * no place (task 9b, from the owner's TV: it named one with no view focused).
   */
  none: '',
  grid: gridHint({ top: true, bottom: true }),
  pane: PANE_HINT,
  toolbar: 'OK: apply · Left/Right: move · Up: back to the chart',
  topBar: topBarHint(false),
  /** The top bar's Layout and Settings: a menu and a screen. */
  topBarOpen: topBarHint(true),
  cover: 'The chart is loading · Up: top bar',
  reload: 'OK: reload · Up: top bar · Down: chart',
  syncNow: 'OK: sync now · Up: top bar · Down: chart',
  failed: 'OK: reload · Up: top bar',
  topBarFailed: 'OK: open · Left/Right: move · Down: reload',
  menu: 'OK: pick · Back: close',
  submenu: 'OK: pick · Back: go back',
  /** A number or a choice with nothing changed yet: OK does nothing there (task 10, C3). */
  stepper: 'Left/Right: change · Back: go back',
  /**
   * ...and once something on the panel changed, OK applies it, and Back lets it go: each hint on
   * the panel says so from then on (final review, finding 1).
   */
  stepperApply: 'Left/Right: change · OK: apply · Back: cancel changes',
  toggle: 'OK: switch · Back: go back',
  toggleChanged: 'OK: switch · Back: cancel changes',
  colour: 'OK: pick a colour · Back: go back',
  colourChanged: 'OK: pick a colour · Back: cancel changes',
  apply: 'OK: apply · Back: go back',
  applyChanged: 'OK: apply · Back: cancel changes',
  back: 'OK: go back',
  backChanged: 'OK: cancel changes',
  /** A setting its study turns off while another one has some value (task 9b). */
  inactive: 'Off with these settings · Back: go back',
  inactiveChanged: 'Off with these settings · Back: cancel changes',
  /**
   * Add indicator's Type to find field, with studies found under it (task 11b, M2-R23). Its box
   * takes the focus and nothing types until OK opens the TV keyboard (task 11c), so the hint says
   * OK types (task 6b); on the keyboard OK types too.
   */
  find: 'OK: type · Down: results',
  /** ...with nothing typed: the groups are under it. */
  findGroups: 'OK: type · Down: groups',
  /** ...and with words that find nothing: Down goes nowhere. */
  findEmpty: 'OK: type · Back: go back',
  /**
   * ...while the TV keyboard is up: Down moves among its keys, and Back hides it, then goes back
   * (final review (g)). It names both of Back's steps, so it is true after Back too: the owner's TV
   * tells the app nothing when its keyboard goes, and this hint stays until the next D-pad key or
   * OK reaches the app (task 9a fix round 1; design 5.0 item 2).
   */
  findTyping: 'Back: hide the keyboard then go back',
} as const

/** The top bar's buttons (ruling M2-R18): what each is, until the chart says what it shows. */
export const TOP_COPY = {
  symbol: 'Symbol',
  interval: 'Interval',
  chartType: 'Chart type',
  indicators: 'Indicators',
} as const

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The longest symbol the top bar shows whole; a longer one ends in an ellipsis at this length. */
export const SYMBOL_CHARS = 16

/** A symbol as the top bar shows it: whole, or cut to SYMBOL_CHARS with an ellipsis. */
export function shortSymbol(symbol: string): string {
  return symbol.length <= SYMBOL_CHARS ? symbol : `${symbol.slice(0, SYMBOL_CHARS - 1)}…`
}

/**
 * A symbol as the top bar and the pane menu show it (task 9b, from task 9a's review): an option is
 * its underlying, strike and side, then its expiry (`NIFTY 26000 CE 2 Dec`); a future its
 * underlying, FUT and expiry (`NIFTY FUT 29 Dec`). Task 10 (C2): the expiry is compact, with the
 * year only when it is not within the next twelve months (`NIFTY 26000 CE 2 Dec 2027`), so two
 * contracts never look the same. What a trader needs comes first, so it is never the part cut off.
 * Any other symbol is shown as shortSymbol shows it. The parse is `derivativeOf` (Milestone 3,
 * task 3b), which the watchlist and the option chain share.
 */
export function symbolLabel(symbol: string, now: number = Date.now()): string {
  const d = derivativeOf(symbol, now)
  return d === null ? shortSymbol(symbol) : `${d.underlying} ${d.contract}`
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
  /** Add indicator's field (task 11b, ruling M2-R23): typed with the TV keyboard. */
  find: 'Type to find',
} as const

/** Words in Add indicator's field that name no study (task 11b). */
export const findNone = (words: string) => `No indicators match ${words}`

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

/** The symbol search's words (task 9b; TV design 5.3). Typed only (ruling M2-R21). */
export const SEARCH_COPY = {
  field: 'Symbol',
  retry: 'Retry',
  empty: (query: string) => `No symbols match ${query}`,
  /** A search that failed with no sentence of the server's. */
  failed: 'The search did not work. Try again.',
  /** Over the shown web watchlist's rows, with nothing typed (Milestone 3, task 5). */
  fromWatchlist: (name: string) => `From your watchlist: ${name}`,
} as const

/**
 * The symbol search's hint line, true for where the focus is (ruling M2-R16 item 2). The field at
 * rest (its first focus, and after Back hid the keyboard) names OK, the key that raises the TV
 * keyboard, as the framed fields do (task 9b, from task 9a's review).
 */
export const SEARCH_HINT = {
  /** The field with nothing found below it: Down goes nowhere (task 10, C11). */
  field: 'OK: type · Back: return to chart',
  fieldResults: 'OK: type · Down: results',
  /** The field with nothing typed, over the shown watchlist's rows (Milestone 3, task 5). */
  fieldWatchlist: 'OK: type · Down: your watchlist',
  /**
   * The TV keyboard up over the field: Down moves among its keys, Done searches, and Back hides it,
   * then returns to the chart (task 9a, as the underlying picker's field says). Both of Back's steps,
   * so it is true after Back too, until the next D-pad key or OK (task 9a fix round 1).
   */
  fieldTyping: 'Done: search · Back: hide the keyboard then return to chart',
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

/**
 * The chart tools under the chart (ruling M2-R17): plain words, and the grid lines as they are.
 * Grid lines says no state while nothing says it (null: no TV choice, and the page not ready yet),
 * so it never names one the panes do not show (0.1.1, from the owner's TV).
 */
export const TOOL_COPY = {
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  reset: 'Reset view',
  gridLines: (on: boolean | null) =>
    on === null ? 'Grid lines' : `Grid lines: ${on ? 'On' : 'Off'}`,
} as const

/**
 * The bottom row's hint on a button that opens a screen (Milestone 3, task 5; ruling M3-R1): the
 * Watchlist and the Option chain at its left. The tools beside them say `HINT_COPY.toolbar`.
 */
export const TOOL_HINT = {
  open: 'OK: open · Left/Right: move · Up: back to the chart',
} as const

/**
 * The bottom row's hint (Milestone 3, task 8, from task 5's review): what OK does on the button
 * (`open` a screen, or apply a tool), and Left/Right only while another button in the row can take
 * the focus (`others`): while the chart loads the tools are dimmed and passed by.
 */
export function toolHint(o: { open: boolean; others: boolean }): string {
  return [
    o.open ? 'OK: open' : 'OK: apply',
    ...(o.others ? ['Left/Right: move'] : []),
    'Up: back to the chart',
  ].join(' · ')
}

/** The Layout menu's names (owner, 2026-11-30). */
export const LAYOUT_COPY: Readonly<Record<TvLayout, string>> = {
  web: 'Web layout',
  '1x1': '1 x 1',
  '2h': '2 side by side',
  '2v': '2 stacked',
  '1+2': '1 + 2',
  '2x2': '2 x 2',
}

/** '28 Nov at 4:42 pm', in IST. */
export function fetchedWhen(ms: number): string {
  const [, m, d] = istDate(ms).split('-')
  const { hh, mm } = istClock(ms)
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? '?'} at ${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`
}

/**
 * What chart sync's status says in words, as Settings' Chart setup row says it (task 10): the
 * phone's sentences with "TV" for "phone", and "Select Sync now" where the phone says "Reopen the
 * chart". Null where chart sync is off (an older server, no provider). The panes the TV leaves out
 * are said once, in Settings' "Left out on this TV".
 */
export function statusLine(status: ChartSyncStatus | null): string | null {
  return syncLine(status)
}

/** A study the TV left out, by the page's reason (the phone's sheet, "on this TV"). */
const DROPPED: Record<DroppedReason, (id: string, file: string | undefined) => string> = {
  unknown_study: (id) => `${id} (needs a newer app)`,
  module_failed: (id) => `${id} (the indicator could not be loaded)`,
  module_not_loaded: (id, file) =>
    file
      ? `${id} (comes from your indicator ${file}, which this TV does not run)`
      : `${id} (comes from your own indicator, which this TV does not run)`,
  custom_js_off: (id) => `${id} (not supported on this TV yet)`,
  not_allowed: (id) => `${id} (uses something this TV does not allow)`,
  settings_mismatch: (id) => `${id} (its settings do not match this TV's version)`,
  script_newer: (id) => `${id} (needs a newer app)`,
  script_error: (id) => `${id} (could not be compiled)`,
}

/** A study whose file the server (or the TV) did not deliver: that reason first. */
const SKIPPED: Record<Exclude<SkippedModule['reason'], 'other'>, (id: string) => string> = {
  contains_credential: (id) =>
    `${id} (holds one of your saved keys or tokens, so OpenAlgo did not send it)`,
  too_large: (id) => `${id} (too large to send to devices)`,
  too_many: (id) => `${id} (more indicators than OpenAlgo sends to devices)`,
  outside_folder: (id) => `${id} (not in OpenAlgo's indicator folder)`,
  not_verified: (id) => `${id} (did not arrive intact; it is fetched again next time)`,
}

/**
 * A study the TV left out, as Settings lists it (task 10): the phone's sheet sentence with "on
 * this TV". `skipped` is the module its file named, when the server or the TV did not deliver it.
 */
export function droppedLine(d: PaneDropped & { skipped?: SkippedModule }): string {
  const skip = d.skipped
  return skip !== undefined && skip.reason !== 'other'
    ? SKIPPED[skip.reason](d.id)
    : DROPPED[d.reason](d.id, d.file)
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

/** The statuses where Sync now can bring the web's setup, or look for it again. */
const SYNC_NOW_KINDS: readonly ChartSyncStatus['kind'][] = ['synced', 'changed', 'empty', 'waiting']

/**
 * Whether the pane menu and Settings offer Sync now (task 10 fix round 1, finding 2): where chart
 * sync can bring the web's setup, or look for it again (nothing saved there yet, OpenAlgo not
 * reached). Never where it has nothing to bring: chart sync off (an older server), a device
 * without Charts, or an app too old for the web's setup, as the sync line offers none there.
 */
export function syncNowOffered(status: ChartSyncStatus | null): boolean {
  return status !== null && SYNC_NOW_KINDS.includes(status.kind)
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

/**
 * A pane as the pane menu's title names it: `NIFTY · 5m · Candles` (the chart type by the
 * catalog's name; an option or a future as symbolLabel says it, task 10, C2).
 */
export function paneLine(pane: PaneInfo, catalog: Catalog | null): string {
  const type = catalog?.chartTypes.find((t) => t.id === pane.chartType)?.name ?? pane.chartType
  const symbol = pane.symbol === '' ? '' : symbolLabel(pane.symbol)
  return [symbol, pane.interval, type].filter((part) => part !== '').join(' · ')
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
