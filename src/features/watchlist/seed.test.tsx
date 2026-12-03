// The watchlist's seed reads (Milestone 3, task 4, fix round 1; design 7.5's shared 5 a second):
// a held Down reads once, for the rows it rests on, and a read whose rows all went, or whose screen
// went, is dropped before it can hold up the chart's history. On a fake api, so only the seed's own
// reads are counted (the screen test counts them with the feed's polls).
import { act, render, renderHook } from '@testing-library/react-native'
import { type ReactNode, StrictMode } from 'react'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { WatchItem } from '~/core/watchlists/contract'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { SEED_NO_DATA_MS, SEED_REST_MS, useSeedMounted } from './seed'

/** One `multiquotes` call: its keys, its signal, and its reply to give. */
type Call = {
  keys: string[]
  signal: AbortSignal | undefined
  answer: () => void
  /** A reply whose results for `none` have no data: `null`, or the field left out. */
  answerWithout: (none: string[]) => void
  /** A reply with this data for every symbol. */
  answerWith: (data: Record<string, unknown>) => void
  fail: () => void
}

const row = (r: number): WatchItem[] =>
  [0, 1, 2].map((c) => ({ exchange: 'NSE', symbol: `S${String(r * 3 + c).padStart(3, '0')}` }))
/** The rows mounted from `from` to `to` (exclusive). */
const rows = (from: number, to: number): WatchItem[] =>
  Array.from({ length: to - from }, (_, i) => row(from + i)).flat()
const keysOf = (items: WatchItem[]) => items.map((i) => `${i.exchange}:${i.symbol}`)

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 12, 13) })
  keepExpectedLogs()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

/** The hook in a component, for `render` (renderHook's wrapper runs no StrictMode effects twice). */
function Probe({ items, on }: { items: WatchItem[]; on: boolean }) {
  useSeedMounted(items, on)
  return null
}

/** `strict`: under React's StrictMode, whose mount runs every cleanup and setup once more. */
async function setup(first: WatchItem[], active = true, strict = false) {
  const calls: Call[] = []
  const seeded: string[] = []
  const api = {
    call: (
      _id: string,
      body: { symbols: { exchange: string; symbol: string }[] },
      _schema: unknown,
      o?: { signal?: AbortSignal },
    ) =>
      new Promise((resolve, reject) => {
        const symbols = body.symbols
        const data = { ltp: 100, prev_close: 99 }
        calls.push({
          keys: symbols.map((s) => `${s.exchange}:${s.symbol}`),
          signal: o?.signal,
          answer: () => resolve(symbols.map((s) => ({ ...s, data }))),
          answerWithout: (none) =>
            resolve(
              symbols.map((s, i) =>
                !none.includes(`${s.exchange}:${s.symbol}`)
                  ? { ...s, data }
                  : i % 2 === 0
                    ? { ...s, data: null }
                    : { ...s },
              ),
            ),
          answerWith: (d) => resolve(symbols.map((s) => ({ ...s, data: d }))),
          fail: () => reject(new Error('down')),
        })
        o?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }),
  }
  // what the tick store holds: a seed's quote, until `evict` lets it go (a tile gone 60 s)
  const held = new Set<string>()
  /** Each seed's patch, by key: the last one. */
  const patches = new Map<string, unknown>()
  const store = {
    seed: (key: string, patch: unknown) => {
      seeded.push(key)
      held.add(key)
      patches.set(key, patch)
    },
    get: (key: string) => (held.has(key) ? {} : undefined),
  }
  const evict = (keys: string[]) => {
    for (const k of keys) held.delete(k)
  }
  const services = { api, store } as unknown as Services
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ServicesProvider value={services}>{children}</ServicesProvider>
  )
  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms)
    })
  if (strict) {
    const tree = (items: WatchItem[], on: boolean) => (
      <StrictMode>
        <ServicesProvider value={services}>
          <Probe items={items} on={on} />
        </ServicesProvider>
      </StrictMode>
    )
    const r = await render(tree(first, active))
    const show = (items: WatchItem[], on = true) => r.rerender(tree(items, on))
    return { unmount: r.unmount, calls, seeded, patches, pass, show, evict }
  }
  const h = await renderHook(
    ({ items, on }: { items: WatchItem[]; on: boolean }) => useSeedMounted(items, on),
    { initialProps: { items: first, on: active }, wrapper },
  )
  const show = (items: WatchItem[], on = true) => h.rerender({ items, on })
  return { ...h, calls, seeded, patches, pass, show, evict }
}

