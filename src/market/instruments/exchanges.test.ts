import { ALL_EXCHANGES, exchangeLabel, isQuoteOnly, searchExchanges } from './exchanges'

describe('exchange rules (C2)', () => {
  test('labels indices', () => {
    expect(exchangeLabel('NSE_INDEX')).toBe('INDICES')
    expect(exchangeLabel('NFO')).toBe('NFO')
  })

  test('four quote-only exchanges', () => {
    for (const ex of ['NSE_INDEX', 'BSE_INDEX', 'MCX_INDEX', 'GLOBAL_INDEX'])
      expect(isQuoteOnly(ex)).toBe(true)
    expect(isQuoteOnly('NSE')).toBe(false)
  })

  test('search exchanges follow the server version', () => {
    const base = searchExchanges('2.0.0.0', 'web')
    expect(base).not.toContain('CRYPTO')
    expect(base).not.toContain('NCO')
    expect(searchExchanges(null, 'web')).toEqual(base)
    expect(searchExchanges('2.0.0.1', 'web')).toEqual([...base, 'CRYPTO'])
    const latest = searchExchanges('2.0.1.0', 'web')
    expect(latest).toEqual(expect.arrayContaining(['CRYPTO', 'NCO', 'MCX_INDEX', 'GLOBAL_INDEX']))
    expect(searchExchanges('2.0.0.9', 'web')).not.toContain('NCO')
    expect(base).toHaveLength(10)
    for (const ex of latest) expect(ALL_EXCHANGES).toContain(ex)
  })

  test("owner 2026-11-30: OpenAlgo Desktop's own floors, every exchange from 1.0.0", () => {
    expect(searchExchanges('1.0.11', 'desktop')).toEqual(searchExchanges('2.0.1.0', 'web'))
    expect(searchExchanges('1.0.0', 'desktop')).toEqual(
      expect.arrayContaining(['CRYPTO', 'NCO', 'MCX_INDEX', 'GLOBAL_INDEX']),
    )
    // a 1.0.11 read as web would be older than 2.0.0.0's additions
    expect(searchExchanges('1.0.11', 'web')).toEqual(searchExchanges('2.0.0.0', 'web'))
  })
})
