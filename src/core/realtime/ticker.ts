// One trailing ticker per screen (Milestone 3, task 4; TV design 5.2: "at most 4 updates a second
// per tile and for the panel"; carried from tasks 3a to 3c's review). A tile's own throttle keeps
// each tile to one render per window, but with a trailing timer per tile a screen of twelve ticking
// tiles still commits up to twelve times a window, which a 32-bit TV feels. Under a screen's ticker
// the tiles are told of their ticks together: what is asked within a window is told once, at its
// end, in one loop, which React renders as one commit; after a quiet window the first ask is told at
// the end of its task, so a tick store flush that tells several keys at once is one commit too. The
// window runs on a monotonic clock, so a wall clock set back (NTP) never holds it shut.

/** A clock the wall clock's corrections do not move, in ms. */
export const monotonicNow = (): number => performance.now()

export type QuoteTicker = {
  /**
   * Tells `notify` in this screen's next flush: at the end of this task after a quiet window, else
   * at the window's end. Asked again before then, it is told once.
   */
  schedule(notify: () => void): void
  /** `notify` waits no more (its hook let go of the quote). */
  cancel(notify: () => void): void
  /** The screen went: nothing waiting is told, and no timer stays. */
  dispose(): void
}

/** A ticker whose flushes are never closer than `everyMs`, on `now` (monotonic by default). */
export function createQuoteTicker(everyMs: number, now: () => number = monotonicNow): QuoteTicker {
  const pending = new Set<() => void>()
  let lastAt = Number.NEGATIVE_INFINITY
  let timer: ReturnType<typeof setTimeout> | null = null
  /** A flush at the end of this task is on its way. */
  let soon = false
  let gone = false

  const flush = () => {
    if (gone || pending.size === 0) return
    lastAt = now()
    const fns = Array.from(pending)
    pending.clear()
    for (const fn of fns) fn()
  }

  return {
    schedule(notify) {
      if (gone) return
      pending.add(notify)
      if (timer !== null || soon) return
      const wait = lastAt + everyMs - now()
      if (wait <= 0) {
        soon = true
        void Promise.resolve().then(() => {
          soon = false
          flush()
        })
        return
      }
      timer = setTimeout(() => {
        timer = null
        flush()
      }, wait)
    },
    cancel(notify) {
      pending.delete(notify)
      if (pending.size > 0 || timer === null) return
      clearTimeout(timer)
      timer = null
    },
    dispose() {
      gone = true
      pending.clear()
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}

/**
 * A screen's ticker, alive while the effect that owns it is set up: `dispose` ends the ticker it
 * holds, and `revive` (the setup) makes a new one in the same place, so the hooks that schedule on
 * it keep working after a cleanup and a setup again on the same screen (StrictMode, an Activity
 * hidden and shown). The watchlist's and the option chain's (final review: one per screen).
 */
export function createScreenTicker(everyMs: number): QuoteTicker & { revive(): void } {
  let inner = createQuoteTicker(everyMs)
  let gone = false
  return {
    schedule: (notify) => inner.schedule(notify),
    cancel: (notify) => inner.cancel(notify),
    dispose() {
      gone = true
      inner.dispose()
    },
    revive() {
      if (!gone) return
      gone = false
      inner = createQuoteTicker(everyMs)
    },
  }
}