test('the first rows read at once; moves under 200 ms apart wait for the rest and read once, for the rows the window rests on; a move after a rest reads at once', async () => {
  const s = await setup(rows(0, 4))
  expect(s.calls.map((c) => c.keys)).toEqual([keysOf(rows(0, 4))])
  s.calls[0]?.answer()
  await s.pass(1_000)
  // Down held: the window moves a row every 60 ms, from rows 1 to 5 up to rows 60 to 64
  for (let first = 1; first <= 60; first++) {
    await s.show(rows(first, first + 5))
    await s.pass(60)
  }
  // the first move after the rest read its new row at once; the rest waited
  expect(s.calls.map((c) => c.keys)).toEqual([keysOf(rows(0, 4)), keysOf(rows(4, 6))])
  await s.pass(SEED_REST_MS)
  expect(s.calls).toHaveLength(3)
  expect(s.calls[2]?.keys).toEqual(keysOf(rows(60, 65)))
  s.calls[2]?.answer()
  await s.pass(1_000)
  // one Down after the rest: its new row is read at once
  await s.show(rows(61, 66))
  expect(s.calls).toHaveLength(4)
  expect(s.calls[3]?.keys).toEqual(keysOf(row(65)))
})

test('a read none of whose rows is mounted any more is aborted, and those rows are read again when they mount again; a read still holding a mounted row is kept', async () => {
  const s = await setup(rows(0, 2))
  const first = s.calls[0] as Call
  await s.pass(1_000)
  // the window moves on by one row: the read still holds row 1, which is mounted
  await s.show(rows(1, 3))
  expect(first.signal?.aborted).toBe(false)
  await s.pass(1_000)
  const second = s.calls[1] as Call
  expect(second.keys).toEqual(keysOf(row(2)))
  // and on, past both rows of the first read and the row of the second
  await s.show(rows(3, 5))
  expect(first.signal?.aborted).toBe(true)
  expect(second.signal?.aborted).toBe(true)
  // an aborted read is no one's: nothing is seeded, nothing is logged
  await s.pass(1_000)
  expect(s.seeded).toEqual([])
  // back up: rows 0 to 2 are read again
  await s.show(rows(0, 3))
  await s.pass(1_000)
  expect(s.calls.at(-1)?.keys).toEqual(keysOf(rows(0, 3)))
})

test('leaving the front, or going, aborts every read still out and sends no more; back at the front the mounted rows read at once', async () => {
  const s = await setup(rows(0, 4))
  const first = s.calls[0] as Call
  // a move that waits for the rest, and the screen leaves the front before it
  await s.show(rows(1, 5))
  await s.show(rows(1, 5), false)
  expect(first.signal?.aborted).toBe(true)
  await s.pass(5_000)
  expect(s.calls).toHaveLength(1)
  // back at the front: everything mounted is read again, at once
  await s.show(rows(1, 5), true)
  expect(s.calls).toHaveLength(2)
  expect(s.calls[1]?.keys).toEqual(keysOf(rows(1, 5)))
  // a move that waits for the rest, and the screen goes
  await s.show(rows(2, 6))
  await s.unmount()
  expect(s.calls[1]?.signal?.aborted).toBe(true)
  await s.pass(5_000)
  expect(s.calls).toHaveLength(2)
})

