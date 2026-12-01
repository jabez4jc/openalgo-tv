import { useRef, useState } from 'react'
import { StyleSheet, TextInput, type TextInputInstance, View } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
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
 * from the box). The box's edge at rest is the muted foreground, which reads at 3 m on the card-
 * coloured panels it sits in, in both themes (design 5.0, as the colour swatches' outline, C7);
 * it is the focus ring while the box or the TextInput has the focus.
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
  const input = useRef<TextInputInstance>(null)
  const field = (
    <TextInput
      ref={input}
      testID={framed ? `${testID}-input` : testID}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      onSubmitEditing={onSubmit}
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
          testID={testID}
          preferred={pref}
          grow={false}
          restBorderColor={typing ? t.focus : t.c.mutedForeground}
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
