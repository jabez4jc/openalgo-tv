// The top bar's symbol (task 9b, carried from task 9a's review, design 5.0): an option or a future
// says its underlying first, then its strike and CE or PE (or FUT), then its expiry as the symbol
// writes it, so what a trader needs is never the part cut off, and two contracts never look the
// same. Any other symbol is shown whole up to 16 characters.
import { SYMBOL_CHARS, symbolLabel } from './copy'

test.each([
  ['NIFTY02DEC2626000CE', 'NIFTY 26000 CE 02DEC26'],
  ['NIFTY02DEC2626000PE', 'NIFTY 26000 PE 02DEC26'],
  ['BANKNIFTY30DEC2656000CE', 'BANKNIFTY 56000 CE 30DEC26'],
  ['NIFTY29DEC26FUT', 'NIFTY FUT 29DEC26'],
  ['BANKNIFTY29DEC26FUT', 'BANKNIFTY FUT 29DEC26'],
  ['CRUDEOIL18DEC26FUT', 'CRUDEOIL FUT 18DEC26'],
  ['CRUDEOIL17DEC265200CE', 'CRUDEOIL 5200 CE 17DEC26'],
  // an underlying that ends in digits, and a strike with a fraction
  ['NIFTYNXT5029DEC26FUT', 'NIFTYNXT50 FUT 29DEC26'],
  ['USDINR29DEC2683.25CE', 'USDINR 83.25 CE 29DEC26'],
  // not a derivative: as it is, or cut at 16 characters
  ['RELIANCE', 'RELIANCE'],
  ['NIFTY', 'NIFTY'],
  ['M&M', 'M&M'],
  ['AVERYLONGCOMPANYNAME', 'AVERYLONGCOMPAN…'],
])('%s shows as %s', (symbol, label) => {
  expect(symbolLabel(symbol)).toBe(label)
})

test('two different options never look the same: another expiry, strike or side is another label', () => {
  const options = [
    'NIFTY02DEC2626000CE',
    'NIFTY09DEC2626000CE',
    'NIFTY02DEC2626000PE',
    'NIFTY02DEC2626050CE',
    'NIFTY02DEC2726000CE',
  ]
  expect(new Set(options.map(symbolLabel)).size).toBe(options.length)
})

test('a plain symbol over the limit still ends in an ellipsis at the limit', () => {
  expect(symbolLabel('ABCDEFGHIJKLMNOPQRST')).toHaveLength(SYMBOL_CHARS)
})