test('a read that failed (not dropped) warns once and leaves its rows unseeded for their next mount', async () => {
  const warned = expectLog('warn', /\[watchlist\] could not seed quotes/)
  const s = await setup(rows(0, 1))
  s.calls[0]?.fail()
  await s.pass(1_000)
  expect(warned).toHaveLength(1)
  await s.show(rows(1, 2))
  await s.pass(1_000)
  await s.show(rows(0, 1))
  await s.pass(1_000)
  expect(s.calls.map((c) => c.keys)).toEqual([keysOf(row(0)), keysOf(row(1)), keysOf(row(0))])
})

test("the first read after the lists load goes at once: the empty window while they load is not a move (task 4's review)", async () => {
  const s = await setup([])
  await s.pass(50)
  expect(s.calls).toEqual([])
  // the lists land 50 ms after the screen opened: their first rows are read now, not 200 ms later
  await s.show(rows(0, 4))
  expect(s.calls.map((c) => c.keys)).toEqual([keysOf(rows(0, 4))])
})

test('a cleanup and a setup again on the same screen (StrictMode, or a hidden and shown Activity) read again what the cleanup aborted', async () => {
  const s = await setup(rows(0, 4), true, true)
  // the mount's first read was aborted by the cleanup that follows it
  expect(s.calls[0]?.signal?.aborted).toBe(true)
  await s.pass(SEED_REST_MS)
  const last = s.calls.at(-1) as Call
  expect(last.keys).toEqual(keysOf(rows(0, 4)))
  expect(last.signal?.aborted).toBe(false)
  last.answer()
  await s.pass(1_000)
  expect([...s.seeded].sort()).toEqual(keysOf(rows(0, 4)).sort())
  // and the aborted read, landing late, unseeds nothing: a move reads only the new row
  await s.show(rows(1, 5))
  await s.pass(1_000)
  expect(s.calls.at(-1)?.keys).toEqual(keysOf(row(4)))
})

// The tick store lets a key's quote go 60 s after its last tile unmounts. With the feed live and no
// tick on subscribe (18:00 IST, a quiet symbol), a row that comes back must be read again, or its
// tiles show '--' (final review, finding 1).
test('rows that come back after the store let their quotes go are read again, once; rows whose quotes it still holds are not', async () => {
  const s = await setup(rows(0, 4))
  s.calls[0]?.answer()
  await s.pass(1_000)
  // the focus goes to row 6: rows 3 to 7 mount, rows 0 to 2 go
  await s.show(rows(3, 8))
  expect(s.calls).toHaveLength(2)
  expect(s.calls[1]?.keys).toEqual(keysOf(rows(4, 8)))
  s.calls[1]?.answer()
  await s.pass(61_000)
  // the store let rows 0 to 2 go (their tiles were gone for 60 s)
  s.evict(keysOf(rows(0, 3)))
  // back to row 0: exactly one read, for the rows whose quotes went
  await s.show(rows(0, 4))
  expect(s.calls).toHaveLength(3)
  expect(s.calls[2]?.keys).toEqual(keysOf(rows(0, 3)))
  s.calls[2]?.answer()
  await s.pass(1_000)
  expect(s.seeded.filter((k) => k === 'NSE:S000')).toHaveLength(2)
  // a read still out is not sent again by a move that keeps its rows
  s.evict(keysOf(row(0)))
  await s.show(rows(3, 8))
  await s.pass(1_000)
  await s.show(rows(0, 4))
  expect(s.calls).toHaveLength(4)
  expect(s.calls[3]?.keys).toEqual(keysOf(row(0)))
  await s.show(rows(0, 5))
  await s.pass(1_000)
  expect(s.calls).toHaveLength(4)
})

