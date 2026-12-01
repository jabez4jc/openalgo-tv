// A button on the TV (design 5.0, "beautiful, and even kids can handle it"): before it has the
// focus it already looks like something to press, a rounded pill with a soft fill and edge from
// the theme, its words readable in light and dark; focused, the large ring and the gentle grow.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Animated, StyleSheet } from 'react-native'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '../theme'
import { densePill, spacing, tokens, type } from '../tokens'
import { TvButton } from './TvButton'

const flat = (el: { props: { style?: unknown } }) =>
  StyleSheet.flatten(el.props.style as never) as Record<string, unknown>

beforeEach(() => usePrefs.setState(PREFS_DEFAULTS))
afterEach(() => jest.restoreAllMocks())

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe.each(['dark', 'light'] as const)('%s', (scheme) => {
  const c = tokens[scheme]
  beforeEach(() => usePrefs.setState({ ...PREFS_DEFAULTS, theme: scheme }))
  const show = () =>
    render(
      <ThemeProvider>
        <TvButton testID="b" label="Zoom in" onPress={() => {}} />
      </ThemeProvider>,
    )

  test('at rest: a rounded pill with a soft fill and edge, its words readable', async () => {
    await show()
    const pill = flat(screen.getByTestId('b'))
    expect(pill).toMatchObject({
      borderRadius: 999,
      backgroundColor: c.secondary,
      borderWidth: 3,
      borderColor: c.border,
    })
    expect(pill.transform).toEqual([{ scale: 1 }])
    const text = flat(screen.getByText('Zoom in'))
    expect(text.color).toBe(c.secondaryForeground)
    // the words on the fill read from 3 m (WCAG AA for body text is 4.5)
    expect(contrast(text.color as string, c.secondary)).toBeGreaterThan(7)
  })

  test('focused: the large ring in the focus colour and the gentle grow to 1.05 over 150 ms', async () => {
    const timing = jest.spyOn(Animated, 'timing')
    await show()
    await fireEvent(screen.getByTestId('b'), 'focus')
    const pill = flat(screen.getByTestId('b'))
    expect(pill).toMatchObject({
      borderRadius: 999,
      backgroundColor: c.secondary,
      borderWidth: 3,
      borderColor: c.primary,
    })
    expect(timing.mock.calls.map(([, o]) => [o.toValue, o.duration])).toEqual([[1.05, 150]])
    await fireEvent(screen.getByTestId('b'), 'blur')
    expect(flat(screen.getByTestId('b')).borderColor).toBe(c.border)
  })
})

test('it passes on what a focus target needs: preferred, onFocus, Select, the view Up goes to', async () => {
  const onPress = jest.fn()
  const onFocus = jest.fn()
  await render(
    <TvButton
      testID="b"
      label="Layout"
      preferred
      nextFocusUp={7}
      onFocus={onFocus}
      onPress={onPress}
    />,
  )
  const b = screen.getByTestId('b')
  expect(b.props.hasTVPreferredFocus).toBe(true)
  expect(b.props.nextFocusUp).toBe(7)
  await fireEvent(b, 'focus')
  await fireEvent.press(b)
  expect(onFocus).toHaveBeenCalledTimes(1)
  expect(onPress).toHaveBeenCalledTimes(1)
})

test('disabled (task 9a): dimmed, does nothing, and the focus engine passes it by; never preferred', async () => {
  const onPress = jest.fn()
  await render(<TvButton testID="b" label="Interval" preferred disabled onPress={onPress} />)
  const b = screen.getByTestId('b')
  expect(b.props.focusable).toBe(false)
  expect(b.props.hasTVPreferredFocus).toBe(false)
  expect(flat(b).opacity).toBeLessThan(1)
  await fireEvent.press(b)
  expect(onPress).not.toHaveBeenCalled()
  // enabled again: focusable as any control, at full strength
  await render(<TvButton testID="c" label="Interval" onPress={onPress} />)
  expect(screen.getByTestId('c').props.focusable).not.toBe(false)
  expect(flat(screen.getByTestId('c')).opacity).toBeUndefined()
})

// On the TV a preferred flag that turns from false to true is a requestFocus (react-native-tvos's
// ReactViewManager.setTVPreferredFocus): it is decided as the button is made, never after.
test('preferred is decided as the button is made: dimmed and enabled again never turns it on, and one made while dimmed never takes the focus (task 9a fix round 1)', async () => {
  const show = (disabled: boolean, preferred = true) => (
    <TvButton testID="b" label="15m" preferred={preferred} disabled={disabled} onPress={() => {}} />
  )
  const flag = () => screen.getByTestId('b').props.hasTVPreferredFocus as boolean
  const view = await render(show(false))
  const seen = [flag()]
  // the chart loads again (dimmed), then is ready (enabled): the flag stays as it was made
  await view.rerender(show(true))
  seen.push(flag())
  await view.rerender(show(false))
  seen.push(flag())
  expect(seen).toEqual([true, true, true])
  // the prop asked off later changes nothing either: the flag is the one it was made with
  await view.rerender(show(false, false))
  expect(flag()).toBe(true)
  await view.unmount()
  // made while dimmed (it cannot take the focus then): not preferred, and enabled later neither
  const later = await render(show(true))
  expect(flag()).toBe(false)
  await later.rerender(show(false))
  expect(flag()).toBe(false)
})

test('shrink lets the pill give up width in a full row, its words on one line', async () => {
  await render(<TvButton testID="b" label="BANKNIFTY29DEC2…" shrink onPress={() => {}} />)
  expect(flat(screen.getByTestId('b'))).toMatchObject({ flexShrink: 1, minWidth: 0 })
  expect(screen.getByText('BANKNIFTY29DEC2…').props.numberOfLines).toBe(1)
})

// Milestone 3, task 4: the watchlist's list tabs are dense pills (TV design 5.2's 36 dp tabs row).
test('dense: a 36 dp pill with 16 sp words and 8 dp at the sides, the same fill, edge and ring (the token, defined once)', async () => {
  expect(densePill).toEqual({ height: 36, fontSize: type.caption, paddingX: spacing.sm })
  expect(densePill).toEqual({ height: 36, fontSize: 16, paddingX: 8 })
  const c = tokens.dark
  await render(<TvButton testID="b" label="Banks" dense onPress={() => {}} />)
  expect(flat(screen.getByTestId('b'))).toMatchObject({
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 3,
    backgroundColor: c.secondary,
    borderColor: c.border,
  })
  expect(flat(screen.getByText('Banks')).fontSize).toBe(16)
  await fireEvent(screen.getByTestId('b'), 'focus')
  expect(flat(screen.getByTestId('b')).borderColor).toBe(c.primary)
})

test('selected (the list shown): bold words and a stronger edge at rest, and the focus ring over it when focused', async () => {
  const c = tokens.dark
  await render(<TvButton testID="b" label="Banks" dense selected onPress={() => {}} />)
  expect(flat(screen.getByTestId('b')).borderColor).toBe(c.ring)
  expect(flat(screen.getByText('Banks')).fontWeight).toBe('700')
  await fireEvent(screen.getByTestId('b'), 'focus')
  expect(flat(screen.getByTestId('b')).borderColor).toBe(c.primary)
  await render(<TvButton testID="n" label="Nifty 50" dense onPress={() => {}} />)
  expect(flat(screen.getByText('Nifty 50')).fontWeight).toBeUndefined()
})
