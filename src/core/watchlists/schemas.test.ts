// The web's lists as OpenAlgo 2.0.3.9's device route sends them (design 8): `{version: 1, lists:
// [{id, name, items: [{symbol, exchange}]}]}`. What the TV keeps of a reply, and what it refuses.
import { MAX_ITEM_CHARS, WATCHLIST_LIMITS } from './contract'
import { parseLists } from './schemas'

const item = (symbol: string, exchange = 'NSE') => ({ symbol, exchange })

test('the plan example: the id a string, the name trimmed, empty, malformed and repeated items dropped', () => {
  expect(
    parseLists({
      version: 1,
      lists: [
        {
          id: 7,
          name: ' Banks ',
          items: [
            { symbol: 'HDFCBANK', exchange: 'NSE' },
            { symbol: '', exchange: 'NSE' },
            { exchange: 'NSE' },
            { symbol: 'HDFCBANK', exchange: 'NSE' },
          ],
        },
      ],
    }),
  ).toEqual([{ id: '7', name: 'Banks', items: [{ exchange: 'NSE', symbol: 'HDFCBANK' }] }])
})

test('the lists and their items keep the order the web gives them', () => {
  const lists = parseLists({
    version: 1,
    lists: [
      { id: 'b', name: 'Banks', items: [item('SBIN'), item('HDFCBANK'), item('ICICIBANK')] },
      {
        id: 'a',
        name: 'F&O',
        items: [item('NIFTY02DEC2626000CE', 'NFO'), item('NIFTY', 'NSE_INDEX')],
      },
    ],
  })
  expect(lists?.map((l) => l.id)).toEqual(['b', 'a'])
  expect(lists?.[0]?.items.map((i) => i.symbol)).toEqual(['SBIN', 'HDFCBANK', 'ICICIBANK'])
  expect(lists?.[1]?.items).toEqual([
    { exchange: 'NFO', symbol: 'NIFTY02DEC2626000CE' },
    { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
  ])
})

test('a repeated exchange:symbol is kept once, the first time; the same symbol on another exchange is another item', () => {
  const lists = parseLists({
    version: 1,
    lists: [
      {
        id: 1,
        name: 'Mixed',
        items: [item('RELIANCE'), item('RELIANCE', 'BSE'), item('RELIANCE'), item('INFY')],
      },
      // another list may hold the same symbol
      { id: 2, name: 'Again', items: [item('RELIANCE')] },
    ],
  })
  expect(lists?.[0]?.items).toEqual([
    { exchange: 'NSE', symbol: 'RELIANCE' },
    { exchange: 'BSE', symbol: 'RELIANCE' },
    { exchange: 'NSE', symbol: 'INFY' },
  ])
  expect(lists?.[1]?.items).toEqual([{ exchange: 'NSE', symbol: 'RELIANCE' }])
})

test('items that are no strings, longer than MAX_ITEM_CHARS or not records are dropped', () => {
  const long = 'X'.repeat(MAX_ITEM_CHARS + 1)
  const lists = parseLists({
    version: 1,
    lists: [
      {
        id: 'x',
        name: 'Odd',
        items: [
          item(long),
          item('SBIN', long),
          item('X'.repeat(MAX_ITEM_CHARS)),
          { symbol: 42, exchange: 'NSE' },
          { symbol: 'TCS', exchange: null },
          { symbol: 'TCS', exchange: '  ' },
          'NSE:TCS',
          null,
          [1, 2],
          { symbol: ' TCS ', exchange: ' NSE ' },
        ],
      },
    ],
  })
  expect(lists?.[0]?.items).toEqual([
    { exchange: 'NSE', symbol: 'X'.repeat(MAX_ITEM_CHARS) },
    { exchange: 'NSE', symbol: 'TCS' },
  ])
})

test("an empty or missing name is 'Watchlist'; a list with no usable id, no items array, or a repeated id is dropped", () => {
  const lists = parseLists({
    version: 1,
    lists: [
      { id: 1, name: '   ', items: [] },
      { id: 2, items: [item('SBIN')] },
      { id: 3, name: 42, items: [] },
      { name: 'No id', items: [] },
      { id: '', name: 'Empty id', items: [] },
      { id: 1.5, name: 'Odd id', items: [] },
      { id: 4, name: 'No items' },
      { id: 1, name: 'Again', items: [] },
      'list',
      null,
    ],
  })
  expect(lists).toEqual([
    { id: '1', name: 'Watchlist', items: [] },
    { id: '2', name: 'Watchlist', items: [{ exchange: 'NSE', symbol: 'SBIN' }] },
    { id: '3', name: 'Watchlist', items: [] },
  ])
})

test('60 lists give 50, and 300 items give 250 (the server limits, applied again)', () => {
  const sixty = Array.from({ length: 60 }, (_, i) => ({ id: i, name: `L${i}`, items: [] }))
  const sixtyKept = parseLists({ version: 1, lists: sixty })
  expect(sixtyKept).toHaveLength(WATCHLIST_LIMITS.lists)
  expect(WATCHLIST_LIMITS.lists).toBe(50)
  expect(sixtyKept?.[49]?.id).toBe('49')
  const items = Array.from({ length: 300 }, (_, i) => item(`S${i}`))
  const kept = parseLists({ version: 1, lists: [{ id: 1, name: 'Big', items }] })
  expect(kept?.[0]?.items).toHaveLength(WATCHLIST_LIMITS.items)
  expect(WATCHLIST_LIMITS.items).toBe(250)
  expect(kept?.[0]?.items[249]?.symbol).toBe('S249')
})

test('zero lists are zero lists', () => {
  expect(parseLists({ version: 1, lists: [] })).toEqual([])
})

test('anything but version 1 with a lists array is null', () => {
  expect(parseLists({ version: 2, lists: [] })).toBeNull()
  expect(parseLists({ version: 1 })).toBeNull()
  expect(parseLists({ version: '1', lists: [] })).toBeNull()
  expect(parseLists({ version: 1, lists: {} })).toBeNull()
  expect(parseLists({ status: 'success', data: { version: 1, lists: [] } })).toBeNull()
  for (const v of [undefined, null, 'x', 1, [], true]) expect(parseLists(v)).toBeNull()
})
