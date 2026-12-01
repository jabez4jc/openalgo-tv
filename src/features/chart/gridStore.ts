// What native knows of the grid page (TV design 6.2), from its events: each pane as the top bar
// and the pane menu name it, which pane is active or maximized, where the cells are, the catalog
// the menu offers, what was left out of the web's setup and the panes whose web chart settings
// were refused in part. Besides the events: the web layout the page was built from and the
// layout the TV picked over it (TV design 5.3), which lasts as long as the page. And `pick`, an
// instrument chosen elsewhere (search; watchlists in milestone 3) for the active pane. And the
// chart tools' grid lines (task 8): the TV's choice, kept on the TV for the profile and read again
// for each page, and whether the page's panes show any (its ready). And `asked`, the pane native
// asked the page to make active when its overlay took the focus, until the page says it is (task 8
// fix round 1): native knows where the focus is a bridge round trip before the page's `active`
// event does, and the focus goes back to that pane (`homePane`). One page at a time: a page that
// loads starts it over (`pick` and the grid lines choice aside, which outlive a page).
import { create } from 'zustand'
import type {
  Catalog,
  CellRect,
  DomEvent,
  Inst,
  PaneDropped,
  PaneInfo,
} from '~/dom/bridge/protocol'
import type { TvLayout, WebLayout } from './layouts'

export type GridState = {
  panes: Record<string, PaneInfo>
  /**
   * The grid's panes: in the order the page listed them at ready, then any it named after; once
   * the page lays out every cell (no pane maximized), the cells in reading order, and a pane a
   * layout change dropped is gone.
   */
  order: string[]
  active: string | null
  /** The pane native asked the page to make active, until the page says it is; else null. */
  asked: string | null
  maximized: string | null
  cells: CellRect[]
  viewport: { w: number; h: number } | null
  catalog: Catalog | null
  dropped: PaneDropped[]
  /** The panes whose web chart settings the page could not apply in full (ready). */
  settingsRefused: string[]
  /** The web layout this page was built from (its init); null before the init. */
  web: WebLayout | null
  /** The layout on screen: the web's, or the one the TV picked over it on this page. */
  tvLayout: TvLayout
  /** Some pane of this page showed grid lines at ready; null before ready. */
  linesShown: boolean | null
  pick: Inst | null
  /** The TV's grid lines for every pane; null: each pane keeps the web's. */
  gridLines: boolean | null
}

export type GridStore = GridState & {
  /** One event of the page on screen. */
  fromEvent(e: DomEvent): void
  setWeb(web: WebLayout): void
  setTvLayout(layout: TvLayout): void
  setPick(i: Inst | null): void
  setGridLines(on: boolean | null): void
  /** A pane's overlay took the focus: native asks the page to make it active. */
  ask(pane: string): void
}

/** A page that has said nothing yet: what a new page starts from. */
export const EMPTY_GRID: Omit<GridState, 'pick' | 'gridLines'> = {
  panes: {},
  order: [],
  active: null,
  asked: null,
  maximized: null,
  cells: [],
  viewport: null,
  catalog: null,
  dropped: [],
  settingsRefused: [],
  web: null,
  tvLayout: 'web',
  linesShown: null,
}

export const useGridStore = create<GridStore>()((set) => ({
  ...EMPTY_GRID,
  pick: null,
  gridLines: null,
  fromEvent(e) {
    switch (e.name) {
      case 'loaded':
        // a new grid on the page: nothing of the last one stands
        return set(EMPTY_GRID)
      case 'ready':
        return set({
          panes: Object.fromEntries(e.info.panes.map((p) => [p.id, p])),
          order: e.info.panes.map((p) => p.id),
          active: e.info.active,
          catalog: e.info.catalog,
          dropped: e.info.dropped,
          settingsRefused: e.info.settingsRefused ?? [],
          linesShown: e.info.gridLines ?? null,
        })
      case 'pane':
        return set((s) => ({
          panes: { ...s.panes, [e.pane.id]: e.pane },
          order: s.order.includes(e.pane.id) ? s.order : [...s.order, e.pane.id],
        }))
      case 'active':
        // the page's answer to native's ask; an answer to an older ask leaves the newer one standing
        return set((s) => ({ active: e.id, asked: s.asked === e.id ? null : s.asked }))
      case 'layout': {
        const shown = { cells: e.cells, maximized: e.maximized, viewport: e.viewport }
        // While a pane is maximized the page lists that cell alone: the grid's panes are as they were.
        if (e.maximized !== null) return set(shown)
        const ids = e.cells.map((c) => c.id)
        return set((s) => ({
          ...shown,
          order: ids,
          panes: Object.fromEntries(Object.entries(s.panes).filter(([id]) => ids.includes(id))),
          asked: s.asked !== null && ids.includes(s.asked) ? s.asked : null,
        }))
      }
      default:
        // snapshot, error and link change nothing shown here
        return
    }
  },
  setWeb: (web) => set({ web }),
  setTvLayout: (tvLayout) => set({ tvLayout }),
  setPick: (pick) => set({ pick }),
  setGridLines: (gridLines) => set({ gridLines }),
  ask: (asked) => set({ asked }),
}))

/**
 * The pane the focus goes back to (Up or Back from the chart tools, Back from the top bar): the
 * one native last asked for, else the page's active pane.
 */
export const homePane = (s: Pick<GridState, 'asked' | 'active'>): string | null =>
  s.asked ?? s.active

/** What the chart tools' Grid lines says: the TV's choice, else what the page shows, else on. */
export const gridLinesOn = (s: Pick<GridState, 'gridLines' | 'linesShown'>): boolean =>
  s.gridLines ?? s.linesShown ?? true

/** The pane the top bar names: the active one, else the first. */
export function activePane(s: Pick<GridState, 'panes' | 'order' | 'active'>): PaneInfo | null {
  const id = s.active ?? s.order[0]
  return id === undefined ? null : (s.panes[id] ?? null)
}
