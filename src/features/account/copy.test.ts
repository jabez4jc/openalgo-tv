// Settings' words for the chart's setup (task 10, ruling M2-R18): when the TV last synced it, or
// what the TV's own changes were made over, in IST, the day said only when it is not today.
import { SETTINGS_COPY } from './copy'

/** Tuesday 1 December 2026, 09:30 IST. */
const NOW = Date.UTC(2026, 11, 1, 4, 0)
const EARLIER_TODAY = Date.UTC(2026, 11, 1, 3, 59)
const BEFORE = Date.UTC(2026, 10, 28, 11, 12)

test('Synced at: the time today, or the day and time before', () => {
  expect(SETTINGS_COPY.syncedAt(EARLIER_TODAY, NOW)).toBe('Synced at 9:29 am')
  expect(SETTINGS_COPY.syncedAt(BEFORE, NOW)).toBe('Synced on 28 Nov at 4:42 pm')
  // just after midnight IST is another day
  expect(SETTINGS_COPY.syncedAt(Date.UTC(2026, 10, 30, 18, 29), NOW)).toBe(
    'Synced on 30 Nov at 11:59 pm',
  )
  expect(SETTINGS_COPY.syncedAt(Date.UTC(2026, 10, 30, 18, 30), NOW)).toBe('Synced at 12:00 am')
})

test("the TV's changes: what OpenAlgo web's setup they were made over was, as of when", () => {
  expect(SETTINGS_COPY.tvChanges(EARLIER_TODAY, NOW)).toBe(
    "Changes made on this TV, based on OpenAlgo web's setup of 9:29 am",
  )
  expect(SETTINGS_COPY.tvChanges(BEFORE, NOW)).toBe(
    "Changes made on this TV, based on OpenAlgo web's setup of 28 Nov at 4:42 pm",
  )
  expect(SETTINGS_COPY.tvChanges(null, NOW)).toBe('Changes made on this TV')
})
