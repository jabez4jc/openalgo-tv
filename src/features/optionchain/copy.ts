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

/**
 * What Down reaches from the header or an expiry (task 8b): the expiries' pills, the ladder's
 * strikes, a problem's one button (Try again, Change underlying), or nothing focusable (null).
 */
export type DownTo = 'expiries' | 'strikes' | 'retry' | 'change' | null

const DOWN_WORDS: Readonly<Record<Exclude<DownTo, null>, string>> = {
  expiries: 'Down: expiries',
  strikes: 'Down: strikes',
  retry: 'Down: try again',
  change: 'Down: change underlying',
}

/** A hint's parts, with Left/Right's only when they move, and Down's when it reaches something. */
const withDown = (ok: string, down: DownTo, sideways = true) =>
  [
    ok,
    sideways ? 'Left/Right: move' : null,
    down === null ? null : DOWN_WORDS[down],
    'Back: return to chart',
  ]
    .filter((part) => part !== null)
    .join(' · ')

/**
 * What the keys do where the focus is (design 5.0 item 2), each true for that place: the header's
 * and an expiry's say what Down reaches now (task 8b), never a place that cannot take the focus.
 */
export const CHAIN_HINT = {
  leg: 'OK: open chart · Up/Down: strikes · Left/Right: call or put · Back: return to chart',
  expiry: (down: DownTo) => withDown('OK: show this expiry', down),
  /** `alone`: no view pill beside it (Monitor size shows both views), so Left/Right move nothing. */
  underlying: (down: DownTo, alone = false) => withDown('OK: change underlying', down, !alone),
  view: {
    price: (down: DownTo) => withDown('OK: show Greeks', down),
    greeks: (down: DownTo) => withDown('OK: show prices', down),
  },
  /** The picker's framed box: nothing types until OK (as Type to find, task 6b). */
  pickerField: 'OK: type · Down: underlyings · Back: close',
  /** The picker's field with no row under it: Down goes nowhere. */
  pickerFieldEmpty: 'OK: type · Back: close',
  /**
   * The TV keyboard up: Down moves among its keys, and Back hides it, then closes the picker (final
   * review (g)). Both of Back's steps, so it is true after Back too: the owner's TV tells the app
   * nothing when its keyboard goes, and this hint stays until the next D-pad key or OK (task 9a fix
   * round 1; design 5.0 item 2).
   */
  pickerTyping: 'Done: search · Back: hide the keyboard then close',
  picker: 'OK: show its option chain · Back: close',
  pickerRetry: 'OK: try again · Back: close',
  retry: 'OK: try again · Back: return to chart',
  changeUnderlying: 'OK: change underlying · Back: return to chart',
} as const

/** The ladder's two views: the prices, or the server's Greeks. */
export type LadderView = keyof typeof CHAIN_COPY.view

/** What a half shows: a view, or both side by side (Monitor size: layout.ts chainFit). */
export type LadderShown = LadderView | 'both'

const PRICE_HEAD = ['OI', 'IV', 'Change', 'LTP'] as const
const GREEKS_HEAD = ['Vega', 'Theta', 'Gamma', 'Delta'] as const

/** Each view's columns on the call's side, outer to inner (the put's side mirrors them). */
export const LADDER_HEAD: Readonly<Record<LadderShown, readonly string[]>> = {
  price: PRICE_HEAD,
  greeks: GREEKS_HEAD,
  both: [...GREEKS_HEAD, ...PRICE_HEAD],
}

/** The strike column's head. */
export const STRIKE_HEAD = 'Strike'
