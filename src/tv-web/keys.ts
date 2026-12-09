// The remote's keys on Tizen (Tizen plan T1, task 2): a DOM key event as the event react-native-tvos
// gives useTVEventHandler on Android, so the screens read the same `eventType` and `eventKeyAction`
// (0 a key down, again while held; 1 its key up). By keyCode: Samsung's `key` names vary
// (Play/Pause is 'XF86PlayBack' on the M70B). A keyboard's arrows, Enter, Page Up, Page Down and
// Escape do the same, for a browser.

export type TvEvent = { eventType: string; eventKeyAction: 0 | 1 }

const TYPES: Readonly<Record<number, string>> = {
  37: 'left',
  38: 'up',
  39: 'right',
  40: 'down',
  13: 'select',
  10252: 'playPause', // MediaPlayPause
  415: 'playPause', // MediaPlay
  19: 'playPause', // MediaPause
  427: 'channelUp',
  428: 'channelDown',
  33: 'channelUp', // a keyboard's Page Up
  34: 'channelDown', // and Page Down
  // Samsung's remote has no Menu key: Info stands in, a shortcut only (main design 5.0)
  457: 'menu',
}

/** Tizen's Back (10009), and a keyboard's Escape. */
const BACK = new Set([10009, 27])

type KeyLike = { type: string; keyCode: number }

/** The remote event for a key down or up; null for Back and any key the app does not read. */
export function tvEventOf(e: KeyLike): TvEvent | null {
  const action = e.type === 'keydown' ? 0 : e.type === 'keyup' ? 1 : null
  const eventType = TYPES[e.keyCode]
  return action === null || eventType === undefined ? null : { eventType, eventKeyAction: action }
}

/** A Back key down: what BackHandler answers. */
export const isBack = (e: KeyLike): boolean => e.type === 'keydown' && BACK.has(e.keyCode)

/** The keys a Tizen app gets only once it registers them (each reached the page in T0's probe). */
export const TIZEN_KEYS = [
  'MediaPlayPause',
  'MediaPlay',
  'MediaPause',
  'ChannelUp',
  'ChannelDown',
  'Info',
] as const

/** Registers TIZEN_KEYS with `input` (tizen.tvinputdevice); one the TV refuses is skipped. Returns
 *  the keys registered. */
export function registerKeys(input: { registerKey(name: string): void } | undefined): string[] {
  if (!input) return []
  return TIZEN_KEYS.filter((name) => {
    try {
      input.registerKey(name)
      return true
    } catch {
      return false
    }
  })
}
