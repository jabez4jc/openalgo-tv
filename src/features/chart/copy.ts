// The chart screen's words (TV design 5.3). The sync line's sentences are the phone's
// (features/chart/hooks/useChartSetupNote.ts SETUP_COPY), with "phone" changed to "TV".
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
  changed: 'Chart setup changed on OpenAlgo web. Open the app again to see it.',
  noScope:
    'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
  updateApp: 'Update the app to use your chart setup from OpenAlgo web',
} as const

/** Inside a pane (task 8): the plan's words. */
export const PANE_HINT =
  'Left and Right scroll, Up and Down zoom, Select for the menu, Back to leave'

/**
 * The chart's hint line (ruling M2-R16 item 2): what the keys do where the focus is, in words.
 * The grid's, the pane's and the tools' are the owner's (ruling M2-R17).
 */
export const HINT_COPY = {
  grid: 'OK: open chart · Down: chart tools · Up: top bar',
  pane: PANE_HINT,
  toolbar: 'OK: apply · Up: back to the chart',
  topBar: 'OK: open · Left/Right: move · Down: chart',
  menu: 'OK: pick · Back: close',
  failed: 'OK: reload',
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

/** What the top bar says of chart sync: null where it is off (an older server, no provider). */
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
