// The top bar's symbol (task 9b, carried from task 9a's review, design 5.0): an option or a future
// says its underlying first, then its strike and CE or PE (or FUT), then its expiry, so what a
// trader needs is never the part cut off, and two contracts never look the same. Task 10 (C2): the
// expiry is compact, "2 Dec", with the year only when it is not within the next twelve months. Any
// other symbol is shown whole up to 16 characters. And the words Settings says of chart sync (task
// 10): the phone's sentences, with "phone" changed to "TV".
import type { ChartSyncStatus } from '~/core/chartsync/contract'
import { type as textSize } from '~/ui/tokens'
import { CONTENT } from '~/ui/tv/box'
import { textWidthAtMost } from '../../../test/helpers/textWidth'
import {
  droppedLine,
  gridHint,
  HINT_COPY,
  PANE_HINT,
  paneHint,
  SYMBOL_CHARS,
  statusLine,
  symbolLabel,
  syncNowOffered,
  TOOL_HINT,
  toolHint,
} from './copy'

/** Tuesday 1 December 2026, 09:30 IST. */
const NOW = Date.UTC(2026, 11, 1, 4, 0)

test.each([
  ['NIFTY02DEC2626000CE', 'NIFTY 26000 CE 2 Dec'],
  ['NIFTY02DEC2626000PE', 'NIFTY 26000 PE 2 Dec'],
  ['BANKNIFTY30DEC2656000CE', 'BANKNIFTY 56000 CE 30 Dec'],
  ['NIFTY29DEC26FUT', 'NIFTY FUT 29 Dec'],
  ['BANKNIFTY29DEC26FUT', 'BANKNIFTY FUT 29 Dec'],
  ['CRUDEOIL18DEC26FUT', 'CRUDEOIL FUT 18 Dec'],
  ['CRUDEOIL17DEC265200CE', 'CRUDEOIL 5200 CE 17 Dec'],
  // next year, within twelve months: no year
  ['NIFTY26JAN27FUT', 'NIFTY FUT 26 Jan'],
  ['NIFTY30NOV2726000CE', 'NIFTY 26000 CE 30 Nov'],
  // twelve months or more away, or past: the year too
  ['NIFTY01DEC2726000CE', 'NIFTY 26000 CE 1 Dec 2027'],
  ['NIFTY29DEC27FUT', 'NIFTY FUT 29 Dec 2027'],
  ['NIFTY24NOV2626000CE', 'NIFTY 26000 CE 24 Nov 2026'],
  // today's expiry is this year's
  ['NIFTY01DEC2626000CE', 'NIFTY 26000 CE 1 Dec'],
  // an underlying that ends in digits, and a strike with a fraction
  ['NIFTYNXT5029DEC26FUT', 'NIFTYNXT50 FUT 29 Dec'],
  ['USDINR29DEC2683.25CE', 'USDINR 83.25 CE 29 Dec'],
  // not a derivative: as it is, or cut at 16 characters
  ['RELIANCE', 'RELIANCE'],
  ['NIFTY', 'NIFTY'],
  ['M&M', 'M&M'],
  ['AVERYLONGCOMPANYNAME', 'AVERYLONGCOMPAN…'],
  // a day that is no date is not an expiry: the symbol as it is
  ['NIFTY45DEC26FUT', 'NIFTY45DEC26FUT'],
])('%s shows as %s', (symbol, label) => {
  expect(symbolLabel(symbol, NOW)).toBe(label)
})

test('two different derivatives never look the same: another expiry, year, strike or side is another label', () => {
  const contracts = [
    'NIFTY02DEC2626000CE',
    'NIFTY09DEC2626000CE',
    'NIFTY02DEC2626000PE',
    'NIFTY02DEC2626050CE',
    'NIFTY02DEC2726000CE',
    'NIFTY02DEC2826000CE',
    'NIFTY01DEC2626000CE',
    'NIFTY01DEC2726000CE',
    'NIFTY30NOV2626000CE',
    'NIFTY30NOV2726000CE',
    'NIFTY29DEC26FUT',
    'NIFTY29DEC27FUT',
  ]
  expect(new Set(contracts.map((c) => symbolLabel(c, NOW))).size).toBe(contracts.length)
})

