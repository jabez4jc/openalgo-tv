import { Text as RNText, StyleSheet, type TextProps } from 'react-native'
import { useTheme } from './theme'
import { type as size } from './tokens'

export type TextVariant = 'title' | 'heading' | 'body' | 'caption' | 'code'
export type TextTone = 'default' | 'muted' | 'profit' | 'loss'

export function Text({
  variant = 'body',
  tone = 'default',
  style,
  ...rest
}: TextProps & { variant?: TextVariant; tone?: TextTone }) {
  const { c, trade } = useTheme()
  const color = {
    default: c.foreground,
    muted: c.mutedForeground,
    profit: trade.profit,
    loss: trade.loss,
  }[tone]
  return <RNText {...rest} style={[styles[variant], { color }, style]} />
}

const styles = StyleSheet.create({
  title: { fontSize: size.title, fontWeight: '700' },
  heading: { fontSize: size.heading, fontWeight: '600' },
  body: { fontSize: size.body },
  caption: { fontSize: size.caption },
  code: { fontSize: size.code, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 4 },
})
