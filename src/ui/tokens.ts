// OpenAlgo TV: the phone's colours (light, dark, trade) as generated from openalgo c8b2896ca8e9cb2d0200be29fbb3e9a162ac5276 (frontend/src/index.css) by scripts/gen-tokens.mjs.; the analyzer and status groups are not copied.
export const tokens = {
  light: {
    background: '#ffffff',
    foreground: '#0a0a0a',
    card: '#ffffff',
    cardForeground: '#0a0a0a',
    popover: '#ffffff',
    popoverForeground: '#0a0a0a',
    primary: '#171717',
    primaryForeground: '#fafafa',
    secondary: '#f5f5f5',
    secondaryForeground: '#171717',
    muted: '#f5f5f5',
    mutedForeground: '#737373',
    accent: '#f5f5f5',
    accentForeground: '#171717',
    destructive: '#e7000b',
    border: '#e5e5e5',
    input: '#e5e5e5',
    ring: '#a1a1a1',
  },
  dark: {
    background: '#0a0a0a',
    foreground: '#fafafa',
    card: '#171717',
    cardForeground: '#fafafa',
    popover: '#171717',
    popoverForeground: '#fafafa',
    primary: '#e5e5e5',
    primaryForeground: '#171717',
    secondary: '#262626',
    secondaryForeground: '#fafafa',
    muted: '#262626',
    mutedForeground: '#a1a1a1',
    accent: '#262626',
    accentForeground: '#fafafa',
    destructive: '#ff6467',
    border: '#ffffff1a',
    input: '#ffffff26',
    ring: '#737373',
  },
  trade: {
    light: {
      profit: '#00a63e',
      loss: '#e7000b',
      buy: '#00a63e',
      sell: '#e7000b',
      onBuy: '#ffffff',
      onSell: '#ffffff',
    },
    dark: {
      profit: '#05df72',
      loss: '#ff6467',
      buy: '#00a63e',
      sell: '#e7000b',
      onBuy: '#ffffff',
      onSell: '#ffffff',
    },
  },
} as const

export type Palette = typeof tokens.light
export type TradePalette = typeof tokens.trade.light

/**
 * The option chain's ladder (Milestone 3, task 8b; TV design 5.4 and the 3 m bar of 5.0), the TV's
 * own: `itm`, the in-the-money halves' fill, a warm tint at least 1.25:1 against the card the
 * others sit on (the palette's `muted` was 1.09:1 on white); `atm` and `onAtm`, the ATM strike's
 * fill and words, a blue the focus ring (`primary`) reads against at 3:1 or more, so the marked
 * strike is never taken for the focus; `profit` and `loss`, a leg's change, each 4.5:1 or more on
 * both fills at 20 sp. The phone's light trade green is 3.22:1 on white, so the light ladder uses
 * darker shades of the same green and red; the dark ladder's red is a shade lighter for the tint.
 */
export const ladder = {
  light: { itm: '#f3dc96', atm: '#2563eb', onAtm: '#ffffff', profit: '#166534', loss: '#b91c1c' },
  dark: { itm: '#35301a', atm: '#1d4ed8', onAtm: '#fafafa', profit: '#05df72', loss: '#ff7a7c' },
} as const

/** Layout for 960x540 dp inside the TV safe area (design 5; CLAUDE.md). */
export const spacing = { safeX: 48, safeY: 27, xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const

/** Type sizes in sp, set for a 10-foot view. */
export const type = { title: 34, heading: 26, body: 20, caption: 16, code: 44 } as const

/** The focus ring: 3 dp, and the focused element grows to 1.05 over 150 ms (design 5.0). */
export const focus = { ringWidth: 3, scale: 1.05, growMs: 150 } as const

/**
 * The dense pill (Milestone 3): a TvButton in a row that holds many, such as the watchlist's list
 * tabs. 36 dp high, caption-size words and 8 dp at the sides, with the app's resting fill, edge and
 * focus ring (TvButton's `dense`).
 */
export const densePill = { height: 36, fontSize: type.caption, paddingX: spacing.sm } as const

/**
 * An edge or a track that must be seen from 3 m in both themes (Milestone 3, task 6, from task 4's
 * review): the watchlist's tile and panel edges, its loading frames and the day's range bar's
 * track. The light palette's card and background are both white, so `border` (1.3:1) and `muted`
 * (1.1:1) vanish there. These are the palette's own grays, at least 3:1 against the card and the
 * background in each theme (light 4.7:1 and 4.7:1, dark 3.8:1 and 4.2:1), with the foreground at
 * least 3:1 against them (a mark on a track: light 4.2:1, dark 4.5:1).
 */
export const outline = {
  light: tokens.light.mutedForeground,
  dark: tokens.dark.ring,
} as const

/**
 * The day's direction as 16 sp text (Milestone 3, task 6b): a rise and a fall at least 4.5:1
 * against the card in each theme (WCAG 1.4.3). Light's profit green (#00a63e, the palette's
 * green-600) is 3.2:1 on white, so a rise there is the same palette's green-700 (#008236, 4.95:1);
 * light's loss (4.8:1) and dark's profit and loss (10.1:1 and 6.2:1 on the dark card) are the
 * trade tokens. The trade tokens stay for marks, bars and edges, which need 3:1.
 */
export const dayText = {
  light: { profit: '#008236', loss: tokens.trade.light.loss },
  dark: { profit: tokens.trade.dark.profit, loss: tokens.trade.dark.loss },
} as const
