// The chart page's parts that OpenAlgo TV shares with openalgo-mobile (the phone's chart.test.ts:
// its registries and tiers, intervals, theme, feeds and calendars sections). The "dom" project runs
// this in jsdom, built for web; the grid page itself is grid.test.ts.
import {
  BarCache,
  darkTheme,
  indicatorDefaults,
  lightTheme,
  OpenAlgoDataFeed,
  registeredChartTypes,
  registeredIndicators,
  registeredSeriesTransforms,
} from 'openalgo-charts'
import {
  type CalendarSpecJson,
  type DomReply,
  type DomToNative,
  type JSONValue,
  NATIVE_KEY,
} from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { tokens } from '~/ui/tokens'
import { sessionCalendarOf } from './calendars'
import { createChartFeeds } from './feeds'
import { ensureInterval, pickInterval, widgetIntervals } from './intervals'
import './tiers'
import { chartTheme } from './theme'

const NSE: CalendarSpecJson = {
  timezone: 'Asia/Kolkata',
  sessions: ['0915-1530:23456'],
  exceptions: {},
  preMarketMinutes: 15,
}
// As T9's calendarSpec writes them: round the clock in UTC, no day mask, no pre-open.
const CRYPTO: CalendarSpecJson = { timezone: 'UTC', sessions: ['0000-0000'], exceptions: {} }

const utc = (iso: string) => Date.parse(iso) / 1000
/** Friday 27 November 2026, 10:30 IST. */
const FRIDAY_1030 = utc('2026-11-27T05:00:00Z')

const ACCEPTED: DomReply = { status: 202, body: null }
const ok = (data: JSONValue): DomReply => ({ status: 200, body: { status: 'success', data } })

describe('registries and tiers', () => {
  // 2.7.4 added pivot-points (113 from 112), which 2.7.5 keeps.
  test('all 113 built-in indicators register, each with defaults', () => {
    const all = registeredIndicators()
    expect(all).toHaveLength(113)
    expect(new Set(all.map((d) => d.id)).size).toBe(113)
    expect(all.map((d) => d.id)).toContain('pivot-points')
    for (const defaults of all.map(indicatorDefaults)) expect(defaults).toEqual(expect.any(Object))
  })

  test('every chart type and transform is offered', () => {
    expect(registeredChartTypes()).toEqual(
      expect.arrayContaining(
        'candlestick hollow-candle volume-candle bar high-low line line-markers step area hlc-area baseline column histogram point-figure kagi'.split(
          ' ',
        ),
      ),
    )
    expect(registeredSeriesTransforms()).toEqual(
      expect.arrayContaining(
        'heikin-ashi renko range-bars line-break point-figure kagi'.split(' '),
      ),
    )
  })
})

describe('intervals', () => {
  test('server codes become widget codes and M registers as a month', () => {
    // A fresh registry, so the month is not already registered by another test.
    jest.isolateModules(() => {
      const charts = require('openalgo-charts') as typeof import('openalgo-charts')
      const own = require('./intervals') as typeof import('./intervals')
      expect(charts.isKnownInterval('M')).toBe(false)
      expect(own.widgetIntervals(['1m', 'D', 'W', 'M', 'bogus'])).toEqual(['1m', 'D', 'W', 'M'])
      expect(charts.isKnownInterval('M')).toBe(true)
      expect(charts.resolveInterval('M').bucketing).toEqual({
        mode: 'calendar',
        unit: 'month',
        count: 1,
      })
    })
    expect(widgetIntervals(['5m', ' 5m', 'D', 'D'])).toEqual(['5m', 'D'])
    expect(ensureInterval('3M')).toBe(true)
    expect(ensureInterval('2Q')).toBe(true)
    for (const bad of ['', ' ', '0M', 'X', '5x', 'M3']) expect(ensureInterval(bad)).toBe(false)
  })

  test('the default interval is the saved one, else 5m, else the first minute, else D', () => {
    const codes = ['1m', '5m', '15m', '1h', 'D']
    expect(pickInterval(codes, '15m')).toBe('15m')
    expect(pickInterval(codes, '2h')).toBe('5m')
    expect(pickInterval(codes, null)).toBe('5m')
    expect(pickInterval(['30s', '3m', '1m', '1h'], null)).toBe('3m')
    // frontend intervals.ts:131: no minute interval, then whatever exists, then D.
    expect(pickInterval(['1h', 'D'], null)).toBe('1h')
    expect(pickInterval([], null)).toBe('D')
    expect(pickInterval([], '5m')).toBe('D')
  })
})

