// Which rows a windowed list shows and mounts (Milestone 3, task 3c). A list of rows longer than the
// screen shows `rowsShown` rows from `firstRow`; the rows shown and one either side are mounted, so
// the remote's Down from the last row shown reaches a real item, and only those rows hold quotes.

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)

/** The last first row that still fills the window (0 for a list no longer than it). */
const lastFirstRow = (rowsShown: number, rowCount: number) => Math.max(0, rowCount - rowsShown)

/** The first row to show so `focusRow` is shown, moving the window from `firstRow` the least. */
export function firstShownRow(
  focusRow: number,
  firstRow: number,
  rowsShown: number,
  rowCount: number,
): number {
  let first = firstRow
  if (focusRow < first) first = focusRow
  else if (focusRow >= first + rowsShown) first = focusRow - rowsShown + 1
  return clamp(first, 0, lastFirstRow(rowsShown, rowCount))
}

/** The rows to mount: those shown and one either side, within the list; `to` is exclusive. */
export function mountedRows(
  firstRow: number,
  rowsShown: number,
  rowCount: number,
): { from: number; to: number } {
  const from = clamp(firstRow - 1, 0, rowCount)
  const to = clamp(firstRow + rowsShown + 1, from, rowCount)
  return { from, to }
}

/** The first row that puts `row` in the middle of the window (a new list, a new expiry). */
export function centredFirstRow(row: number, rowsShown: number, rowCount: number): number {
  return clamp(row - Math.floor(rowsShown / 2), 0, lastFirstRow(rowsShown, rowCount))
}
