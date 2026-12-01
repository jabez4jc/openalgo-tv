// A typed symbol search as the TV's screens run it (Milestone 3, task 8; TV design 5.3 and 5.4):
// one `search` call 400 ms after the last change of the words, the one before aborted, at most 50
// distinct rows. The symbol search and the option chain's underlying picker share it.
import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import type { z } from 'zod'
import { ApiError, userMessage } from '~/core/http/errors'
import { type Services, ServicesProvider } from '~/core/services/services'
import {
  SEARCH_DEBOUNCE_MS,
  SEARCH_FAILED,
  SEARCH_MAX_ROWS,
  type SymbolSearch,
  useSymbolSearch,
} from './useSymbolSearch'

type Row = { symbol: string; exchange: string; name?: string }
type Sent = { query: string; signal: AbortSignal | undefined; release: () => void }

/** The server's search: rows by the words, each reply held until the test releases it. */
function fakeSearch() {
  const sent: Sent[] = []
  const rows: Record<string, Row[] | Error> = {}
  const api = {
    async call<T>(
      id: string,
      body: Record<string, unknown>,
      schema: z.ZodType<T>,
      o?: { signal?: AbortSignal },
    ): Promise<T> {
      if (id !== 'search') throw new Error(`unexpected call ${id}`)
      const query = String(body.query)
      await new Promise<void>((release) => {
        sent.push({ query, signal: o?.signal, release })
        o?.signal?.addEventListener('abort', () => release())
      })
      if (o?.signal?.aborted) {
        const e = new Error('The operation was aborted.')
        e.name = 'AbortError'
        throw e
      }
      const found = rows[query] ?? []
      if (found instanceof Error) throw found
      return schema.parse({ status: 'success', data: found })
    },
  }
  return { api, sent, rows }
}

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))
const settle = () => act(async () => {})

async function setup() {
  const server = fakeSearch()
  const services = { api: server.api } as unknown as Services
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ServicesProvider value={services}>{children}</ServicesProvider>
  )
  const seen: SymbolSearch[] = []
  const h = await renderHook(
    ({ query }: { query: string }) => {
      const r = useSymbolSearch(query)
      seen.push(r)
      return r
    },
    { initialProps: { query: '' }, wrapper },
  )
  const type = (query: string) => h.rerender({ query })
  return { ...h, server, seen, type }
}

beforeEach(() => jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 12, 13) }))
afterEach(() => jest.useRealTimers())

