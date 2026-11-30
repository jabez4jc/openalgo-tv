import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { buildTheme, resolveScheme, ThemeProvider, useTheme } from './theme'
import { tokens } from './tokens'

beforeEach(() => usePrefs.setState(PREFS_DEFAULTS))

function Probe() {
  const t = useTheme()
  return <Text testID="probe">{`${t.scheme} ${t.c.background} ${t.c.ring}`}</Text>
}

test('the TV is dark by default: the stored preference starts as dark, and the context default is dark', async () => {
  expect(PREFS_DEFAULTS.theme).toBe('dark')
  await render(<Probe />)
  expect(screen.getByTestId('probe').props.children).toMatch(/^dark /)
})

test('the preference resolves directly, with no system scheme', () => {
  expect(resolveScheme('dark')).toBe('dark')
  expect(resolveScheme('light')).toBe('light')
})

test('buildTheme carries the scheme palette and the trade colours (BUY green, SELL red)', () => {
  const t = buildTheme('dark')
  expect(t.c).toBe(tokens.dark)
  expect(t.trade.buy).toBe('#00a63e')
  expect(t.trade.sell).toBe('#e7000b')
})

test('ThemeProvider follows the preference', async () => {
  await render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  )
  expect(screen.getByTestId('probe').props.children).toBe(
    `dark ${tokens.dark.background} ${tokens.dark.ring}`,
  )
})
