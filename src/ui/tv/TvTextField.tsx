import { useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { focus, spacing } from '../tokens'

/**
 * A labelled single-line field for an address. Select on it opens the TV's on-screen keyboard;
 * its Done key calls `onSubmit`. Nothing is capitalised or corrected.
 */
export function TvTextField({
  value,
  onChangeText,
  label,
  onSubmit,
  testID,
  preferred = false,
}: {
  value: string
  onChangeText: (text: string) => void
  label: string
  onSubmit: () => void
  testID: string
  /** Takes the screen's first focus. */
  preferred?: boolean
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
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        hasTVPreferredFocus={preferred}
        autoCapitalize="none"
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
