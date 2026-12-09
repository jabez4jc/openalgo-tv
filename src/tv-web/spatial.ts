// The focus engine on Tizen (Tizen plan T1, task 3): where a direction key moves the focus, as
// Android's focus engine and react-native-tvos's focus guides decide it on Android TV, so the
// screens behave the same. Pure: the TV layer reads the boxes and guides off the page.
//
// - A box's own next focus (`nextFocus*`) wins; a box that names itself keeps the focus.
// - Otherwise geometry, as AOSP's FocusFinder: candidates beyond the source's edge in that
//   direction; one in the source's beam beats one off it; then the least 13 x major^2 + minor^2.
// - A focus guide (destinations or autoFocus) the focus is outside of is one target: its rectangle
//   stands for everything in it. Entering it goes to its first destination, else (autoFocus) the
//   box last focused in it, else its first box (Down, Right) or its last (Up, Left), as Android's
//   ViewGroup asks its children.
// - A guide with trapFocus* that holds the focus keeps it when the next focus that way is outside.

export type Dir = 'up' | 'down' | 'left' | 'right'
export type Rect = { left: number; top: number; right: number; bottom: number }

export type Box = {
  id: string
  rect: Rect
  /** The guides the box is in, the nearest first. */
  guides: readonly string[]
  /** `nextFocus*`: a box's or a guide's id. */
  next?: Partial<Record<Dir, string>>
}

export type Guide = {
  id: string
  rect: Rect
  /** The guides the guide is in, the nearest first. */
  guides: readonly string[]
  /** Boxes' or guides' ids, in order. */
  destinations: readonly string[]
  autoFocus: boolean
  trap: Partial<Record<Dir, boolean>>
  /** The box last focused in it (autoFocus). */
  lastFocused?: string | null
}

type Target = { id: string; rect: Rect; guide: Guide | null; within: readonly string[] }

const isCandidate = (d: Dir, s: Rect, r: Rect): boolean => {
  switch (d) {
    case 'left':
      return (s.right > r.right || s.left >= r.right) && s.left > r.left
    case 'right':
      return (s.left < r.left || s.right <= r.left) && s.right < r.right
    case 'up':
      return (s.bottom > r.bottom || s.top >= r.bottom) && s.top > r.top
    case 'down':
      return (s.top < r.top || s.bottom <= r.top) && s.bottom < r.bottom
  }
}

const horizontal = (d: Dir) => d === 'left' || d === 'right'

const beamsOverlap = (d: Dir, s: Rect, r: Rect): boolean =>
  horizontal(d) ? r.bottom > s.top && r.top < s.bottom : r.right > s.left && r.left < s.right

const isToDirectionOf = (d: Dir, s: Rect, r: Rect): boolean => {
  switch (d) {
    case 'left':
      return s.left >= r.right
    case 'right':
      return s.right <= r.left
    case 'up':
      return s.top >= r.bottom
    case 'down':
      return s.bottom <= r.top
  }
}

const majorRaw = (d: Dir, s: Rect, r: Rect): number => {
  switch (d) {
    case 'left':
      return s.left - r.right
    case 'right':
      return r.left - s.right
    case 'up':
      return s.top - r.bottom
    case 'down':
      return r.top - s.bottom
  }
}

const majorToFarEdge = (d: Dir, s: Rect, r: Rect): number => {
  switch (d) {
    case 'left':
      return Math.max(1, s.left - r.left)
    case 'right':
      return Math.max(1, r.right - s.right)
    case 'up':
      return Math.max(1, s.top - r.top)
    case 'down':
      return Math.max(1, r.bottom - s.bottom)
  }
}

const major = (d: Dir, s: Rect, r: Rect) => Math.max(0, majorRaw(d, s, r))

const minor = (d: Dir, s: Rect, r: Rect): number =>
  horizontal(d)
    ? Math.abs((s.top + s.bottom) / 2 - (r.top + r.bottom) / 2)
    : Math.abs((s.left + s.right) / 2 - (r.left + r.right) / 2)