describe('theme', () => {
  test('BUY is green and SELL red in both schemes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const theme = chartTheme(scheme)
      const base = scheme === 'dark' ? darkTheme : lightTheme
      const trade = tokens.trade[scheme]
      expect(theme).toMatchObject({
        buy: '#00a63e',
        upColor: '#00a63e',
        wickUpColor: '#00a63e',
        lastPriceUp: '#00a63e',
        sell: '#e7000b',
        downColor: '#e7000b',
        wickDownColor: '#e7000b',
        lastPriceDown: '#e7000b',
        profit: trade.profit,
        loss: trade.loss,
        background: tokens[scheme].background,
        axisText: tokens[scheme].mutedForeground,
        grid: tokens[scheme].muted,
      })
      // Everything else is the library's palette for that scheme.
      expect(theme.crosshair).toBe(base.crosshair)
      expect(theme.lineColor).toBe(base.lineColor)
    }
    expect(tokens.trade.dark.buy).toBe('#00a63e')
    expect(tokens.trade.light.sell).toBe('#e7000b')
  })
})

describe('feeds', () => {
  const history = [
    { timestamp: utc('2026-11-26T03:45:00Z'), open: 1, high: 2, low: 1, close: 2, oi: 7 },
  ]

  function bridged() {
    const sent: DomToNative[] = []
    const client = createDomClient(async (m) => {
      const msg = m as DomToNative
      sent.push(msg)
      if (msg.kind !== 'request') return ACCEPTED
      return ok(msg.path === '/api/v1/history' ? history : [])
    })
    return { sent, ...createChartFeeds(client) }
  }
  const window5m = {
    interval: '5m',
    from: utc('2026-11-26T03:45:00Z'),
    to: utc('2026-11-26T10:00:00Z'),
  }

  test('history the chart asks for goes over the bridge with the placeholder key', async () => {
    const { sent, cached } = bridged()
    const bars = await cached.getBars({ symbol: 'NIFTY26DECFUT', exchange: 'NFO', ...window5m })
    // History only, as OpenAlgo web's /trading feeds its chart (terminal.ts:8004-8015): the page's
    // one socket is liveSocket.ts's, and this feed opens none.
    expect(sent.filter((m) => m.kind === 'socket')).toEqual([])
    const requests = () => sent.filter((m) => m.kind === 'request')
    expect(requests()).toEqual([
      {
        v: 1,
        kind: 'request',
        rid: expect.any(Number),
        method: 'POST',
        path: '/api/v1/history',
        body: {
          apikey: NATIVE_KEY,
          symbol: 'NIFTY26DECFUT',
          exchange: 'NFO',
          interval: '5m',
          start_date: '2026-11-26',
          end_date: '2026-11-26',
        },
      },
    ])
    // A derivative keeps its open interest; a cash instrument's placeholder column is dropped.
    expect(bars[0]?.oi).toBe(7)
    const cash = await cached.getBars({ symbol: 'INFY', exchange: 'NSE', ...window5m })
    expect(cash[0]?.oi).toBeUndefined()

    // The widget's feed is the warm-load cache over the history feed: no live bars, so the
    // controller streams nothing itself (data-controller.ts:624) and the page pushes its bars.
    expect(cached).toBeInstanceOf(BarCache)
    expect(cached.source).toBeInstanceOf(OpenAlgoDataFeed)
    expect(cached.subscribeBars).toBeUndefined()
    expect(cached.subscribeDepth).toBeUndefined()

    await cached.searchSymbols?.({ query: 'INF' })
    expect(requests().at(-1)).toMatchObject({
      kind: 'request',
      path: '/api/v1/search',
      body: { apikey: NATIVE_KEY, query: 'INF' },
    })
  })
})

