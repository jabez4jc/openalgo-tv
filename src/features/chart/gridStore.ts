// What native knows of the grid page (TV design 6.2), from its events: each pane as the top bar
// and the pane menu name it, which pane is active or maximized, where the cells are, the catalog
// the menu offers, what was left out of the web's setup and the panes whose web chart settings
// were refused in part. Besides the events: the web layout the page was built from and the
// layout the TV picked over it (TV design 5.3; a page built from the TV's desk starts on the one
// kept, task 10). And `pick`, an
// instrument chosen elsewhere (search; watchlists in milestone 3) for the active pane. And the
// chart tools' grid lines (task 8): the TV's choice, kept on the TV for the profile and read again
// for each page, and whether the page's panes show any (its ready). And `asked`, the pane native
// asked the page to make active when its overlay took the focus, until the page says it is (task 8
// fix round 1): native knows where the focus is a bridge round trip before the page's `active`
// event does, and the focus goes back to that pane (`homePane`). And the intervals the pane menu
// offers (task 9a): the web's favourites first, then the server's list, as the page's init had
// them. One page at a time: a page that loads starts it over (`pick` and the grid lines choice
// aside, which outlive a page).
// Task 9b: `pick` names the pane the search was opened for (null: the active one), and the store
// keeps the page's latest error that named a pane (`paneError`), so a change the pane menu or a
// pick waits for knows when the page refused it, and the one line that says so (`said`).
// 0.1.1 (the owner's TV): with no TV choice the grid lines are the web's as the page's ready says
// them, which each pane a layout makes takes too; before ready nothing is known (`gridLinesOn`).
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
  /**
   * The panes the page's last layout made for native to fill (a TV layout, task 11b); null when its
   * last layout event named none.
   */
  fill: string[] | null
  catalog: Catalog | null
  dropped: PaneDropped[]
  /** The panes whose web chart settings the page could not apply in full (ready). */
  settingsRefused: string[]
  /** The web layout this page was built from (its init); null before the init. */
  web: WebLayout | null
  /** The layout on screen: the web's, or the one the TV picked over it on this page. */
  tvLayout: TvLayout
  /**
   * The grid lines this page shows, as its ready said them: the TV's choice, else the web's (some
   * pane shows them), which each pane a layout makes takes too (0.1.1); null before ready.
   */
  linesShown: boolean | null
  /** The intervals this page was built with (its init): the server's list, or its fallback. */
  intervals: string[]
  /** The web's interval favourites, from the projection this page was built from; [] for none. */
  favorites: string[]
  /** A symbol picked in the search for a pane (null: the active one), until the chart posts it. */
  pick: { inst: Inst; pane: string | null } | null
  /** The page's latest error that named a pane, counted (`n`), not a first load's; else null. */
  paneError: { pane: string; message: string; n: number } | null
  /** One line the screen shows for a moment (a change the page refused), counted; else null. */
  said: { line: string; n: number } | null
  /** The TV's grid lines for every pane; null: each pane keeps the web's. */
  gridLines: boolean | null
}

export type GridStore = GridState & {
  /** One event of the page on screen. */
  fromEvent(e: DomEvent): void
  setWeb(web: WebLayout): void
  /** The intervals the page's init carried, and the web's favourites. */
  setIntervals(intervals: readonly string[], favorites: readonly string[]): void
  setTvLayout(layout: TvLayout): void
  setPick(i: Inst | null, pane?: string | null): void
  /** The screen shows `line` for a moment (null: nothing). */
  say(line: string | null): void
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
  fill: null,
  catalog: null,
  dropped: [],
  settingsRefused: [],
  web: null,
  tvLayout: 'web',
  linesShown: null,
  intervals: [],
  favorites: [],
  paneError: null,
  said: null,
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
          // a page that does not say shows the library's own lines
          linesShown: e.info.gridLines ?? true,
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
        const shown = {
          cells: e.cells,
          maximized: e.maximized,
          viewport: e.viewport,
          fill: e.fill ?? null,
        }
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
      case 'error':
        if (e.pane === undefined || e.load === true) return
        return set((s) => ({
          paneError: { pane: e.pane as string, message: e.message, n: (s.paneError?.n ?? 0) + 1 },
        }))
      default:
        // snapshot and link change nothing shown here
        return
    }
  },
  setWeb: (web) => set({ web }),
  setIntervals: (intervals, favorites) =>
    set({ intervals: [...intervals], favorites: [...favorites] }),
  setTvLayout: (tvLayout) => set({ tvLayout }),
  setPick: (inst, pane = null) => set({ pick: inst === null ? null : { inst, pane } }),
  say: (line) => set((s) => ({ said: line === null ? null : { line, n: (s.said?.n ?? 0) + 1 } })),
  setGridLines: (gridLines) => set({ gridLines }),
  ask: (asked) => set({ asked }),
}))

/**
 * The pane the focus goes back to (Up or Back from the chart tools, Back from the top bar): the
 * one native last asked for, else the page's active pane.
 */
export const homePane = (s: Pick<GridState, 'asked' | 'active'>): string | null =>
  s.asked ?? s.active

/**
 * What the chart tools' Grid lines says: the TV's choice, else what the page shows (its ready),
 * else null: nothing is known yet, and the label claims no state (0.1.1: it said On while the chart
 * loaded over a web setup with none).
 */
export const gridLinesOn = (s: Pick<GridState, 'gridLines' | 'linesShown'>): boolean | null =>
  s.gridLines ?? s.linesShown

/**
 * The pane the top bar's buttons, the chart tools and a menu from the top bar act on: the home
 * pane (the one the focus was last on), else the first.
 */
export const targetPane = (s: Pick<GridState, 'asked' | 'active' | 'order'>): string | null =>
  homePane(s) ?? s.order[0] ?? null

/** The pane the notice names: the active one, else the first. */
export function activePane(s: Pick<GridState, 'panes' | 'order' | 'active'>): PaneInfo | null {
  const id = s.active ?? s.order[0]
  return id === undefined ? null : (s.panes[id] ?? null)
}
