// What the chart screen's menus and overlays do to the grid page on screen (TV design 5.3, 6.2):
// post it a command, load one pane again, or build it again under the epoch now, and whether it is
// ready for a menu's change. The chart screen provides the page's own (useGridPage); outside a chart screen there is
// none.
import { createContext, useContext } from 'react'
import type { GridCommand } from '~/dom/bridge/protocol'

export type GridControls = {
  /** A command for the page; dropped until the page has its init. */
  post(c: GridCommand): void
  /** Load one pane again (its notice's Reload): `grid.redraw` with its id. */
  redraw(pane: string): void
  /** A new page under the epoch now: the web's setup again, as an app open builds it. */
  reload(): void
  /**
   * The page has said ready. Until then a menu changes nothing: a layout change could drop a pane
   * whose first load the page is still waiting for.
   */
  ready: boolean
}

export const GridControlsContext = createContext<GridControls | null>(null)

export function useGridControls(): GridControls | null {
  return useContext(GridControlsContext)
}
