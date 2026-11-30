import { createContext, type ReactNode, useContext } from 'react'
import { usePrefs } from '~/core/config/prefs'
import { type Palette, type TradePalette, tokens } from './tokens'

// OpenAlgo TV: dark by default and no system scheme (the TV reports none); the analyzer and
// status palettes are not copied (docs/shared-from-mobile.md).

// The tokens are literal-typed per scheme; the theme exposes plain colour strings.
type Colors<T> = { [K in keyof T]: string }

export type Scheme = 'light' | 'dark'

export type Theme = {
  scheme: Scheme
  /** The palette for the resolved scheme. */
  c: Colors<Palette>
  trade: Colors<TradePalette>
  /** The focus ring colour: the palette's strongest contrast with the background. */
  focus: string
}

export function buildTheme(scheme: Scheme): Theme {
  return { scheme, c: tokens[scheme], trade: tokens.trade[scheme], focus: tokens[scheme].primary }
}

/** The stored preference is the scheme. */
export function resolveScheme(pref: Scheme): Scheme {
  return pref
}

const ThemeContext = createContext<Theme>(buildTheme('dark'))

export function ThemeProvider({ children }: { children: ReactNode }) {
  const pref = usePrefs((s) => s.theme)
  return (
    <ThemeContext.Provider value={buildTheme(resolveScheme(pref))}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): Theme {
  return useContext(ThemeContext)
}
