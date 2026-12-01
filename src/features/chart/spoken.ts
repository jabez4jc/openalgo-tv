// From the spoken words to a symbol (TV design 5.6, ruling M2-R9). OpenAlgo's /api/v1/search already
// matches every word against the symbol, the broker symbol and the company name, all words
// required, so "HDFC bank" finds HDFCBANK. The app only tidies the words first: filler goes ("show",
// "open", "chart of", "the", "please"), "call" is CE, "put" is PE, "futures" is FUT, a spoken month
// is its three-letter code, the digits the recognizer returns stay (its thousands separators go),
// and the query is upper case: "nifty 24000 call december" is "NIFTY 24000 CE DEC".
// Then one clear match opens at once (`clearMatch`).

/** Words said around a symbol that are not part of it; phrases are taken out first. */
const FILLER_PHRASES = [
  ['chart', 'of'],
  ['chart', 'for'],
  ['show', 'me'],
]
const FILLER = new Set(['show', 'open', 'the', 'please', 'chart', 'charts'])

/** The words a trader says for an option's side and a future, as the symbol writes them. */
const PARTS: Readonly<Record<string, string>> = {
  call: 'CE',
  calls: 'CE',
  put: 'PE',
  puts: 'PE',
  future: 'FUT',
  futures: 'FUT',
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
/** A spoken month, whole or short, as its code. */
const MONTH_OF: Readonly<Record<string, string>> = Object.fromEntries([
  ...MONTH_NAMES.map((name, i) => [name, MONTHS[i] as string]),
  ...MONTHS.map((code) => [code.toLowerCase(), code]),
  ['sept', 'SEP'],
])

/** The spoken words as a search query (TV design 5.6). */
export function tidySpoken(text: string): string {
  const words = text
    .toLowerCase()
    // "24,000" is 24000; a comma between words is a space
    .replace(/(\d),(?=\d)/g, '$1')
    // the recognizer's punctuation, but not a decimal point or a symbol's own & and -
    .replace(/[^\p{L}\p{N}&\-.\s]|\.(?!\d)/gu, ' ')
    .split(/\s+/)
    .filter((w) => w !== '')
  const kept: string[] = []
  for (let i = 0; i < words.length; i++) {
    const phrase = FILLER_PHRASES.find((p) => p.every((w, k) => words[i + k] === w))
    if (phrase !== undefined) {
      i += phrase.length - 1
      continue
    }
    const w = words[i] as string
    if (FILLER.has(w)) continue
    kept.push(PARTS[w] ?? MONTH_OF[w] ?? w.toUpperCase())
  }
  return kept.join(' ')
}

/** A row of the search, as the clear match reads it. */
export type SearchHit = { symbol: string; exchange: string; name?: string | null }

/** The markets a symbol on more than one is opened on: the cash market, then the index. */
const PREFERRED_EXCHANGES = ['NSE', 'NSE_INDEX', 'BSE', 'BSE_INDEX']

/**
 * The one row the words name, or null: rows whose symbol is the words with their spaces taken out,
 * else rows whose company name is the words (each whatever its case). One symbol on several
 * exchanges (RELIANCE on NSE and BSE) is one match, opened on the first of PREFERRED_EXCHANGES it
 * has (else the first listed); two different symbols are no clear match.
 */
export function clearMatch<T extends SearchHit>(query: string, rows: readonly T[]): T | null {
  const words = query.trim().toUpperCase()
  if (words === '') return null
  const joined = words.replace(/\s+/g, '')
  const bySymbol = rows.filter((r) => r.symbol.toUpperCase() === joined)
  const found =
    bySymbol.length > 0 ? bySymbol : rows.filter((r) => (r.name ?? '').toUpperCase() === words)
  const symbols = new Set(found.map((r) => r.symbol.toUpperCase()))
  if (symbols.size !== 1) return null
  for (const exchange of PREFERRED_EXCHANGES) {
    const on = found.find((r) => r.exchange === exchange)
    if (on !== undefined) return on
  }
  return found[0] ?? null
}
