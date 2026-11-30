// Native's projection against the real library (TV design 7, plan decision 4 and 7): what
// projectGrid hands the page is a workspace openalgo-charts reads, and once the page has filtered
// it, a real createChartGrid applies it, for each fixture: the shared example, which fits, and the
// 2x4 grid8, capped. Also: the page's own test helper builds the shared example exactly as
// projectGrid does, so grid.test.ts tests the page against what native sends. The "dom" project
// runs this (jsdom, built for web), the one place native code and the page meet.
import '~/dom/chart/tiers'
import { createChartGrid } from 'openalgo-charts/widget'
import { parseWorkspacePayload } from 'openalgo-charts/workspace'
import { projectGrid } from '~/core/chartsync/projectGrid'
import { type ChartSetup, ChartSetupSchema } from '~/core/chartsync/schemas'
import type { JSONValue } from '~/dom/bridge/protocol'
import { gridOptions } from '~/dom/chart/gridOptions'
import { filterWorkspace, NOTHING_REGISTERED } from '~/dom/chart/setup'
import { stubCanvas } from '~/dom/chart/testCanvas'
import { fixtureGridInit, fixtureProjection, INTERVALS } from '~/dom/chart/testSync'
import shared from '../fixtures/chartSync/state-reply.json'
import grid8 from '../fixtures/chartSync/state-reply-grid8.json'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const parse = (d: unknown): ChartSetup => ChartSetupSchema.parse(clone(d))
/** Through the bridge: what native posts is JSON. */
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** TV_MAX_PANES once the grid measures (Task 7); the page builds whatever native projects. */
const CAP = 4

let restoreCanvas: () => void
beforeAll(() => {
  restoreCanvas = stubCanvas()
  // a WebView has TextEncoder, which the workspace parser measures a document with; jsdom has none
  const g = globalThis as { TextEncoder?: unknown }
  g.TextEncoder ??= jest.requireActual<typeof import('node:util')>('node:util').TextEncoder
})
afterAll(() => restoreCanvas())

const FIXTURES = [
  ['the shared example', shared.data, 2],
  ['grid8', grid8.data, 4],
] as const

test.each(FIXTURES)(
  '`parseWorkspacePayload` accepts the projection of %s, and after `filterWorkspace` a real `createChartGrid` applies it',
  (_, data, panes) => {
    const doc = parse(data)
    const p = projectGrid(doc, CAP)
    expect(p.workspace).not.toBeNull()
    const payload = parseWorkspacePayload(wire(p.workspace))
    expect(payload.panes).toHaveLength(panes)

    const setup = {
      revision: doc.revision,
      epoch: 1,
      settings: null,
      customIds: doc.custom_ids as Record<string, string>,
      modules: { indicators: [], openscript: [] },
      customJs: false,
    }
    const filtered = filterWorkspace(wire(p.workspace), setup, NOTHING_REGISTERED, INTERVALS)
    expect(filtered.workspace).not.toBeNull()
    // what the web saves needs no link turned off: the projection's links are the grid's
    expect(filtered.workspace?.sync).toEqual(wire(p.workspace)?.sync)
    const container = document.createElement('div')
    document.body.append(container)
    const init = { ...fixtureGridInit(), workspace: wire(p.workspace) }
    const grid = createChartGrid(container, {
      ...gridOptions(init, { scheme: 'dark', feed: () => ({ getBars: async () => [] }) }),
      symbol: undefined,
    })
    try {
      const report = grid.applyWorkspace(filtered.workspace as never)
      expect(report).toEqual({ applied: true })
      expect(grid.cells().map((c) => c.id)).toEqual(payload.layout.slots.map((s) => s.paneId))
      expect(grid.active().id).toBe(payload.activePaneId)
      expect(grid.theme()).toBe('dark')
    } finally {
      grid.destroy()
      container.remove()
    }
  },
)

test("the page's test helper builds the shared example as projectGrid does", () => {
  const p = projectGrid(parse(shared.data), CAP)
  const mine = fixtureProjection()
  expect(wire(mine.workspace)).toEqual(wire(p.workspace))
  expect(mine.settings).toEqual(p.settings)
  expect(wire(mine.drawings)).toEqual(wire(p.drawings as unknown as JSONValue))
})
