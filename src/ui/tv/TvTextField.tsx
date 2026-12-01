import { useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { focus, spacing } from '../tokens'

/**
 * A labelled single-line field for an address. Select on it opens the TV's on-screen keyboard;
 * its Done key calls `onSubmit`. Nothing is corrected; `capitals` types in capitals (a symbol).
 * `onFocus` hears the focus arrive (a screen's hint line).
 */
export function TvTextField({
  value,
  onChangeText,
  label,
  onSubmit,
  testID,
  preferred = false,
  capitals = false,
  onFocus,
}: {
  value: string
  onChangeText: (text: string) => void
  label: string
  onSubmit: () => void
  testID: string
  /** Takes the screen's first focus. */
  preferred?: boolean
  capitals?: boolean
  onFocus?: () => void
}) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <View>
      <Text variant="caption" tone="muted" style={styles.label}>
        {label}
      </Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        onFocus={() => {
          setFocused(true)
          onFocus?.()
        }}
        onBlur={() => setFocused(false)}
        hasTVPreferredFocus={preferred}
        autoCapitalize={capitals ? 'characters' : 'none'}
        autoCorrect={false}
        returnKeyType="done"
        placeholderTextColor={t.c.mutedForeground}
        style={[
          styles.input,
          {
            color: t.c.foreground,
            backgroundColor: t.c.card,
            borderColor: focused ? t.focus : t.c.border,
          },
        ]}
      />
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
})