// Final review, finding 3: the shared cache kept the web terminal's defaults (24 series, 250,000
// bars), far past what four panes of 10,000 bars need on a 1.8 GB TV, and a whole 1s series with
// them. It is sized to the TV: a few series past the four panes, and four panes' worth of bars; a
// series larger than that is not kept at all.
describe('the shared cache', () => {
  function bridged(rows: (symbol: string) => JSONValue[]) {
    const client = createDomClient(async (m) => {
      const msg = m as DomToNative
      if (msg.kind !== 'request') return ACCEPTED
      const symbol = String((msg.body as { symbol?: string } | null)?.symbol ?? '')
      return ok(msg.path === '/api/v1/history' ? rows(symbol) : [])
    })
    return createChartFeeds(client)
  }
  const OPEN = utc('2026-11-26T03:45:00Z')
  const row = (t: number) => ({ timestamp: t, open: 1, high: 2, low: 1, close: 2, volume: 1 })

  test('keeps 8 series at most: a ninth evicts the least used', async () => {
    const { cached } = bridged(() => [row(OPEN)])
    for (let n = 0; n < 9; n++) {
      await cached.getBars({
        symbol: `S${n}`,
        exchange: 'NSE',
        interval: '5m',
        from: OPEN,
        to: OPEN + 3_600,
      })
    }
    expect(cached.stats()).toMatchObject({ entries: 8, evictions: 1 })
  })

  test('keeps four panes of bars at most: a 1s series past 40,000 bars is not kept', async () => {
    const big = Array.from({ length: 40_001 }, (_, i) => row(OPEN + i))
    const { cached } = bridged(() => big)
    const bars = await cached.getBars({
      symbol: 'GOLD',
      exchange: 'MCX',
      interval: '1s',
      from: OPEN,
      to: OPEN + 40_001,
    })
    expect(bars.length).toBeGreaterThan(40_000)
    expect(cached.stats().entries).toBe(0)
  })
})

describe('calendars', () => {
  test('an index uses its exchange calendar', () => {
    const calendars = sessionCalendarOf({ NSE, CRYPTO })
    const nse = calendars({ symbol: 'NIFTY', exchange: 'NSE_INDEX' })
    expect(nse).not.toBeNull()
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBe(nse)
    expect(nse?.sessionFrom(FRIDAY_1030)).toEqual({
      date: '2026-11-27',
      open: utc('2026-11-27T03:45:00Z'),
      close: utc('2026-11-27T10:00:00Z'),
    })
    // NSE's 15-minute pre-open is part of its calendar.
    const before = nse?.phaseSpans?.(utc('2026-11-27T03:30:00Z'), utc('2026-11-27T03:45:00Z'))
    expect(before?.map((s) => s.phase)).toEqual(['pre'])
    // CRYPTO trades round the clock in UTC, every day.
    const crypto = calendars({ symbol: 'BTCUSD', exchange: 'CRYPTO' })
    const sunday = utc('2026-11-29T12:00:00Z')
    expect(crypto?.sessionFrom(sunday)?.open).toBeLessThanOrEqual(sunday)
    expect(calendars({ symbol: 'SPX', exchange: 'GLOBAL_INDEX' })).toBeNull()
    expect(calendars({ symbol: 'GOLD', exchange: 'MCX' })).toBeNull()
  })

  test('a replaced calendar reaches the source the widget already holds', () => {
    const calendars = sessionCalendarOf({ NSE })
    const nse = calendars({ symbol: 'INFY', exchange: 'NSE' })
    calendars.replace({ NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBe(nse)
    // Closed that Friday: the next session is Monday's.
    expect(nse?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
    // A spec the library refuses leaves that exchange without hours, not the page broken.
    calendars.replace({ NSE: { ...NSE, timezone: 'Not/AZone' }, CRYPTO })
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBeNull()
    expect(nse?.sessionFrom(FRIDAY_1030)).toBeNull()
    expect(calendars({ symbol: 'BTCUSD', exchange: 'CRYPTO' })).not.toBeNull()
  })
})
