// The bar countdown outside the session (task 11a): the page switches the web's countdown off while
// a pane's market is closed, and a snapshot the TV keeps gets the web's countdown back. The grid
// page's own tests (grid.test.ts) run it over real panes and sessions.
import type { Chart } from 'openalgo-charts'
import type { JSONValue } from '~/dom/bridge/protocol'
import { createCountdowns, keepCountdowns } from './countdown'

/** A chart's axis chrome, as far as the countdown goes. */
function fakeChart(on: boolean) {
  const sets: Array<{ barCountdown?: boolean }> = []
  let barCountdown = on
  const chart = {
    axisChromeOptions: () => ({ barCountdown }),
    setAxisChromeOptions: (o: { barCountdown?: boolean }) => {
      sets.push(o)
      if (o.barCountdown !== undefined) barCountdown = o.barCountdown
    },
  }
  return { chart: chart as unknown as Chart, sets, on: () => barCountdown }
}

test("a closed market switches the web's countdown off once; the session puts it back once", () => {
  const c = createCountdowns()
  const web = fakeChart(true)
  c.follow(web.chart, false)
  c.follow(web.chart, false)
  expect([web.on(), c.hidden(web.chart)]).toEqual([false, true])
  c.follow(web.chart, true)
  c.follow(web.chart, true)
  expect([web.on(), c.hidden(web.chart)]).toEqual([true, false])
  expect(web.sets).toEqual([{ barCountdown: false }, { barCountdown: true }])
})

test('a countdown the web left off is never touched, open or closed', () => {
  const c = createCountdowns()
  const plain = fakeChart(false)
  c.follow(plain.chart, false)
  c.follow(plain.chart, true)
  expect([plain.on(), c.hidden(plain.chart), plain.sets]).toEqual([false, false, []])
})

test('a snapshot gets the countdown back on the panes the page has it off on, and nowhere else', () => {
  const ws = {
    layout: { preset: '1x2' },
    panes: [
      {
        id: 'p0',
        chart: { version: 2, axisChrome: { sessionClock: false, barCountdown: false } },
        settings: { 'axisChrome.barCountdown': false, 'canvas.grid.vertLines': false },
      },
      { id: 'p1', chart: { version: 2, axisChrome: { sessionClock: false, barCountdown: false } } },
      { id: 'p2', chart: { version: 2 }, settings: {} },
    ],
  } as { [k: string]: JSONValue }
  keepCountdowns(ws, new Set(['p0', 'p2']))
  expect(ws.panes).toEqual([
    {
      id: 'p0',
      chart: { version: 2, axisChrome: { sessionClock: false, barCountdown: true } },
      settings: { 'axisChrome.barCountdown': true, 'canvas.grid.vertLines': false },
    },
    { id: 'p1', chart: { version: 2, axisChrome: { sessionClock: false, barCountdown: false } } },
    { id: 'p2', chart: { version: 2, axisChrome: { barCountdown: true } }, settings: {} },
  ])
  // nothing to do: a workspace with no panes, or no pane off
  const none = { huge: 'x' } as { [k: string]: JSONValue }
  keepCountdowns(none, new Set(['p0']))
  expect(none).toEqual({ huge: 'x' })
})
