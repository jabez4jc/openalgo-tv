// The TV's desk on the TV (task 10; the chart screen's features/chart/tvDesk.ts keeps it): one
// queue for every read, write and delete of it, so they land in the order they were asked for,
// and the end of a sign-in (chart sync's `forget`: Settings' sign-out, a sign-in the server ended,
// a cold start with no stored tokens) lets it go for good on that sign-in's storage. The delete
// lands after any save already asked for, and no save keeps it again there, whatever the chart,
// still mounted for a moment, sends (M2 final review). The next sign-in builds new services, with
// a storage of its own.
import type { ProfileStorage } from '~/core/config/storage'
import { TV_DESK_NAME } from './contract'

let tail: Promise<unknown> = Promise.resolve()

/** Runs `fn` after every desk read, write and delete asked for before it. */
export function deskInOrder<T>(fn: () => Promise<T>): Promise<T> {
  const next = tail.then(fn, fn)
  tail = next.catch(() => {})
  return next
}

/** The storages whose sign-in has ended: no desk is kept on them again. */
const ended = new WeakSet<object>()

/** Whether this storage's sign-in has ended: a desk save there keeps nothing. */
export function deskEnded(storage: object): boolean {
  return ended.has(storage)
}

/**
 * The sign-in on this storage has ended: its desk goes, in the desk's order, and none is kept on
 * it again. Rejects when the store cannot delete it.
 */
export function forgetDesk(storage: Pick<ProfileStorage, 'del'>): Promise<void> {
  ended.add(storage)
  return deskInOrder(() => storage.del(TV_DESK_NAME))
}
