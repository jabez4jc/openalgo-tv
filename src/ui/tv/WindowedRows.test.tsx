// A hand-windowed list for the TV (Milestone 3, task 3c; TV design 5.2: "the grid is virtualised"):
// only the rows shown and one either side are mounted, each under its own key, placed at its offset
// from the first row shown inside a clipped view inset so a focused item's grow is never cut.
import { render } from '@testing-library/react-native'
import { useEffect } from 'react'
import { StyleSheet, Text } from 'react-native'
import { focus } from '../tokens'
import { WindowedRows, windowInset } from './WindowedRows'

const ROW_H = 116
const ITEM_W = 180
const GAP = 8

/** A row that says when it mounts and unmounts. */
function Row({ i, log }: { i: number; log: string[] }) {
  useEffect(() => {
    log.push(`mount ${i}`)
    return () => {
      log.push(`unmount ${i}`)
    }
  }, [i, log])
  return <Text testID={`row-${i}`}>{`Row ${i}`}</Text>
}

function list(firstRow: number, renderRow: (i: number) => React.ReactNode) {
  return (
    <WindowedRows
      testID="rows"
      rowCount={84}
      rowsShown={3}
      firstRow={firstRow}
      rowHeight={ROW_H}
      itemWidth={ITEM_W}
      gap={GAP}
      rowKey={(i) => `r${i}`}
      renderRow={renderRow}
    />
  )
}

const shown = (r: Awaited<ReturnType<typeof render>>) =>
  Array.from({ length: 84 }, (_, i) => i).filter((i) => r.queryByTestId(`row-${i}`) !== null)

test('rowCount 84, rowsShown 3, firstRow 5: rows 4 to 8 are rendered and no other', async () => {
  const log: string[] = []
  const renderRow = jest.fn((i: number) => <Row i={i} log={log} />)
  const r = await render(list(5, renderRow))
  expect(shown(r)).toEqual([4, 5, 6, 7, 8])
  expect(renderRow.mock.calls.map((c) => c[0]).sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8])
})

test('moving firstRow from 5 to 6 unmounts row 4, mounts row 9, and keeps rows 5 to 8 mounted (renderRow is not called again for them)', async () => {
  const log: string[] = []
  const renderRow = jest.fn((i: number) => <Row i={i} log={log} />)
  const r = await render(list(5, renderRow))
  log.length = 0
  renderRow.mockClear()
  await r.rerender(list(6, renderRow))
  expect(shown(r)).toEqual([5, 6, 7, 8, 9])
  expect([...log].sort()).toEqual(['mount 9', 'unmount 4'])
  expect(renderRow.mock.calls.map((c) => c[0])).toEqual([9])
})

test('each row sits at its offset from firstRow, the shown ones inside the clip view', async () => {
  const r = await render(list(5, (i) => <Text testID={`row-${i}`}>{i}</Text>))
  const inset = windowInset(ITEM_W, ROW_H)
  const at = (i: number) => StyleSheet.flatten(r.getByTestId(`rows-row-${i}`).props.style)
  for (const i of [4, 5, 6, 7, 8]) {
    expect(at(i)).toMatchObject({
      position: 'absolute',
      top: inset.y + (i - 5) * (ROW_H + GAP),
      left: inset.x,
      right: inset.x,
      height: ROW_H,
    })
  }
  // the row above and the row below are mounted outside the clip, so they are cut away
  const clip = StyleSheet.flatten(r.getByTestId('rows').props.style)
  expect(at(4).top + ROW_H).toBeLessThanOrEqual(0)
  expect(at(8).top).toBeGreaterThanOrEqual(clip.height)
})

test('the clip view is inset by windowInset(180, 116), {x: 5, y: 3}', async () => {
  expect(windowInset(180, 116)).toEqual({ x: 5, y: 3 })
  const r = await render(list(5, (i) => <Text testID={`row-${i}`}>{i}</Text>))
  const clip = StyleSheet.flatten(r.getByTestId('rows').props.style)
  // three rows, two gaps between them, and the inset above and below
  expect(clip).toMatchObject({ overflow: 'hidden', height: 3 + 3 * ROW_H + 2 * GAP + 3 })
  const first = StyleSheet.flatten(r.getByTestId('rows-row-5').props.style)
  expect(first).toMatchObject({ top: 3, left: 5, right: 5 })
  // the focused item grows about its centre: the inset holds the grow on every side
  expect((ITEM_W * (focus.scale - 1)) / 2).toBeLessThanOrEqual(first.left)
  expect((ROW_H * (focus.scale - 1)) / 2).toBeLessThanOrEqual(first.top)
})

test('a stale firstRow past a list that shrank is clamped: the rows the list has are mounted at their places, never nothing (Milestone 3, task 4)', async () => {
  const show = (rowCount: number, firstRow: number) => (
    <WindowedRows
      testID="rows"
      rowCount={rowCount}
      rowsShown={3}
      firstRow={firstRow}
      rowHeight={ROW_H}
      itemWidth={ITEM_W}
      gap={GAP}
      rowKey={(i) => `r${i}`}
      renderRow={(i) => <Text testID={`row-${i}`}>{i}</Text>}
    />
  )
  const r = await render(show(84, 81))
  expect(shown(r)).toEqual([80, 81, 82, 83])
  // the list is refreshed to two rows before the caller moves its window
  await r.rerender(show(2, 81))
  expect(shown(r)).toEqual([0, 1])
  const inset = windowInset(ITEM_W, ROW_H)
  expect(StyleSheet.flatten(r.getByTestId('rows-row-0').props.style).top).toBe(inset.y)
  // a window past a longer list's end shows its last three rows
  await r.rerender(show(10, 9))
  expect(shown(r)).toEqual([6, 7, 8, 9])
  expect(StyleSheet.flatten(r.getByTestId('rows-row-7').props.style).top).toBe(inset.y)
  // a negative one is the top
  await r.rerender(show(10, -2))
  expect(shown(r)).toEqual([0, 1, 2, 3])
})

test('windowInset rounds up, and a whole number stays whole', () => {
  // 200 x 0.05 / 2 is 5 exactly, though 1.05 - 1 is a hair over 0.05 in floating point
  expect(windowInset(200, 120)).toEqual({ x: 5, y: 3 })
  expect(windowInset(201, 121)).toEqual({ x: 6, y: 4 })
  expect(windowInset(0, 0)).toEqual({ x: 0, y: 0 })
})
