// A study's own pane keeps a readable height in every cell the TV shows (Milestone 3, task 9c, from
// the owner's TV: GOLD's RSI 14 pane was about 12 CSS px in a 2 x 2 cell, its legend over its band
// labels). The rule is pure here; the grid page's tests (grid.test.ts) run it over real charts,
// whose own layout (openalgo-charts 2.7.5 chart-panes.ts) turns the weights into pane heights.
import {
  fitPanes,
  keepWebPanes,
  type PaneShape,
  paneShares,
  STUDY_PANE_MIN,
  TIME_AXIS,
} from './paneFit'

/** The chart in one 2 x 2 cell at 960 x 540: about 430 x 230, less the 24 px info line. */
const QUAD = 206
/** The chart in a 1 x 1 cell at 960 x 540, less the info line. */
const SINGLE = 516

const price = (weight = 1): PaneShape => ({ weight, collapsed: false, price: true })
const study = (weight: number, collapsed = false): PaneShape => ({
  weight,
  collapsed,
  price: false,
})

/** Each pane's plot height for these shapes, as the chart lays them out, and whether it is a strip. */
function plots(height: number, panes: readonly PaneShape[]) {
  const fit = fitPanes(height, panes)
  const shaped = panes.map((p, i) => ({
    weight: fit?.weights[i] ?? p.weight,
    collapsed: fit?.collapsed[i] ?? p.collapsed,
  }))
  const shares = paneShares(height, shaped, fit?.alone ? panes.findIndex((p) => p.price) : null)
  const last = shares.length - 1
  return {
    fit,
    shares,
    plot: shares.map((s, i) => (i === last ? s - TIME_AXIS : s)),
    folded: shaped.map((p) => p.collapsed),
  }
}

test('the least a study pane is given is 64 CSS px of plot: two of the price axis 32 px label slots', () => {
  expect(STUDY_PANE_MIN).toBe(64)
  expect(TIME_AXIS).toBe(22)
})

test("the owner's GOLD in a 2 x 2 cell: RSI 14 gets at least the minimum and the price pane keeps half", () => {
  // the web's RSI pane, a fifth of the price pane's height: about 12 px of plot in this cell
  const web = paneShares(QUAD, [price(), study(0.2)], null)
  expect((web[1] ?? 0) - TIME_AXIS).toBeLessThan(15)

  const { fit, shares, plot } = plots(QUAD, [price(), study(0.2)])
  expect(fit).not.toBeNull()
  expect(plot[1]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(shares[0]).toBeGreaterThanOrEqual(QUAD / 2)
  expect(fit?.collapsed).toEqual([false, false])
  expect(fit?.alone).toBe(false)
})

test("a 1 x 1 cell keeps the web's proportions when they already give each study its minimum", () => {
  expect(fitPanes(SINGLE, [price(), study(0.32)])).toBeNull()
  expect(fitPanes(SINGLE, [price(), study(0.32), study(0.32)])).toBeNull()
  // a price pane alone, or no room at all, is nothing to fit
  expect(fitPanes(QUAD, [price()])).toBeNull()
  expect(fitPanes(0, [price(), study(0.2)])).toBeNull()
})

test('the same desk in 1 x 1 when the web gave the study too little: the study gets its minimum, the price pane the rest', () => {
  const { fit, plot, shares } = plots(SINGLE, [price(), study(0.05)])
  expect(fit).not.toBeNull()
  expect(plot[1]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(plot[1]).toBeLessThan(STUDY_PANE_MIN + 4)
  expect(shares[0]).toBeGreaterThanOrEqual(SINGLE / 2)
})

test('a study the web made taller keeps its height while the price pane keeps half', () => {
  // the web's two study panes, one tall and one short: the short one is raised, the tall one keeps
  // what the web gave it as far as the price pane's half allows
  const { fit, plot, shares } = plots(320, [price(), study(0.6), study(0.1)])
  expect(fit?.collapsed).toEqual([false, false, false])
  expect(shares[0]).toBeGreaterThanOrEqual(160)
  expect(plot[1]).toBeGreaterThan(plot[2] ?? 0)
  expect(plot[1]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(plot[2]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
})

describe('too many study panes for the cell', () => {
  test('the farthest from the price pane fold to their one-line strip first; the nearest stays open', () => {
    const { fit, plot, shares, folded } = plots(300, [price(), study(0.2), study(0.2)])
    expect(fit?.alone).toBe(false)
    expect(folded).toEqual([false, false, true])
    expect(plot[1]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
    expect(shares[0]).toBeGreaterThanOrEqual(150)
  })

  test('in a 2 x 2 cell two study panes are both one-line strips, and the price pane keeps half', () => {
    const { fit, shares, folded } = plots(QUAD, [price(), study(0.2), study(0.2)])
    expect(fit?.alone).toBe(false)
    expect(folded).toEqual([false, true, true])
    expect(shares[0]).toBeGreaterThanOrEqual(QUAD / 2)
  })

  test('when even the strips would take the price pane under half, the cell shows the price pane alone', () => {
    const { fit, shares } = plots(QUAD, [price(), study(0.2), study(0.2), study(0.2)])
    expect(fit?.alone).toBe(true)
    expect(shares).toEqual([QUAD, 0, 0, 0])
  })

  test('a study pane the web folded stays folded and counts as a strip', () => {
    const { fit, folded, plot } = plots(300, [price(), study(0.2, true), study(0.2)])
    expect(fit?.alone).toBe(false)
    expect(folded).toEqual([false, true, false])
    expect(plot[2]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  })

  test('a study above the price pane: the farthest from the price pane folds first, then the lower of two as far', () => {
    const { folded, plot } = plots(300, [study(0.2), price(), study(0.2), study(0.2)])
    expect(folded).toEqual([false, false, true, true])
    expect(plot[0]).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  })
})

test("a snapshot keeps the web's weights and folds, never the TV's", () => {
  const workspace = {
    panes: [
      {
        id: 'p2',
        chart: {
          panes: [
            { weight: 120, priceScale: {} },
            { weight: 86, priceScale: {}, collapsed: true },
          ],
        },
      },
      { id: 'p3', chart: { panes: [{ weight: 1, priceScale: {} }] } },
    ],
  }
  keepWebPanes(
    workspace,
    new Map([
      [
        'p2',
        [
          { weight: 1, collapsed: false },
          { weight: 0.2, collapsed: false },
        ],
      ],
      ['p3', [null]],
    ]),
  )
  expect(workspace.panes[0]?.chart.panes).toEqual([
    { weight: 1, priceScale: {} },
    { weight: 0.2, priceScale: {} },
  ])
  expect(workspace.panes[1]?.chart.panes).toEqual([{ weight: 1, priceScale: {} }])
})
