import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { spacing } from '../tokens'

/** A TV screen: the safe area (48 dp at the sides, 27 dp top and bottom) on the theme background. */
export function Screen({ children, title }: { children: ReactNode; title?: string }) {
  const { c } = useTheme()
  return (
    <View testID="screen" style={[styles.screen, { backgroundColor: c.background }]}>
      {title ? (
        <Text variant="heading" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.safeX, paddingVertical: spacing.safeY },
  title: { marginBottom: spacing.md },
})
