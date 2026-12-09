// The signed-in screens' words. The sign-out sentences are the phone's, with "phone" -> "TV"
// (ruling R3: the TV signs out locally and says so when the server could not be told). Task 10
// (ruling M2-R18): Settings says where the chart's setup comes from and when it synced, or what
// the TV's own changes were made over, with Sync now and what the TV leaves out; and its hint line.
import { istClock, istDate } from '~/core/realtime/marketHours'
import { quoted } from './quote'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '4:42 pm' in IST. */
function clock(ms: number): string {
  const { hh, mm } = istClock(ms)
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return `${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`
}

/** '28 Nov at 4:42 pm' in IST, or the time alone on `now`'s IST day. */
function when(ms: number, now: number): string {
  const day = istDate(ms)
  if (day === istDate(now)) return clock(ms)
  const [, m, d] = day.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? '?'} at ${clock(ms)}`
}

export const SETTINGS_COPY = {
  title: 'Settings',
  server: 'Server address',
  openalgo: 'OpenAlgo version',
  app: 'App version',
  theme: 'Theme',
  /** Tizen only: the layout's size (src/ui/tv/screenSize.web.ts). */
  screen: 'Screen size',
  screenSizes: { tv: 'TV', monitor: 'Monitor' },
  unknown: 'Unknown',
  /** The server is being asked for its version, and none was kept (task 11a). */
  checking: 'Checking…',
  signOut: 'Sign out',
  confirm: 'Sign out of OpenAlgo on this TV?',
  cancel: 'Cancel',
  signingOut: 'Signing out…',
  failed: 'Could not sign out. Try again.',
  revokeFailed: (name: string) =>
    `Could not reach OpenAlgo to sign this TV out there. It will be signed out on this TV only; remove ${quoted(name)} on the OpenAlgo web's Connected devices page.`,
  continue: 'Continue',
  chartSetup: 'Chart setup',
  syncNow: 'Sync now',
  syncing: 'Syncing…',
  /** When the server last answered with the setup the TV has. */
  syncedAt: (at: number, now: number) =>
    istDate(at) === istDate(now) ? `Synced at ${clock(at)}` : `Synced on ${when(at, now)}`,
  /** The TV shows its own changes, made over the web's setup it had at `at`. */
  tvChanges: (at: number | null, now: number) =>
    at === null
      ? 'Changes made on this TV'
      : `Changes made on this TV, based on OpenAlgo web's setup of ${when(at, now)}`,
  leftOut: 'Left out on this TV',
  /** A study left out, on the chart that has it. */
  droppedOn: (line: string, chart: string) => `${line} on ${chart}`,
  /** The phone's sheet sentence for the drawings the server did not send. */
  leftOnWeb: (n: number) =>
    `Drawings on ${n} ${n === 1 ? 'instrument' : 'instruments'} stayed on OpenAlgo web.`,
} as const

/** Settings' hint line, true for where the focus is (design 5.0 item 2). */
export const SETTINGS_HINT = {
  theme: 'OK: switch theme · Down: move · Back: return to chart',
  screen: 'OK: switch screen size, the app restarts · Up/Down: move · Back: return to chart',
  syncNow: 'OK: sync now · Up/Down: move · Back: return to chart',
  syncing: 'Syncing with OpenAlgo web · Up/Down: move · Back: return to chart',
  signOut: 'OK: sign out · Up: move · Back: return to chart',
  cancel: 'OK: stay signed in · Right: sign out · Back: stay signed in',
  confirm: 'OK: sign out of this TV · Left: stay signed in · Back: stay signed in',
  continue: 'OK: continue · Back: continue',
  /**
   * The sign-out confirm shows: Back cancels it wherever the focus is, so every hint says it keeps
   * the TV signed in (final review).
   */
  themeConfirming: 'OK: switch theme · Down: move · Back: stay signed in',
  screenConfirming:
    'OK: switch screen size, the app restarts · Up/Down: move · Back: stay signed in',
  syncNowConfirming: 'OK: sync now · Up/Down: move · Back: stay signed in',
  syncingConfirming: 'Syncing with OpenAlgo web · Up/Down: move · Back: stay signed in',
} as const

/**
 * The hint while the sign-out runs (final review): no key does anything until it is done (Back
 * waits for it, a few seconds at most), so its result always shows, the server step or the
 * notice naming the device to remove on the web.
 */
export const SETTINGS_SIGNING_OUT = 'Signing out of this TV\u2026'
