// A hand-windowed list for the TV (Milestone 3, task 3c; TV design 5.2: "the grid is virtualised;
// tiles re-render only when their own values change"). No FlashList: only the rows shown and one
// either side are mounted (mountedRows), each under its own key, so a row that stays mounted as the
// window moves is never rendered again by the move. Each row sits at its offset from `firstRow`
// inside a view that clips the rest away, inset so a focused item's grow (design 5.0: about 1.05)
// is never cut at the window's edge.
import { memo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { focus } from '../tokens'
import { mountedRows } from './rowWindow'

/** Half of what an item grows by when focused, rounded up (a hair of float error ignored). */
const halfGrow = (size: number) => Math.max(0, Math.ceil((size * (focus.scale - 1)) / 2 - 1e-9))

/** The clip view's inset: what a focused item of this size grows by on each side. */
export function windowInset(itemWidth: number, rowHeight: number): { x: number; y: number } {
  return { x: halfGrow(itemWidth), y: halfGrow(rowHeight) }
}

type Props = {
  testID: string
  rowCount: number
  rowsShown: number
  firstRow: number
  rowHeight: number
  /** The widest item in a row: the inset at the sides is half its grow. */
  itemWidth: number
  /** The space between two rows. */
  gap: number
  /** A row's React key: its content's identity, so a row stays mounted when rows move. */
  rowKey: (row: number) => string
  /** A row's content; called once when the row mounts, and again only when the function changes. */
  renderRow: (row: number) => ReactNode
}

/** A row's content, kept apart from its place so a move of the window does not render it again. */
const RowBody = memo(function RowBody(p: { row: number; renderRow: (row: number) => ReactNode }) {
  return p.renderRow(p.row)
})

export function WindowedRows({
  testID,
  rowCount,
  rowsShown,
  firstRow,
  rowHeight,
  itemWidth,
  gap,
  rowKey,
  renderRow,
}: Props) {
  const inset = windowInset(itemWidth, rowHeight)
  // A first row the list no longer reaches (a refresh shrank it before the caller moved its window)
  // is clamped, so the rows the list has are mounted, never none (Milestone 3, task 4).
  const first = Math.min(Math.max(firstRow, 0), Math.max(0, rowCount - rowsShown))
  const { from, to } = mountedRows(first, rowsShown, rowCount)
  const height = 2 * inset.y + rowsShown * rowHeight + Math.max(0, rowsShown - 1) * gap
  const rows: ReactNode[] = []
  for (let row = from; row < to; row++) {
    rows.push(
      <View
        key={rowKey(row)}
        testID={`${testID}-row-${row}`}
        style={[
          styles.row,
          {
            top: inset.y + (row - first) * (rowHeight + gap),
            left: inset.x,
            right: inset.x,
            height: rowHeight,
          },
        ]}
      >
        <RowBody row={row} renderRow={renderRow} />
      </View>,
    )
  }
  return (
    <View testID={testID} style={[styles.clip, { height }]}>
      {rows}
    </View>
  )
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', alignSelf: 'stretch' },
  row: { position: 'absolute' },
})
