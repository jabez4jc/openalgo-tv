// Which rows a windowed list shows and mounts (Milestone 3, task 3c): the window moves the least
// that shows the focused row, and the rows shown plus one either side are mounted, so only they
// hold quotes.
import { centredFirstRow, firstShownAround, firstShownRow, mountedRows } from './rowWindow'

test('firstShownRow moves the window the least so the focused row is shown', () => {
  expect(firstShownRow(3, 0, 3, 84)).toBe(1)
  expect(firstShownRow(0, 2, 3, 84)).toBe(0)
  expect(firstShownRow(1, 0, 3, 2)).toBe(0)
  // a row already shown leaves the window where it is
  expect(firstShownRow(6, 5, 3, 84)).toBe(5)
  expect(firstShownRow(7, 5, 3, 84)).toBe(5)
  // and a window past the end comes back to the last full one
  expect(firstShownRow(83, 90, 3, 84)).toBe(81)
})

test('mountedRows is the rows shown and one either side, clamped, with to exclusive', () => {
  expect(mountedRows(0, 3, 84)).toEqual({ from: 0, to: 4 })
  expect(mountedRows(5, 3, 84)).toEqual({ from: 4, to: 9 })
  expect(mountedRows(81, 3, 84)).toEqual({ from: 80, to: 84 })
  // fewer rows than the window
  expect(mountedRows(0, 3, 2)).toEqual({ from: 0, to: 2 })
  expect(mountedRows(0, 3, 0)).toEqual({ from: 0, to: 0 })
})

test('centredFirstRow puts a row in the middle of the window, clamped to the list', () => {
  expect(centredFirstRow(10, 7, 22)).toBe(7)
  expect(centredFirstRow(1, 7, 22)).toBe(0)
  expect(centredFirstRow(21, 7, 22)).toBe(15)
  expect(centredFirstRow(3, 7, 5)).toBe(0)
})

test('firstShownAround shows a passive row next to the focused one, so the next focusable row is mounted (Milestone 3, task 8)', () => {
  // rows 0 to 21, row 11 passive (the spot's row), 7 shown
  const spot = (r: number) => r === 11
  // the focus on row 10 coming down from the top: row 11 is shown too, so row 12 is mounted
  expect(firstShownRow(10, 4, 7, 22)).toBe(4)
  expect(firstShownAround(10, 4, 7, 22, spot)).toBe(5)
  expect(mountedRows(5, 7, 22).to).toBeGreaterThan(12)
  // coming up to row 12: row 11 shown above it
  expect(firstShownAround(12, 12, 7, 22, spot)).toBe(11)
  // a row already shown with its passive neighbour leaves the window where it is
  expect(firstShownAround(10, 7, 7, 22, spot)).toBe(7)
  // no passive row beside it: as firstShownRow
  expect(firstShownAround(3, 0, 7, 22, spot)).toBe(firstShownRow(3, 0, 7, 22))
  // the ends of the list
  const heading = (r: number) => r === 0 || r === 9
  expect(firstShownAround(1, 0, 7, 12, heading)).toBe(0)
  expect(firstShownAround(8, 0, 7, 12, heading)).toBe(3)
  expect(firstShownAround(11, 3, 7, 12, heading)).toBe(5)
})