const weighted = (d: Dir, s: Rect, r: Rect) => {
  const a = major(d, s, r)
  const b = minor(d, s, r)
  return 13 * a * a + b * b
}

/** FocusFinder.beamBeats: r1 in the source's beam and r2 not, unless r2 lies nearer that way. */
function beamBeats(d: Dir, s: Rect, r1: Rect, r2: Rect): boolean {
  const in1 = beamsOverlap(d, s, r1)
  const in2 = beamsOverlap(d, s, r2)
  if (in2 || !in1) return false
  if (!isToDirectionOf(d, s, r2)) return true
  if (horizontal(d)) return true
  return major(d, s, r1) < majorToFarEdge(d, s, r2)
}

/** FocusFinder.isBetterCandidate. */
function isBetter(d: Dir, s: Rect, r1: Rect, r2: Rect): boolean {
  if (!isCandidate(d, s, r1)) return false
  if (!isCandidate(d, s, r2)) return true
  if (beamBeats(d, s, r1, r2)) return true
  if (beamBeats(d, s, r2, r1)) return false
  return weighted(d, s, r1) < weighted(d, s, r2)
}

const isFocusGuide = (g: Guide) => g.destinations.length > 0 || g.autoFocus

/**
 * The next focus from box `from` toward `dir`: a box's id, `from` itself when it names itself, or
 * null when the focus stays (nothing that way, or a trap).
 */
export function nextFocus(
  boxes: readonly Box[],
  guides: readonly Guide[],
  from: string,
  dir: Dir,
): string | null {
  const boxById = new Map(boxes.map((b) => [b.id, b]))
  const guideById = new Map(guides.map((g) => [g.id, g]))
  const source = boxById.get(from)
  if (source === undefined) return null

  /** The box a guide gives the focus to as it is entered. */
  function enter(g: Guide, seen: Set<string>): string | null {
    if (seen.has(g.id)) return null
    seen.add(g.id)
    for (const d of g.destinations) {
      if (boxById.has(d)) return d
      const inner = guideById.get(d)
      const got = inner === undefined ? null : enter(inner, seen)
      if (got !== null) return got
    }
    const inside = boxes.filter((b) => b.guides.includes(g.id))
    const last = g.lastFocused
    if (g.autoFocus && last && inside.some((b) => b.id === last)) return last
    const first = dir === 'down' || dir === 'right' ? inside[0] : inside[inside.length - 1]
    return first?.id ?? null
  }

  const named = source.next?.[dir]
  if (named !== undefined) {
    if (boxById.has(named)) return named
    const g = guideById.get(named)
    const got = g === undefined ? null : enter(g, new Set())
    if (got !== null) return got
  }

  /** The outermost focus guide in `within` that the source is outside of: it stands for them. */
  const closedBy = (within: readonly string[]): Guide | null => {
    let found: Guide | null = null
    for (const id of within) {
      const g = guideById.get(id)
      if (g && isFocusGuide(g) && !source.guides.includes(id)) found = g
    }
    return found
  }

  const targets = new Map<string, Target>()
  const addGuide = (g: Guide) =>
    targets.set(g.id, { id: g.id, rect: g.rect, guide: g, within: g.guides })
  for (const b of boxes) {
    if (b.id === from) continue
    const closed = closedBy(b.guides)
    if (closed) addGuide(closed)
    else targets.set(b.id, { id: b.id, rect: b.rect, guide: null, within: b.guides })
  }
  for (const g of guides) {
    if (!isFocusGuide(g) || source.guides.includes(g.id)) continue
    addGuide(closedBy(g.guides) ?? g)
  }

  let best: Target | null = null
  for (const t of targets.values()) {
    if (
      best === null
        ? isCandidate(dir, source.rect, t.rect)
        : isBetter(dir, source.rect, t.rect, best.rect)
    )
      best = t
  }

  for (const id of source.guides) {
    const trap = guideById.get(id)
    if (!trap?.trap[dir]) continue
    if (best === null || (best.id !== id && !best.within.includes(id))) return null
  }
  if (best === null) return null
  return best.guide === null ? best.id : enter(best.guide, new Set())
}