test('one search 400 ms after the last key; a newer query aborts the older; at most 50 distinct rows; nothing found is none; a failure is failed, and retry() searches again', async () => {
  expect(SEARCH_DEBOUNCE_MS).toBe(400)
  expect(SEARCH_MAX_ROWS).toBe(50)
  const h = await setup()
  expect(h.result.current).toEqual({ kind: 'idle' })
  h.server.rows.RELI = [
    { symbol: 'RELIANCE', exchange: 'NSE', name: 'RELIANCE INDUSTRIES' },
    { symbol: 'RELIANCE', exchange: 'BSE' },
    { symbol: 'RELIANCE', exchange: 'NSE' },
    { symbol: 'RELINFRA', exchange: 'NSE' },
  ]

  // typing: searching at once, one search 400 ms after the last key
  for (const q of ['R', 'RE', 'REL', 'RELI']) {
    await h.type(q)
    expect(h.result.current.kind).toBe('searching')
    await pass(100)
  }
  expect(h.server.sent).toEqual([])
  await pass(SEARCH_DEBOUNCE_MS - 101)
  expect(h.server.sent).toEqual([])
  await pass(1)
  expect(h.server.sent.map((s) => s.query)).toEqual(['RELI'])
  h.server.sent[0]?.release()
  await settle()
  const found = h.result.current
  expect(found).toEqual({
    kind: 'found',
    query: 'RELI',
    rows: [
      { symbol: 'RELIANCE', exchange: 'NSE', name: 'RELIANCE INDUSTRIES' },
      { symbol: 'RELIANCE', exchange: 'BSE' },
      { symbol: 'RELINFRA', exchange: 'NSE' },
    ],
  })
  // the same answer while nothing changes: the same object
  await h.type('RELI')
  expect(h.result.current).toBe(found)
  // spaces around the words are no change
  await h.type(' RELI ')
  expect(h.result.current).toBe(found)

  // a newer query aborts the one out
  await h.type('TATA')
  await pass(SEARCH_DEBOUNCE_MS)
  const tata = h.server.sent[1]
  expect(tata?.query).toBe('TATA')
  await h.type('TATAS')
  expect(tata?.signal?.aborted).toBe(true)
  await pass(SEARCH_DEBOUNCE_MS)
  expect(h.server.sent.map((s) => s.query)).toEqual(['RELI', 'TATA', 'TATAS'])
  expect(h.server.sent[2]?.signal?.aborted).toBe(false)
  // the field cleared: idle at once, and the search out aborted
  await h.type('')
  expect(h.result.current).toEqual({ kind: 'idle' })
  expect(h.server.sent[2]?.signal?.aborted).toBe(true)

  // at most 50 rows, each exchange and symbol once
  h.server.rows.MANY = Array.from({ length: 80 }, (_, i) => ({
    symbol: `S${Math.floor(i / 2)}`,
    exchange: i % 2 === 0 ? 'NSE' : 'BSE',
  })).concat([{ symbol: 'S0', exchange: 'NSE' }])
  await h.type('MANY')
  await pass(SEARCH_DEBOUNCE_MS)
  h.server.sent.at(-1)?.release()
  await settle()
  const many = h.result.current
  if (many.kind !== 'found') throw new Error(many.kind)
  expect(many.rows).toHaveLength(50)
  expect(new Set(many.rows.map((r) => `${r.exchange}:${r.symbol}`)).size).toBe(50)

  // nothing found
  await h.type('XYZ')
  await pass(SEARCH_DEBOUNCE_MS)
  h.server.sent.at(-1)?.release()
  await settle()
  expect(h.result.current).toEqual({ kind: 'none', query: 'XYZ' })

  // a failure: the server's sentence, or the search's own; retry() searches again at once
  const down = new ApiError({ kind: 'Server', status: 500, endpoint: 'search' })
  h.server.rows.INFY = down
  await h.type('INFY')
  await pass(SEARCH_DEBOUNCE_MS)
  h.server.sent.at(-1)?.release()
  await settle()
  const failed = h.result.current
  if (failed.kind !== 'failed') throw new Error(failed.kind)
  expect(failed.query).toBe('INFY')
  expect(failed.message).toBe(userMessage(down))
  h.server.rows.INFY = [{ symbol: 'INFY', exchange: 'NSE' }]
  const before = h.server.sent.length
  await act(async () => failed.retry())
  await settle()
  expect(h.server.sent).toHaveLength(before + 1)
  expect(h.server.sent.at(-1)?.query).toBe('INFY')
  h.server.sent.at(-1)?.release()
  await settle()
  expect(h.result.current).toEqual({
    kind: 'found',
    query: 'INFY',
    rows: [{ symbol: 'INFY', exchange: 'NSE' }],
  })
  // a failure that is not the server's says the search's own sentence
  h.server.rows.WIPRO = new TypeError('Network request failed')
  await h.type('WIPRO')
  await pass(SEARCH_DEBOUNCE_MS)
  h.server.sent.at(-1)?.release()
  await settle()
  expect(h.result.current).toMatchObject({ kind: 'failed', message: SEARCH_FAILED })
  expect(SEARCH_FAILED).toBe('The search did not work. Try again.')
})

test('searching now() sends the words at once, and the screen going aborts what is out', async () => {
  const h = await setup()
  await h.type('NIFTY')
  const r = h.result.current
  if (r.kind !== 'searching') throw new Error(r.kind)
  await act(async () => r.now())
  expect(h.server.sent.map((s) => s.query)).toEqual(['NIFTY'])
  // the wait that was running sends nothing more
  await pass(SEARCH_DEBOUNCE_MS)
  expect(h.server.sent).toHaveLength(1)
  await h.unmount()
  expect(h.server.sent[0]?.signal?.aborted).toBe(true)
})
