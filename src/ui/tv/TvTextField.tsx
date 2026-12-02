import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  type TVRemoteEvent,
  useTVEventHandler,
  View,
} from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { focus, outline, spacing } from '../tokens'
import { Focusable } from './Focusable'

/**
 * A labelled single-line field, typed with the TV's on-screen keyboard: Select on it opens the
 * keyboard, whose Done key calls `onSubmit`. Nothing is corrected; `capitals` types in capitals
 * (a symbol). `onFocus` hears the focus arrive (a screen's hint line).
 *
 * `preferred` asks for the screen's first focus. A framed field's box takes it (see below). A plain
 * field passes it to its TextInput, which ignores it on Android TV: react-native-tvos 0.88.1
 * applies hasTVPreferredFocus only to a View (ReactViewManager), and the TextInput's manager has no
 * such prop. So a plain field gets a screen's first focus only as the first focusable of a screen
 * just shown (the server address, the symbol search), whatever `preferred` says.
 *
 * `framed` (task 11c) is for a field that must take the focus where it is not that, such as a
 * panel that replaces the focused one (the pane menu's Type to find): its box is a View that takes
 * the D-pad focus and, when `preferred`, the first focus (decided as the field is made: a flag
 * that turned true later would be a requestFocus on the TV). OK in the box gives the focus to the
 * TextInput inside it, which opens the TV keyboard; the D-pad focus alone never does, since the
 * focus engine stops at the box (its edge is nearer than the TextInput's, which no arrow reaches
 * from the box). At rest the ring's place is clear and a thin edge in the `outline` token lies
 * inside it, as a watchlist tile's does: it reads at 3 m on the card-coloured panels the box sits in
 * and is 3:1 against the focus ring, in both themes. While the box or its TextInput has the focus,
 * the edge gives way to the standard 3 dp focus ring and the box grows to 1.05, as every control
 * does (Focusable's `held` while the TextInput types): width, colour and size all change (design
 * 5.0 items 3 and 8; task 11c fix round 1, finding 1; Milestone 3, task 6b).
 * The keyboard's Done key submits and blurs (`blurAndSubmit`): the TV keyboard closes, and Android
 * gives the focus to the first focusable on screen (View.clearFocus), which is outside a panel such
 * as the pane menu. So Done also makes the box again (a new key) as the preferred view, which takes
 * the focus back as it is made (task 11c fix round 1, findings 2 and 3).
 * OK holds the ring and the grow across the hand-off: the box's blur comes before the TextInput's
 * focus, so the box would shrink and show its edge for a moment (final review (f)).
 *
 * `onTyping` tells the caller whether the TV keyboard is up: Down moves among its keys and Back
 * closes it, so the screen's hint says so (final review (g); task 9a). The TextInput's focus is not
 * the keyboard. On Android, Back hides the keyboard and leaves the focus in the TextInput: the
 * keyboard takes Back before the app sees it, and react-native-tvos 0.88.1's ReactEditText.onKeyUp
 * only flips a private flag, so no blur comes (the field keeps its ring, and Down then reaches the
 * rows below it). So the keyboard is up:
 * - from the TextInput's focus, for a framed field (OK in the box focuses it, which opens the
 *   keyboard; the D-pad never reaches it); and from OK's key up on a TextInput that has the focus,
 *   for either field (TextView.onKeyUp opens the keyboard after the key up has reached the app: a
 *   plain field's TextInput takes the D-pad focus with the keyboard down, and a framed one keeps the
 *   focus after Back); and from Keyboard's keyboardDidShow while the TextInput has the focus;
 * - until whichever comes first: the TextInput's blur, the keyboard's Done, Keyboard's
 *   keyboardDidHide, or a D-pad key or OK that reaches the app (useTVEventHandler), since the
 *   keyboard takes those itself while it is up. keyboardDidShow and keyboardDidHide come from the
 *   root view's IME insets (ReactRootView.checkForKeyboardEvents), and on the owner's TV they never
 *   come: its keyboard, Gboard for TV, floats over the app and leaves the insets at 0 (measured on
 *   build 08ffe70, task 9a's device facts). They stay as a harmless extra for a TV that sends them;
 *   the key is the mechanism. So after the Back that hides the keyboard, `onTyping` stays true until
 *   the next D-pad key or OK, and each caller's typing hint names both of Back's steps (the keyboard,
 *   then its panel, picker or screen), which is true meanwhile (task 9a fix round 1; design 5.0
 *   item 2). A media or channel key can pass the keyboard while it is up, so it says nothing.
 * The field hears the remote and the keyboard only while it is mounted, and a field that goes while
 * the keyboard is up says it is down.
 */
