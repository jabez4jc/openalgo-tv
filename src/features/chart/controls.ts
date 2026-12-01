// What the chart screen's menus and overlays do to the grid page on screen (TV design 5.3, 6.2):
// post it a command, load one pane again, or build it again under the epoch now, and whether it is
// ready for a menu's change. Task 10: a change the TV made, Sync now and Web layout go through the
// page too, which keeps the TV's desk. The chart screen provides the page's own (useGridPage); outside a chart screen there is
// none.
import { createContext, useContext } from 'react'
import type { GridCommand } from '~/dom/bridge/protocol'

export type GridControls = {
  /** A command for the page; dropped until the page has its init. */
  post(c: GridCommand): void
  /** Load one pane again (its notice's Reload): `grid.redraw` with its id. */
  redraw(pane: string): void
  /** A new page under the epoch now, as an app open builds it (with the TV's desk, task 10). */
  reload(): void
  /**
   * The page shows a change the TV made (the pane menu's, a picked symbol, a layout): chart sync is
   * told, and the TV's desk keeps it (task 10).
   */
  markTvChange(): void
  /** Sync now: the TV's desk goes, and the page is built again over the web's setup. */
  syncNow(): Promise<void>
  /**
   * The Layout menu's Web layout: the web's arrangement with the TV's chart choices in it (task
   * 11b); only Sync now lets those go.
   */
  webLayout(): void | Promise<void>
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
