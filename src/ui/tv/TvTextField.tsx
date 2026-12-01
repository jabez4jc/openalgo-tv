import { useRef, useState } from 'react'
import { StyleSheet, TextInput, type TextInputInstance, View } from 'react-native'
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
}) {
  const t = useTheme()
  /** The TextInput has the focus: what the remote does types. */
  const [typing, setTyping] = useState(false)
  /** A framed field's box has the focus. */
  const [boxed, setBoxed] = useState(false)
  const [pref] = useState(preferred)
  /** A framed box made again by Done, as the preferred view, this many times. */
  const [again, setAgain] = useState(0)
  const input = useRef<TextInputInstance>(null)
  const field = (
    <TextInput
      ref={input}
      testID={framed ? `${testID}-input` : testID}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      onSubmitEditing={
        framed
          ? () => {
              onSubmit()
              // Done's blur reaches a TextInput that is made again with its box: it may never come
              setTyping(false)
              setAgain((n) => n + 1)
            }
          : onSubmit
      }
      submitBehavior={framed ? 'blurAndSubmit' : undefined}
      onFocus={() => {
        setTyping(true)
        onFocus?.()
      }}
      onBlur={() => setTyping(false)}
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
                borderColor: typing ? t.focus : t.c.border,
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
          // typing, the field still has the focus: the ring and the grow stay on the box
          held={typing}
          onFocus={() => {
            setBoxed(true)
            onFocus?.()
          }}
          onBlur={() => setBoxed(false)}
          onPress={() => input.current?.focus()}
          style={{ backgroundColor: t.c.card }}
        >
          {boxed || typing ? null : (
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
