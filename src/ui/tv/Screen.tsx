import type { ReactNode } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { spacing } from '../tokens'

/** The TV's screen in dp (Android TV at 1080p, density 2; Tizen's TV size). */
const TV = { width: 960, height: 540 }

/**
 * A TV screen: the safe area (48 dp at the sides, 27 dp top and bottom) on the theme background.
 * `tvSize`: a screen laid out by arithmetic for 960 x 540 dp (the watchlist, the option chain)
 * keeps that design on a larger layout (Tizen's Monitor size, 1920 x 1080 at 1x), scaled to fill
 * it; at TV size it is drawn as is. `sides`: the padding at the sides, for a screen that keeps
 * less of the safe area (the option chain on Samsung at TV size).
 */
export function Screen({
  children,
  title,
  tvSize = false,
  sides = spacing.safeX,
}: {
  children: ReactNode
  title?: string
  tvSize?: boolean
  sides?: number
}) {
  const { c } = useTheme()
  const { width, height } = useWindowDimensions()
  const body = (
    <View
      testID="screen"
      style={[styles.screen, { backgroundColor: c.background, paddingHorizontal: sides }]}
    >
      {title ? (
        <Text variant="heading" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  )
  const scale = Math.min(width / TV.width, height / TV.height)
  if (!tvSize || scale <= 1) return body
  return (
    <View style={[styles.stage, { backgroundColor: c.background }]}>
      <View testID="screen-tv-size" style={[TV, { transform: [{ scale }] }]}>
        {body}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingVertical: spacing.safeY },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { marginBottom: spacing.md },
})
