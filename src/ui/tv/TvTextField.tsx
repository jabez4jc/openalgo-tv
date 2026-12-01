import { useRef, useState } from 'react'
import { StyleSheet, TextInput, type TextInputInstance, View } from 'react-native'
import { Text } from '../Text'
import { type Theme, useTheme } from '../theme'
import { focus, spacing } from '../tokens'
import { Focusable } from './Focusable'

/**
 * A labelled single-line field, typed with the TV's on-screen keyboard: Select on it opens the
 * keyboard, whose Done key calls `onSubmit`. Nothing is corrected; `capitals` types in capitals
 * (a symbol). `onFocus` hears the focus arrive (a screen's hint line).
 *
 * `preferred` asks for the screen's first focus. On Android TV a TextInput ignores it:
 * react-native-tvos 0.88.1 applies hasTVPreferredFocus only to a View (ReactViewManager), and
 * the TextInput's manager has no such prop. A plain field gets a screen's first focus only as
 * the first focusable of a screen just shown (the server address, the symbol search).
 *
 * `framed` (task 11c) is for a field that must take the focus where it is not that, such as a
 * panel that replaces the focused one (the pane menu's Type to find): its box is a View that takes
 * the D-pad focus and, when `preferred`, the first focus (decided as the field is made: a flag
 * that turned true later would be a requestFocus on the TV). OK in the box gives the focus to the
 * TextInput inside it, which opens the TV keyboard; the D-pad focus alone never does, since the
 * focus engine stops at the box (its edge is nearer than the TextInput's, which no arrow reaches
 * from the box). The box's edge at rest (`restEdge`) reads at 3 m on the card-coloured panels it
 * sits in and is told from the focus ring, in both themes; it is the focus ring while the box or
 * the TextInput has the focus, and the box grows as it takes the focus, as every control does
 * (design 5.0 item 3, a large and unmistakable ring; task 11c fix round 1, finding 1).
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
  /** Takes the screen's first focus (see above for Android TV). */
  preferred?: boolean
  capitals?: boolean
  /** The box takes the focus, and OK in it types (task 11c). */
  framed?: boolean
  onFocus?: () => void
}) {
  const t = useTheme()
  /** The TextInput has the focus: what the remote does types. */
  const [typing, setTyping] = useState(false)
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
          restBorderColor={typing ? t.focus : restEdge(t)}
          onFocus={onFocus}
          onPress={() => input.current?.focus()}
          style={{ backgroundColor: t.c.card }}
        >
          {field}
        </Focusable>
      ) : (
        field
      )}
    </View>
  )
}

/**
 * A framed box's edge at rest: 3:1 against the card it sits on (WCAG 1.4.11) and against the focus
 * ring that replaces it (WCAG 2.4.13), in both themes. #737373 is both: dark's `ring` (3.78:1 on
 * card #171717, 3.76:1 against the focus #e5e5e5) and light's `mutedForeground` (4.74:1 on white,
 * 3.78:1 against the focus #171717). Dark's muted foreground (#a1a1a1) is 2.05:1 against its ring.
 */
function restEdge(t: Theme): string {
  return t.scheme === 'dark' ? t.c.ring : t.c.mutedForeground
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
  // inside a framed field's box, whose edge is the ring
  typed: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 20,
  },
})
