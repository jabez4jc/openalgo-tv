// What the chart screen's menus and overlays do to the grid page on screen (TV design 5.3, 6.2):
// post it a command, or build it again under the epoch now. The chart screen provides the page's
// own (useGridPage); outside a chart screen there is none.
import { createContext, useContext } from 'react'
import type { GridCommand } from '~/dom/bridge/protocol'

export type GridControls = {
  /** A command for the page; dropped until the page has its init. */
  post(c: GridCommand): void
  /** A new page under the epoch now: the web's setup again, as an app open builds it. */
  reload(): void
}

export const GridControlsContext = createContext<GridControls | null>(null)

export function useGridControls(): GridControls | null {
  return useContext(GridControlsContext)
}
