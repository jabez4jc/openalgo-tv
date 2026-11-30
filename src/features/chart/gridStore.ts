// What native knows of the grid page (TV design 6.2), from its events: each pane as the top bar
// and the pane menu name it, which pane is active or maximized, where the cells are, the catalog
// the menu offers, what was left out of the web's setup and the panes whose web chart settings
// were refused in part. And `pick`, an instrument chosen elsewhere (search; watchlists in
// milestone 3) for the active pane. One page at a time: a page that loads starts it over (`pick`
// aside, which outlives a page).
import { create } from 'zustand'
import type {
  Catalog,
  CellRect,
  DomEvent,
  Inst,
  PaneDropped,
  PaneInfo,
} from '~/dom/bridge/protocol'

export type GridState = {
  panes: Record<string, PaneInfo>
  /** The panes in the order the page listed them at ready, then any it named after. */
  order: string[]
  active: string | null
  maximized: string | null
  cells: CellRect[]
  viewport: { w: number; h: number } | null
  catalog: Catalog | null
  dropped: PaneDropped[]
  /** The panes whose web chart settings the page could not apply in full (ready). */
  settingsRefused: string[]
  pick: Inst | null
}

export type GridStore = GridState & {
  /** One event of the page on screen. */
  fromEvent(e: DomEvent): void
  setPick(i: Inst | null): void
}

/** A page that has said nothing yet: what a new page starts from. */
export const EMPTY_GRID: Omit<GridState, 'pick'> = {
  panes: {},
  order: [],
  active: null,
  maximized: null,
  cells: [],
  viewport: null,
  catalog: null,
  dropped: [],
  settingsRefused: [],
}

export const useGridStore = create<GridStore>()((set) => ({
  ...EMPTY_GRID,
  pick: null,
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
        })
      case 'pane':
        return set((s) => ({
          panes: { ...s.panes, [e.pane.id]: e.pane },
          order: s.order.includes(e.pane.id) ? s.order : [...s.order, e.pane.id],
        }))
      case 'active':
        return set({ active: e.id })
      case 'layout':
        return set({ cells: e.cells, maximized: e.maximized, viewport: e.viewport })
      default:
        // snapshot, error and link change nothing shown here
        return
    }
  },
  setPick: (pick) => set({ pick }),
}))

/** The pane the top bar names: the active one, else the first. */
export function activePane(s: Pick<GridState, 'panes' | 'order' | 'active'>): PaneInfo | null {
  const id = s.active ?? s.order[0]
  return id === undefined ? null : (s.panes[id] ?? null)
}
