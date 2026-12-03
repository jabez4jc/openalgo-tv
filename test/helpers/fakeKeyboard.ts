// The TV keyboard's events, as Keyboard sends them: ReactRootView's layout listener sends
// keyboardDidShow and keyboardDidHide from the root's IME insets (react-native-tvos 0.88.1,
// ReactRootView.checkForKeyboardEvents). The owner's TV never sends them (Gboard for TV floats over
// the app and leaves the insets at 0, task 9a's device facts); a case sends them by hand, or none.
import { Keyboard } from 'react-native'

export type KeyboardEventName = 'keyboardDidShow' | 'keyboardDidHide'

/** Keyboard's listeners, as the app adds them; `emit` sends one event to each. */
export function fakeKeyboard() {
  const listeners = new Map<string, Set<() => void>>()
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, cb) => {
    const set = listeners.get(name) ?? new Set<() => void>()
    listeners.set(name, set)
    const fn = () => (cb as (e: unknown) => void)({})
    set.add(fn)
    return { remove: () => set.delete(fn) } as unknown as ReturnType<typeof Keyboard.addListener>
  })
  return {
    emit(name: KeyboardEventName) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn()
    },
    /** The listeners held now for `name`. */
    count: (name: KeyboardEventName) => listeners.get(name)?.size ?? 0,
  }
}