test('a plain symbol over the limit still ends in an ellipsis at the limit', () => {
  expect(symbolLabel('ABCDEFGHIJKLMNOPQRST', NOW)).toHaveLength(SYMBOL_CHARS)
})

test("each status in words, as the phone says it with 'TV' for 'phone'; none when chart sync is off", () => {
  const cases: Array<[ChartSyncStatus | null, string | null]> = [
    [null, null],
    [{ kind: 'off' }, null],
    [{ kind: 'synced', asOf: null }, 'Chart setup comes from OpenAlgo web'],
    [
      { kind: 'synced', asOf: Date.UTC(2026, 10, 28, 11, 12) },
      'Chart setup comes from OpenAlgo web, as fetched on 28 Nov at 4:42 pm',
    ],
    [
      { kind: 'waiting', failed: true },
      'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
    ],
    [{ kind: 'empty' }, 'Open the chart on OpenAlgo web once to bring its setup here'],
    [{ kind: 'changed' }, 'Chart setup changed on OpenAlgo web. Select Sync now to see it.'],
    [
      { kind: 'no_scope', message: null },
      'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
    ],
    [{ kind: 'no_scope', message: "The server's own words." }, "The server's own words."],
    [{ kind: 'update_app' }, 'Update the app to use your chart setup from OpenAlgo web'],
  ]
  for (const [status, line] of cases) expect([status, statusLine(status)]).toEqual([status, line])
})

test('Sync now is offered only where chart sync can bring the web setup, or look for it again (task 10 fix round 1, finding 2)', () => {
  const cases: Array<[ChartSyncStatus | null, boolean]> = [
    [null, false],
    // an older server with no chart sync: nothing to sync from
    [{ kind: 'off' }, false],
    // a device without Charts, and an app too old for the web's setup: only the trader can help
    [{ kind: 'no_scope', message: null }, false],
    [{ kind: 'update_app' }, false],
    [{ kind: 'synced', asOf: null }, true],
    [{ kind: 'synced', asOf: Date.UTC(2026, 10, 28, 11, 12) }, true],
    [{ kind: 'changed' }, true],
    // nothing saved on the web yet, or OpenAlgo not reached: Sync now looks again
    [{ kind: 'empty' }, true],
    [{ kind: 'waiting', failed: true }, true],
    [{ kind: 'waiting', failed: false }, true],
  ]
  for (const [status, offered] of cases) {
    expect([status, syncNowOffered(status)]).toEqual([status, offered])
  }
})

test("a study the TV left out, as the phone's sheet says it, with 'on this TV' for 'on this phone'", () => {
  const pane = 'p0'
  expect(droppedLine({ id: 'rsi_div', reason: 'script_error', pane })).toBe(
    'rsi_div (could not be compiled)',
  )
  expect(droppedLine({ id: 'x', reason: 'unknown_study', pane })).toBe('x (needs a newer app)')
  expect(droppedLine({ id: 'x', reason: 'module_failed', pane })).toBe(
    'x (the indicator could not be loaded)',
  )
  expect(droppedLine({ id: 'x', reason: 'module_not_loaded', pane, file: 'vwap.js' })).toBe(
    'x (comes from your indicator vwap.js, which this TV does not run)',
  )
  expect(droppedLine({ id: 'x', reason: 'module_not_loaded', pane })).toBe(
    'x (comes from your own indicator, which this TV does not run)',
  )
  expect(droppedLine({ id: 'x', reason: 'custom_js_off', pane })).toBe(
    'x (not supported on this TV yet)',
  )
  expect(droppedLine({ id: 'x', reason: 'not_allowed', pane })).toBe(
    'x (uses something this TV does not allow)',
  )
  expect(droppedLine({ id: 'x', reason: 'settings_mismatch', pane })).toBe(
    "x (its settings do not match this TV's version)",
  )
  expect(droppedLine({ id: 'x', reason: 'script_newer', pane })).toBe('x (needs a newer app)')
  // the module the server or the TV did not deliver: that reason first
  expect(
    droppedLine({
      id: 'x',
      reason: 'module_not_loaded',
      pane,
      file: 'oi.js',
      skipped: { file: 'oi.js', reason: 'contains_credential', credential: 'api_key' },
    }),
  ).toBe('x (holds one of your saved keys or tokens, so OpenAlgo did not send it)')
  expect(
    droppedLine({
      id: 'x',
      reason: 'module_not_loaded',
      pane,
      skipped: { file: 'a.js', reason: 'not_verified' },
    }),
  ).toBe('x (did not arrive intact; it is fetched again next time)')
  expect(
    droppedLine({
      id: 'x',
      reason: 'custom_js_off',
      pane,
      skipped: { file: 'a', reason: 'other' },
    }),
  ).toBe('x (not supported on this TV yet)')
})

