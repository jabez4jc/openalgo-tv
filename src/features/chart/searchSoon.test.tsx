// The symbol search's place until task 9b builds it (task 9a brief A): the top bar's symbol and the
// pane menu's Symbol go to /search, which says so in one sentence with one button, so nothing the
// remote reaches is dead. Back, or the button, returns to the chart.
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import SearchRoute from '~/app/(app)/search'
import { SEARCH_SOON_COPY } from './copy'

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }))

afterEach(async () => {
  await cleanup()
  jest.clearAllMocks()
})

test('the search route says search arrives in the next build, with Back to the chart focused', async () => {
  await render(<SearchRoute />)
  expect(screen.getByTestId('search-soon')).toHaveTextContent('Search arrives in the next build')
  const back = screen.getByTestId('search-soon-back')
  expect(back).toHaveTextContent(SEARCH_SOON_COPY.back)
  expect(back.props.hasTVPreferredFocus).toBe(true)
  expect(screen.getByTestId('search-soon-hint')).toHaveTextContent(SEARCH_SOON_COPY.hint)
  expect(SEARCH_SOON_COPY.hint).toBe('OK: back to the chart · Back: back to the chart')
  await fireEvent.press(back)
  expect(mockRouter.back).toHaveBeenCalledTimes(1)
})
