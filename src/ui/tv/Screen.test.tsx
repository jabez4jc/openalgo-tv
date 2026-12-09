import { render, screen } from '@testing-library/react-native'
import { StyleSheet, Text } from 'react-native'
import { tokens } from '../tokens'
import { Screen } from './Screen'

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never)

test('pads 48 dp at the sides and 27 dp top and bottom, on the theme background', async () => {
  await render(
    <Screen>
      <Text>body</Text>
    </Screen>,
  )
  const s = flat(screen.getByTestId('screen'))
  expect(s).toMatchObject({
    flex: 1,
    paddingHorizontal: 48,
    paddingVertical: 27,
    backgroundColor: tokens.dark.background,
  })
  expect(screen.getByText('body')).toBeTruthy()
})

test('a screen can keep less of the side safe area (`sides`): the top and bottom stay', async () => {
  await render(
    <Screen sides={8}>
      <Text>body</Text>
    </Screen>,
  )
  expect(flat(screen.getByTestId('screen'))).toMatchObject({
    paddingHorizontal: 8,
    paddingVertical: 27,
  })
})

test('a title renders as a heading above the children', async () => {
  await render(
    <Screen title="Sign in">
      <Text>body</Text>
    </Screen>,
  )
  const title = screen.getByText('Sign in')
  expect(title.props.accessibilityRole).toBe('header')
})

test('no title, no heading', async () => {
  await render(
    <Screen>
      <Text>body</Text>
    </Screen>,
  )
  expect(screen.queryByRole('header')).toBeNull()
})

// The Monitor layout lays the app out 1920 x 1080 at 1x on Tizen (screenSize.web.ts); a screen laid
// out by arithmetic for 960 x 540 keeps that design, scaled to fill.
describe('tvSize', () => {
  const RN = require('react-native') as typeof import('react-native')
  const sized = (width: number, height: number) =>
    jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width, height, scale: 1, fontScale: 1 })
  afterEach(() => jest.restoreAllMocks())

  test('on a 1920 x 1080 layout the 960 x 540 design is scaled 2x to fill it', async () => {
    sized(1920, 1080)
    await render(
      <Screen tvSize>
        <Text>body</Text>
      </Screen>,
    )
    expect(flat(screen.getByTestId('screen-tv-size'))).toMatchObject({
      width: 960,
      height: 540,
      transform: [{ scale: 2 }],
    })
    expect(flat(screen.getByTestId('screen'))).toMatchObject({ paddingHorizontal: 48 })
  })

  test('at TV size, and for a screen that lays out by flex, nothing is scaled', async () => {
    sized(960, 540)
    await render(
      <Screen tvSize>
        <Text>body</Text>
      </Screen>,
    )
    expect(screen.queryByTestId('screen-tv-size')).toBeNull()
    sized(1920, 1080)
    await render(
      <Screen>
        <Text>body</Text>
      </Screen>,
    )
    expect(screen.queryByTestId('screen-tv-size')).toBeNull()
  })
})