test("the bottom row's hint offers Left/Right only when another button in the row can take the focus (from task 5's review)", () => {
  // one button that opens a screen, alone in the row (the tools dimmed while the chart loads)
  expect(toolHint({ open: true, others: false })).toBe('OK: open · Up: back to the chart')
  // two of them (Watchlist and Option chain), or the tools beside them
  expect(toolHint({ open: true, others: true })).toBe(TOOL_HINT.open)
  expect(TOOL_HINT.open).toBe('OK: open · Left/Right: move · Up: back to the chart')
  expect(toolHint({ open: false, others: true })).toBe(HINT_COPY.toolbar)
  expect(toolHint({ open: false, others: false })).toBe('OK: apply · Up: back to the chart')
})

test("the grid's hint names what Down reaches from a bottom-row pane: the row, Watchlist first; and the pane's hint is in the app's own form", () => {
  expect(gridHint({ top: true, bottom: true })).toBe(
    'OK: open chart · Down: watchlist and tools · Up: top bar',
  )
  expect(gridHint({ top: false, bottom: true })).toBe(
    'OK: open chart · Down: watchlist and tools · Up: move',
  )
  expect(gridHint({ top: true, bottom: false })).toBe('OK: open chart · Down: move · Up: top bar')
  expect(gridHint({ top: false, bottom: false })).toBe('OK: open chart · Up/Down: move')
  expect(PANE_HINT).toBe('OK: menu · Left/Right: scroll · Up/Down: zoom · Back: grid')
  // every hint of the chart is words in the 'OK: ... · ...' form: none says Select
  for (const words of [PANE_HINT, ...Object.values(HINT_COPY), ...Object.values(TOOL_HINT)]) {
    expect(words).not.toMatch(/Select/)
  }
})

test("a full-screen pane's hints say what Back does there: done inside it (the pane stays full screen), all panes in the grid; every other place keeps its words (task 9d, from the owner's TV)", () => {
  // inside the full-screen pane Back leaves chart mode, and the pane stays full screen
  expect(paneHint({ full: true })).toBe(
    'OK: menu · Left/Right: scroll · Up/Down: zoom · Back: done',
  )
  // the full-screen pane in the grid: Back brings the other panes back (design 5.3)
  expect(gridHint({ top: true, bottom: true, full: true })).toBe(
    'OK: open chart · Down: watchlist and tools · Up: top bar · Back: all panes',
  )
  // not full screen: the owner's words (ruling M2-R17), unchanged
  expect(paneHint({ full: false })).toBe(PANE_HINT)
  expect(PANE_HINT).toBe('OK: menu · Left/Right: scroll · Up/Down: zoom · Back: grid')
  expect(gridHint({ top: true, bottom: true, full: false })).toBe(HINT_COPY.grid)
  expect(gridHint({ top: false, bottom: true, full: false })).toBe(
    'OK: open chart · Down: watchlist and tools · Up: move',
  )
  // each fits the hint line, one line on the 864 dp content box at its caption size
  for (const words of [
    paneHint({ full: true }),
    gridHint({ top: true, bottom: true, full: true }),
  ]) {
    expect(words).not.toMatch(/Select/)
    expect(textWidthAtMost(words, textSize.caption)).toBeLessThanOrEqual(CONTENT.width)
  }
})
