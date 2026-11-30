import { ENDPOINTS, type EndpointId } from '~/core/http/endpoints'
import { userMessage } from '~/core/http/errors'
import { TV_SCOPES } from './contract'
import { ENDPOINT_SCOPE, refusalFor } from './scopes'

// Design table 8.2, row by row.
const TABLE: [readonly string[], string][] = [
  [
    [
      'funds',
      'orderbook',
      'tradebook',
      'positionbook',
      'holdings',
      'orderstatus',
      'margin',
      'analyzer',
      'gttorderbook',
      'portfolio/holdings',
    ],
    'read:account',
  ],
  [
    [
      'placeorder',
      'placesmartorder',
      'modifyorder',
      'cancelorder',
      'cancelallorder',
      'closeposition',
      'basketorder',
      'splitorder',
      'optionsorder',
      'optionsmultiorder',
      'placegttorder',
      'modifygttorder',
      'cancelgttorder',
    ],
    'write:orders',
  ],
  [
    [
      'search',
      'symbol',
      'expiry',
      'quotes',
      'multiquotes',
      'depth',
      'history',
      'intervals',
      'market/timings',
      'market/holidays',
      'optionchain',
      'multioptiongreeks',
      'portfolio/backtest',
      'portfolio/tearsheet',
      'sip/backtest',
      'sectorrotation',
      'instruments',
      'portfolio/benchmarks',
    ],
    'read:market',
  ],
  [['sip/frequencies', 'sectorrotation/options'], 'none'],
  [['ping'], 'any'],
]

test('ENDPOINT_SCOPE is design table 8.2, and maps every endpoint the app calls', () => {
  const fromTable = Object.fromEntries(
    TABLE.flatMap(([ids, scope]) => ids.map((id) => [id, scope])),
  )
  expect(ENDPOINT_SCOPE).toEqual(fromTable)
  expect(Object.keys(ENDPOINT_SCOPE).sort()).toEqual(Object.keys(ENDPOINTS).sort())
})

test('the keyless routes are exactly the GETs that take no key', () => {
  const none = Object.entries(ENDPOINT_SCOPE)
    .filter(([, s]) => s === 'none')
    .map(([id]) => id)
  expect(none.every((id) => ENDPOINTS[id as EndpointId].method === 'GET')).toBe(true)
})

describe('refusalFor', () => {
  const ALL = ['read:market', 'read:account', 'write:orders'] as const

  test('a full grant sends everything', () => {
    for (const id of Object.keys(ENDPOINT_SCOPE) as EndpointId[]) {
      expect(refusalFor(id, ALL)).toBeNull()
    }
  })

  // The TV's grant is always view only (design 3): no order write and no account read is sent.
  test("the TV's grant refuses every order write and every account read unsent", () => {
    for (const id of TABLE[1]?.[0] ?? []) {
      const e = refusalFor(id as EndpointId, TV_SCOPES)
      expect(e?.kind).toBe('NotPermitted')
      expect(e?.status).toBe(0)
      expect(e && userMessage(e)).toBe(
        'This TV signs in for market data and charts only, so it cannot do this.',
      )
    }
    for (const id of TABLE[0]?.[0] ?? []) {
      const e = refusalFor(id as EndpointId, TV_SCOPES)
      expect(e?.kind).toBe('NotPermitted')
      expect(e && userMessage(e)).toBe('This device was not given account access.')
    }
    for (const id of ['quotes', 'history', 'search', 'optionchain', 'ping'] as const) {
      expect(refusalFor(id, TV_SCOPES)).toBeNull()
    }
  })

  test('a read scope that is missing names itself; ping needs any scope', () => {
    const e = refusalFor('quotes', ['read:account'])
    expect(e && userMessage(e)).toBe('This device was not given market data access.')
    expect(refusalFor('ping', [])?.kind).toBe('NotPermitted')
    expect(refusalFor('sip/frequencies', [])).toBeNull()
  })
})
