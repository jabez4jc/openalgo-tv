// From the spoken words to a search query (TV design 5.6, ruling M2-R9): filler goes, the words a
// trader says for an option or a future become the symbol's own parts, a spoken month becomes its
// three-letter code, the digits stay, and the query is upper case.
import { clearMatch, tidySpoken } from './spoken'

test.each([
  // the brief's own example
  ['nifty 24000 call december', 'NIFTY 24000 CE DEC'],
  ['reliance', 'RELIANCE'],
  ['Reliance', 'RELIANCE'],
  // filler: "show", "open", "chart of", "the", "please"
  ['show reliance', 'RELIANCE'],
  ['open the chart of reliance please', 'RELIANCE'],
  ['show me the chart for infosys', 'INFOSYS'],
  ['open hdfc bank chart', 'HDFC BANK'],
  // "of" inside a name stays: only "chart of" is filler
  ['bank of baroda', 'BANK OF BARODA'],
  // call, put, futures
  ['banknifty 52000 put', 'BANKNIFTY 52000 PE'],
  ['nifty calls', 'NIFTY CE'],
  ['nifty puts', 'NIFTY PE'],
  ['crude oil futures', 'CRUDE OIL FUT'],
  ['nifty future', 'NIFTY FUT'],
  // the digits the recognizer returns, with its thousands separator dropped
  ['nifty 24,000 call', 'NIFTY 24000 CE'],
  ['nifty 24000.5 call', 'NIFTY 24000.5 CE'],
  // punctuation and spacing the recognizer adds
  ['  Show   Reliance.  ', 'RELIANCE'],
  ['nifty, bank?', 'NIFTY BANK'],
  // nothing left
  ['', ''],
  ['please show the chart', ''],
])('tidySpoken(%j) is %j', (spoken, query) => {
  expect(tidySpoken(spoken)).toBe(query)
})

test.each([
  ['january', 'JAN'],
  ['february', 'FEB'],
  ['march', 'MAR'],
  ['april', 'APR'],
  ['may', 'MAY'],
  ['june', 'JUN'],
  ['july', 'JUL'],
  ['august', 'AUG'],
  ['september', 'SEP'],
  ['sept', 'SEP'],
  ['october', 'OCT'],
  ['november', 'NOV'],
  ['december', 'DEC'],
  ['jan', 'JAN'],
  ['dec', 'DEC'],
])('a spoken month, %s, is %s', (month, code) => {
  expect(tidySpoken(`nifty ${month} futures`)).toBe(`NIFTY ${code} FUT`)
})

describe('one clear match: the symbol is the words with no spaces, or the company name is the words', () => {
  const row = (symbol: string, exchange: string, name: string | null = null) => ({
    symbol,
    exchange,
    name,
  })

  test('the symbol, whatever its case', () => {
    const rows = [row('RELIANCE', 'NSE', 'RELIANCE INDUSTRIES'), row('RELINFRA', 'NSE')]
    expect(clearMatch('RELIANCE', rows)).toEqual(rows[0])
    expect(clearMatch('reliance', rows)).toEqual(rows[0])
  })

  test('the words with their spaces taken out', () => {
    const rows = [row('HDFCBANK', 'NSE', 'HDFC BANK LTD'), row('HDFCLIFE', 'NSE')]
    expect(clearMatch('HDFC BANK', rows)).toEqual(rows[0])
  })

  test('the company name, whatever its case', () => {
    const rows = [row('INFY', 'NSE', 'Infosys'), row('INFYBEES', 'NSE', 'Infosys ETF')]
    expect(clearMatch('INFOSYS', rows)).toEqual(rows[0])
  })

  test('one symbol on more than one exchange is still one: the cash or index market first', () => {
    const rows = [row('RELIANCE', 'BSE'), row('RELIANCE', 'NSE'), row('RELIANCEPP', 'NSE')]
    expect(clearMatch('RELIANCE', rows)).toEqual(rows[1])
  })

  test('two different symbols that match, or none, are no clear match', () => {
    expect(clearMatch('NIFTY', [row('NIFTY', 'NSE_INDEX'), row('NIFTY', 'NFO')])).toEqual(
      row('NIFTY', 'NSE_INDEX'),
    )
    const two = [row('ABC', 'NSE', 'SAME'), row('XYZ', 'NSE', 'SAME')]
    expect(clearMatch('SAME', two)).toBeNull()
    expect(clearMatch('TATA', [row('TATAMOTORS', 'NSE'), row('TATASTEEL', 'NSE')])).toBeNull()
    expect(clearMatch('', [row('A', 'NSE')])).toBeNull()
    expect(clearMatch('A', [])).toBeNull()
  })
})
