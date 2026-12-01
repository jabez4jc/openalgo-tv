// A time as the screens show it ("Updated 10:42:13"): the IST wall clock, whatever the TV's time
// zone (the phone's option chain istTime, Milestone 3 task 3b).
import { istTime } from './clock'

test('istTime gives HH:MM:SS in IST', () => {
  expect(istTime(Date.UTC(2026, 11, 1, 5, 12, 13))).toBe('10:42:13')
})

test('istTime pads each part, and crosses IST midnight on the IST date', () => {
  // 2026-12-01 18:30:05 UTC is 00:00:05 IST on 2 December
  expect(istTime(Date.UTC(2026, 11, 1, 18, 30, 5))).toBe('00:00:05')
  expect(istTime(Date.UTC(2026, 11, 1, 3, 34, 9))).toBe('09:04:09')
})