export function TvTextField({
  value,
  onChangeText,
  label,
  onSubmit,
  testID,
  preferred = false,
  capitals = false,
  framed = false,
  onFocus,
  onTyping,
}: {
  value: string
  onChangeText: (text: string) => void
  label: string
  onSubmit: () => void
  testID: string
  /**
   * Asks for the screen's first focus: a framed field's box takes it; a plain field's TextInput
   * cannot on Android TV (see above).
   */
  preferred?: boolean
  capitals?: boolean
  /** The box takes the focus, and OK in it types (task 11c). */
  framed?: boolean
  onFocus?: () => void
  /** The TV keyboard came up (true) or went down (false) over this field (see above). */
  onTyping?: (typing: boolean) => void
}) {
  const t = useTheme()
  /** The TextInput has the focus (the keyboard up or not): the field's ring. */
  const [focused, setFocused] = useState(false)
  const focusedRef = useRef(false)
  /** A framed field's box has the focus. */
  const [boxed, setBoxed] = useState(false)
  const [pref] = useState(preferred)
  /** A framed box made again by Done, as the preferred view, this many times. */
  const [again, setAgain] = useState(0)
  /** OK pressed in the box: the focus is on its way to the TextInput (the box blurs first). */
  const [handing, setHanding] = useState(false)
  const input = useRef<TextInputInstance>(null)
  const typed = useRef(onTyping)
  typed.current = onTyping
  /** The TV keyboard is up, as last told to `onTyping`. */
  const said = useRef(false)
  const sayTyping = useCallback((now: boolean) => {
    if (said.current === now) return
    said.current = now
    typed.current?.(now)
  }, [])
  const setFocus = (now: boolean) => {
    focusedRef.current = now
    setFocused(now)
  }
  // A D-pad key or OK that reaches the app: the keyboard is down, since it takes them while it is
  // up; OK's key up on the focused TextInput then raises it (see above).
  const onKey = useCallback(
    (e: TVRemoteEvent) => {
      if (!KEYBOARD_KEYS.has(e.eventType)) return
      const up = e.eventKeyAction !== undefined && Number(e.eventKeyAction) === 1
      if (up && OK_KEYS.has(e.eventType) && focusedRef.current) sayTyping(true)
      else sayTyping(false)
    },
    [sayTyping],
  )
  useTVEventHandler(onKey)
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      if (focusedRef.current) sayTyping(true)
    })
    const hidden = Keyboard.addListener('keyboardDidHide', () => sayTyping(false))
    return () => {
      shown.remove()
      hidden.remove()
      // a field that goes takes its keyboard with it
      sayTyping(false)
    }
  }, [sayTyping])
  // a hand-off the TextInput never took (the keyboard did not open) lets go of the hold
  useEffect(() => {
    if (!handing) return
    const t = setTimeout(() => setHanding(false), HAND_OFF_MS)
    return () => clearTimeout(t)
  }, [handing])
  const field = (
    <TextInput
      ref={input}
      testID={framed ? `${testID}-input` : testID}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      onSubmitEditing={() => {
        onSubmit()
        // Done closes the keyboard
        sayTyping(false)
        if (!framed) return
        // Done's blur reaches a TextInput that is made again with its box: it may never come
        setFocus(false)
        setAgain((n) => n + 1)
      }}
      submitBehavior={framed ? 'blurAndSubmit' : undefined}
      onFocus={() => {
        setFocus(true)
        if (framed) {
          // OK in the box: the focus has arrived, and the keyboard opens with it
          setHanding(false)
          sayTyping(true)
        }
        onFocus?.()
      }}
      onBlur={() => {
        setFocus(false)
        sayTyping(false)
      }}
      // a framed field's box is the preferred view; a plain field's TextInput ignores the flag on
      // Android TV (see above)
      hasTVPreferredFocus={framed ? undefined : preferred}
      autoCapitalize={capitals ? 'characters' : 'none'}
      autoCorrect={false}
      returnKeyType="done"
      placeholderTextColor={t.c.mutedForeground}
      style={
        framed
          ? [styles.typed, { color: t.c.foreground }]
          : [
              styles.input,
              {
                color: t.c.foreground,
                backgroundColor: t.c.card,
                borderColor: focused ? t.focus : t.c.border,
              },
            ]
      }
    />
  )
  return (
    <View>
      <Text variant="caption" tone="muted" style={styles.label}>
        {label}
      </Text>
      {framed ? (
        <Focusable
          key={again}
          testID={testID}
          // made again by Done: preferred as it is made, so it takes the focus back
          preferred={again > 0 || pref}
          // the TextInput has the focus (the keyboard up or not), or OK hands it the focus: the
          // field still has the focus, so the ring and the grow stay on the box
          held={focused || handing}
          onFocus={() => {
            setBoxed(true)
            setHanding(false)
            onFocus?.()
          }}
          onBlur={() => setBoxed(false)}
          onPress={() => {
            setHanding(true)
            input.current?.focus()
          }}
          style={{ backgroundColor: t.c.card }}
        >
          {boxed || focused || handing ? null : (
            <View
              testID={`${testID}-edge`}
              pointerEvents="none"
              style={[styles.edge, { borderColor: outline[t.scheme] }]}
            />
          )}
          {field}
        </Focusable>
      ) : (
        field
      )}
    </View>
  )
}

/** How long OK's hand-off holds the box's ring if the TextInput never takes the focus. */
const HAND_OFF_MS = 1000

/** OK, as the app hears it (a long press too). */
const OK_KEYS: ReadonlySet<string> = new Set(['select', 'longSelect'])
/** The keys the TV keyboard takes while it is up: the D-pad and OK, held or not. */
const KEYBOARD_KEYS: ReadonlySet<string> = new Set([
  ...OK_KEYS,
  'up',
  'down',
  'left',
  'right',
  'longUp',
  'longDown',
  'longLeft',
  'longRight',
])

const styles = StyleSheet.create({
  label: { marginBottom: spacing.xs },
  input: {
    borderWidth: focus.ringWidth,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 20,
  },
  /**
   * A framed box's edge at rest, inside the ring's place: thin, a third of the ring, in the
   * `outline` token, 3:1 against the card it sits on (WCAG 1.4.11) and against the focus ring that
   * replaces it (WCAG 2.4.13), in both themes (#737373: 3.78:1 on the dark card and 3.76:1 against
   * its focus #e5e5e5; 4.74:1 on white and 3.78:1 against its focus #171717).
   */
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1,
    borderRadius: 8 - focus.ringWidth,
  },
  // inside a framed field's box, whose edge is the ring
  typed: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 20,
  },
})
