// How the grid page builds its openalgo-charts grid (TV design 6.1, 6.3): every pane through the
// one shared cache, the widget's own controls off (the TV's menus are native and the remote is the
// only input), nothing saved, the session calendar and the app's palette. The loading options are
// the web terminal's (terminal.ts:8055-8064 at 8ea3b6256), as the phone's, with the two device
// differences: a lower bar ceiling for a TV that holds up to four charts, and native's history
// timeout.
import type { DataFeed, DataLoadingOptions } from 'openalgo-charts'
import type { ChartGridOptions } from 'openalgo-charts/widget'
import type { GridInit } from '~/dom/bridge/protocol'
import { type SessionCalendars, sessionCalendarOf } from './calendars'
import { pickInterval, widgetIntervals } from './intervals'
import { chartTheme } from './theme'

/**
 * The bars each pane keeps (TV design 6.3): the terminal keeps 100,000 and the phone 20,000; each
 * of the TV's panes keeps 10,000. A pane's first load reaches no further (paneFeeds.ts), and the
 * shared cache holds four panes' worth (feeds.ts).
 */
export const PANE_MAX_BARS = 10_000

export const LOADING: Readonly<DataLoadingOptions> = Object.freeze({
  // OpenAlgo web's re-backfill (terminal.ts:8055-8064): a tail request 30 s after the last refresh
  // settled, one 2.5 s after each bar closes (again twice, 5 s apart, while history lags), and one
  // at once when the stream skips a bucket, each asking from 5 bars before the tail. History is
  // the only source of the forming bar's volume on a depth-only stream. liveCandles.ts pushes
  // the stream's bars in and adds the web's other repairs: the socket open again, shown again.
  pollIntervalMs: 30_000,
  refreshOnBarClose: true,
  refreshOnGap: true,
  refreshWindowBars: 5,
  pageSize: 500,
  maxEmptyPages: 4,
  maxBars: PANE_MAX_BARS,
  // Native's history timeout (design 7.5). The library's own default is 15 s.
  timeoutMs: 30_000,
})

export type GridOptions = ChartGridOptions & { sessionCalendar: SessionCalendars }

/**
 * The grid's options for `init`. `symbol`, `exchange` and `interval` are the fallback desk's (one
 * pane on `init.fallback` at the server's default interval), which the page leaves out when it
 * applies a web workspace. `feed` gives each pane its own feed by pane id.
 */
export function gridOptions(
  init: GridInit,
  o: { scheme: 'dark' | 'light'; feed: (chart: { id: string }) => DataFeed },
): GridOptions {
  const intervals = widgetIntervals(init.intervals)
  return {
    symbol: init.fallback.symbol,
    exchange: init.fallback.exchange,
    intervals,
    interval: pickInterval(intervals, null),
    feed: o.feed,
    loading: LOADING,
    lookbackBars: 500,
    drawingScope: 'instrument',
    // The grid's own chrome: no bar over or under the charts, never one chart at a time for width.
    toolbar: false,
    bottombar: false,
    compactWidth: 0,
    // Each chart: the status line alone. No top bar, rail, indicator button, panels, full screen,
    // drawing toolbar or event details, no typing; desktop chrome in every cell.
    mobile: 'never',
    topbar: false,
    rail: false,
    indicators: false,
    panels: false,
    statusline: true,
    fullscreen: false,
    drawingToolbar: false,
    eventDetails: false,
    typingNavigation: false,
    shortcutsEditor: false,
    locale: 'en-IN',
    sessionShading: true,
    sessionCalendar: sessionCalendarOf(init.calendars),
    theme: chartTheme(o.scheme),
    // The TV's grid lines (task 8): every chart is made with them, so none paints the web's first.
    // Without a choice a chart is made with the library's (on); the page puts the web's on each
    // pane a layout makes before any frame paints it (grid.ts, 0.1.1).
    ...(typeof init.gridLines === 'boolean'
      ? { grid: { vertLines: init.gridLines, horzLines: init.gridLines } }
      : {}),
  }
}
