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