// A symbol multiquotes answers with no data (its `data` null or left out) gets no quote in the store,
// so it looked unread at every move: each move of the window read it again. It is read, with no
// data, until it has been off screen as long as the store keeps a quote whose tiles went (60 s);
// then, mounted again, it is read again, in case it has data now (task 9a).
test("a symbol answered with no data is not read again at each move; off screen for the store's 60 s, it is read again when it comes back, not before", async () => {
  expect(SEED_NO_DATA_MS).toBe(60_000)
  const s = await setup(rows(0, 4))
  // S000 has data null, S001 has no data field at all
  s.calls[0]?.answerWithout(['NSE:S000', 'NSE:S001'])
  await s.pass(1_000)
  expect(s.seeded).not.toContain('NSE:S000')
  expect(s.seeded).not.toContain('NSE:S001')
  // the window moves on, the rows 0 still mounted: only the new row is read
  await s.show(rows(0, 5))
  await s.pass(1_000)
  expect(s.calls.map((c) => c.keys)).toEqual([keysOf(rows(0, 4)), keysOf(row(4))])
  s.calls[1]?.answer()
  await s.pass(1_000)
  await s.show(rows(0, 6))
  await s.pass(1_000)
  expect(s.calls.at(-1)?.keys).toEqual(keysOf(row(5)))
  s.calls.at(-1)?.answer()
  await s.pass(1_000)
  const before = s.calls.length
  // the rows 0 go for 30 s and come back: still read, with no data; nothing is sent
  await s.show(rows(1, 6))
  await s.pass(30_000)
  await s.show(rows(0, 6))
  await s.pass(1_000)
  expect(s.calls).toHaveLength(before)
  // gone again for the store's 60 s: mounted again, the two are read again, and only they
  await s.show(rows(1, 6))
  await s.pass(SEED_NO_DATA_MS)
  await s.show(rows(0, 6))
  await s.pass(1_000)
  expect(s.calls).toHaveLength(before + 1)
  expect(s.calls.at(-1)?.keys).toEqual(['NSE:S000', 'NSE:S001'])
  s.calls.at(-1)?.answer()
  await s.pass(1_000)
  expect(s.seeded).toEqual(expect.arrayContaining(['NSE:S000', 'NSE:S001']))
})

test('a symbol answered with no data is read again when the screen comes back to the front, as every mounted tile is', async () => {
  const s = await setup(rows(0, 1))
  s.calls[0]?.answerWithout(['NSE:S000'])
  await s.pass(1_000)
  await s.show(rows(0, 1), false)
  await s.show(rows(0, 1), true)
  expect(s.calls.at(-1)?.keys).toEqual(keysOf(row(0)))
  expect(s.calls).toHaveLength(2)
})

// After the close a broker may answer multiquotes with a volume or OI of 0: no answer then, as the
// polls and the depth read take it (final review (c)). The seed re-reads mounted tiles each time the
// screen comes to the front, so it must not write 0 over the day's Volume either. Closed or open is
// the result's own exchange's (task 9a).
test('closed: a seed drops a volume or OI of 0 for a symbol whose market is closed, and keeps it for one whose market is open', async () => {
  // 17:30 IST on a Tuesday: NSE closed, MCX open
  jest.setSystemTime(Date.UTC(2026, 11, 1, 12, 0))
  const items: WatchItem[] = [
    { exchange: 'NSE', symbol: 'RELIANCE' },
    { exchange: 'MCX', symbol: 'GOLDM' },
  ]
  const s = await setup(items)
  s.calls[0]?.answerWith({ ltp: 100, prev_close: 99, volume: 0, oi: 0 })
  await s.pass(1_000)
  expect(s.patches.get('NSE:RELIANCE')).toEqual({ ltp: 100, close: 99 })
  expect(s.patches.get('MCX:GOLDM')).toEqual({ ltp: 100, close: 99, volume: 0, oi: 0 })
})

test('in session a seed keeps a volume of 0 (a symbol not traded yet today)', async () => {
  // 10:42 IST: NSE open
  const s = await setup([{ exchange: 'NSE', symbol: 'RELIANCE' }])
  s.calls[0]?.answerWith({ ltp: 100, prev_close: 99, volume: 0 })
  await s.pass(1_000)
  expect(s.patches.get('NSE:RELIANCE')).toEqual({ ltp: 100, close: 99, volume: 0 })
})
