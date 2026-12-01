// The option chain's words at TV size (Milestone 3, task 8; TV design 5.4 and the UX bar 5.0):
// the header, the view, the underlying picker, the one-button problems, and the hint line for each
// place the focus can be. Words only: no glyphs or emojis (design 5.0). The chain's own sentences
// (no expiries, no strikes, a refresh that failed, the footer) are the phone's, in model.ts.

export const CHAIN_COPY = {
  underlying: (u: string) => `Underlying: ${u}`,
  view: { price: 'View: Prices', greeks: 'View: Greeks' },
  search: 'Search for an underlying',
  indices: 'Indices',
  fromWatchlist: 'From your watchlist',
  pickerNone: (q: string) => `No underlyings match ${q}`,
  pickerFailed: 'The search did not work. Try again.',
  pickerRetry: 'Retry',
  retry: 'Try again',
  changeUnderlying: 'Change underlying',
  /** The ladder's spot row: the chain's last read of the underlying. */
  spot: (price: string) => `Spot ${price}`,
} as const

/** What the keys do where the focus is (design 5.0 item 2), each true for that place. */
export const CHAIN_HINT = {
  leg: 'OK: open chart · Up/Down: strikes · Left/Right: call or put · Back: return to chart',
  expiry: 'OK: show this expiry · Left/Right: move · Down: strikes · Back: return to chart',
  underlying: 'OK: change underlying · Left/Right: move · Down: expiries · Back: return to chart',
  view: {
    price: 'OK: show Greeks · Left/Right: move · Down: expiries · Back: return to chart',
    greeks: 'OK: show prices · Left/Right: move · Down: expiries · Back: return to chart',
  },
  pickerField: 'Type an underlying · Down: results · Back: close',
  /** The picker's field with no row under it: Down goes nowhere. */
  pickerFieldEmpty: 'Type an underlying · Back: close',
  picker: 'OK: show its option chain · Back: close',
  pickerRetry: 'OK: try again · Back: close',
  retry: 'OK: try again · Back: return to chart',
  changeUnderlying: 'OK: change underlying · Back: return to chart',
} as const

/** The ladder's two views: the prices, or the server's Greeks. */
export type LadderView = keyof typeof CHAIN_COPY.view

/** Each view's columns on the call's side, outer to inner (the put's side mirrors them). */
export const LADDER_HEAD: Readonly<Record<LadderView, readonly string[]>> = {
  price: ['OI', 'IV', 'Change', 'LTP'],
  greeks: ['Vega', 'Theta', 'Gamma', 'Delta'],
}

/** The strike column's head. */
export const STRIKE_HEAD = 'Strike'
