// What a row of words measures on the TV, for tests of a row that must fit (task 9b fix round 1).
// Jest lays nothing out, so a test that needs a row to fit measures it here: Roboto Regular's
// advance widths (Android's system font; Google Fonts' Roboto 2.001047, 2048 units per em) for the
// characters the chart's top bar shows, and the flexbox rule Yoga follows when a row overflows.
// The TV draws at font scale 1.0 on a 960 x 540 dp screen (design 5), so 20 sp is 20 dp.
// Milestone 3, task 4: `,`, `(`, `)`, `%`, `+` and `:` for the watchlist's prices, changes and
// times, from the same font file.

const CHARS = ' &-.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz…,()%+:'
const ADVANCE = [
  507, 1273, 565, 539, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1336, 1275, 1333,
  1343, 1164, 1132, 1395, 1460, 557, 1130, 1284, 1102, 1788, 1460, 1408, 1292, 1408, 1261, 1215,
  1222, 1328, 1303, 1817, 1284, 1230, 1226, 1114, 1149, 1072, 1155, 1085, 711, 1149, 1128, 497, 489,
  1038, 497, 1795, 1130, 1168, 1149, 1164, 693, 1056, 669, 1129, 992, 1539, 1015, 969, 1015, 1370,
  402, 700, 712, 1500, 1161, 496,
]
const UNITS_PER_EM = 2048

/** The width of a line in Roboto Regular at `size` dp. A character not in the table throws. */
export function textWidth(text: string, size: number): number {
  let units = 0
  for (const ch of text) {
    const at = CHARS.indexOf(ch)
    const advance = ADVANCE[at]
    if (at < 0 || advance === undefined) throw new Error(`textWidth: no width for ${ch}`)
    units += advance
  }
  return (units / UNITS_PER_EM) * size
}

/**
 * At most what a line measures in Roboto Regular at `size` dp, for a line with characters the table
 * has no width for (a hint's `·` and `/`, task 9a fix round 1): each of those counts as the table's
 * widest character, so a line this says fits does fit.
 */
export function textWidthAtMost(text: string, size: number): number {
  const widest = CHARS[ADVANCE.indexOf(Math.max(...ADVANCE))] ?? 'W'
  const known = [...text].map((ch) => (CHARS.includes(ch) ? ch : widest)).join('')
  return textWidth(known, size)
}

/** A box in a row: its width whole, its flexShrink, and the least width it is ever laid out at. */
export type FlexBox = { basis: number; shrink: number; min: number }

/**
 * The widths a row of boxes is laid out at in `room` (flexbox's resolve flexible lengths, shrinking,
 * as Yoga does it): when the row overflows, each box that can shrink gives up width in proportion to
 * its flexShrink times its width; one that would go below its least width stays at it, and the
 * others give up the rest. Boxes that cannot shrink keep their width, even past `room`.
 */
export function flexRow(boxes: readonly FlexBox[], room: number): number[] {
  const size = boxes.map((b) => b.basis)
  const frozen = boxes.map((b) => !(b.shrink > 0))
  for (;;) {
    const used = boxes.reduce((sum, b, i) => sum + (frozen[i] ? (size[i] ?? 0) : b.basis), 0)
    const free = room - used
    const scaled = boxes.reduce((sum, b, i) => sum + (frozen[i] ? 0 : b.shrink * b.basis), 0)
    if (free >= 0 || scaled === 0) {
      boxes.forEach((b, i) => {
        if (!frozen[i]) size[i] = b.basis
      })
      return size
    }
    let clamped = false
    boxes.forEach((b, i) => {
      if (frozen[i]) return
      const target = b.basis + (free * b.shrink * b.basis) / scaled
      size[i] = Math.max(target, b.min)
      if (target < b.min) {
        frozen[i] = true
        clamped = true
      }
    })
    if (!clamped) return size
  }
}
