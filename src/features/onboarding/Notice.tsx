// A server-says screen at TV size: what the server said, what to do, and two buttons, Check again
// (first focus) and Change server. Shared by /device-off, /desktop-not-yet and /not-ready.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'

export function Notice({
  prefix,
  reason,
  fix,
  children,
  busy,
  error,
  checkLabel,
  backLabel,
  onCheck,
  onBack,
}: {
  /** The test id prefix: `<prefix>-reason`, `-fix`, `-check`, `-back`, `-error`. */
  prefix: string
  reason: string
  fix: string
  /** More lines between the fix and the buttons. */
  children?: ReactNode
  busy: boolean
  error: string | null
  checkLabel: string
  backLabel: string
  onCheck: () => void
  onBack: () => void
}) {
  const { c } = useTheme()
  return (
    <Screen>
      <Text testID={`${prefix}-reason`} variant="heading" accessibilityRole="header">
        {reason}
      </Text>
      <Text testID={`${prefix}-fix`} style={styles.line}>
        {fix}
      </Text>
      {children}
      {error ? (
        <Text
          testID={`${prefix}-error`}
          accessibilityRole="alert"
          style={[styles.line, { color: c.destructive }]}
        >
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Focusable testID={`${prefix}-check`} preferred onPress={onCheck}>
          <Text style={styles.button}>{busy ? 'Checking…' : checkLabel}</Text>
        </Focusable>
        <Focusable testID={`${prefix}-back`} onPress={onBack}>
          <Text style={styles.button}>{backLabel}</Text>
        </Focusable>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  line: { marginTop: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
})
