// The screen size on Tizen (the contributor's Monitor layout, 9 Dec). Samsung gives a web app a 1920 x
// 1080 screen on HD and UHD models alike (developer.samsung.com, "Managing Screen Resolution").
// - TV: the 960 x 540 dp layout (design 5), the viewport 960 wide, which the TV zooms 2x: sized to
//   be read across a room.
// - Monitor: the layout 1920 wide at 1x, every pixel of that screen, for a monitor at a desk. The
//   screens laid out by arithmetic for 960 x 540 (the watchlist, the option chain) keep that
//   design, scaled to fill (Screen's `tvSize`).
// The choice is this device's own: kept in its own key, never sent anywhere, read before the first
// render (src/tv-web/entry.tsx). A switch restarts the app, because the chart's frame takes its
// pixel ratio once, as it starts (ChartFrame's pagePixels).
import { useState } from 'react'
import type { ScreenChoice, ScreenSize } from './screenSize'

export type { ScreenChoice, ScreenSize } from './screenSize'

const KEY = 'oa.screen'

/** CSS px across the layout. */
const LAYOUT_WIDTH: Record<ScreenSize, number> = { tv: 960, monitor: 1920 }

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void }
type Doc = {
  querySelector(selector: string): { setAttribute(name: string, value: string): void } | null
}

const local = (): Store | undefined => (globalThis as { localStorage?: Store }).localStorage

/** The size chosen on this device: TV unless Monitor was, and TV where storage cannot be read. */
export function storedScreen(store: Store | undefined = local()): ScreenSize {
  try {
    return store?.getItem(KEY) === 'monitor' ? 'monitor' : 'tv'
  } catch {
    return 'tv'
  }
}

/** Lays the page out at `size`: its viewport's width (the TV zooms it to fill the screen). */
export function applyScreen(
  size: ScreenSize,
  doc: Doc | undefined = (globalThis as { document?: Doc }).document,
): void {
  doc
    ?.querySelector('meta[name="viewport"]')
    ?.setAttribute('content', `width=${LAYOUT_WIDTH[size]}, user-scalable=no`)
}

/** Keeps `size` and restarts the app at it. */
export function switchScreen(
  size: ScreenSize,
  store: Store | undefined = local(),
  reload: () => void = () => globalThis.location.reload(),
): void {
  store?.setItem(KEY, size)
  reload()
}

export function useScreenSize(): ScreenChoice {
  const [size] = useState(() => storedScreen())
  return { size, switchTo: (next) => switchScreen(next) }
}
