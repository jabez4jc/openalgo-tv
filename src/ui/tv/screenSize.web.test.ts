// The screen size on Tizen (Monitor layout, 9 Dec): TV lays the app out 960 wide, which the TV
// zooms 2x; Monitor lays it out 1920 wide at 1x, every pixel of Samsung's 1920 x 1080 web screen.
import { applyScreen, storedScreen, switchScreen } from './screenSize.web'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

test('the stored size is TV unless Monitor was chosen, and TV where storage fails', () => {
  expect(storedScreen(memory())).toBe('tv')
  expect(storedScreen(memory({ 'oa.screen': 'monitor' }))).toBe('monitor')
  expect(storedScreen(memory({ 'oa.screen': 'huge' }))).toBe('tv')
  const broken = {
    getItem: () => {
      throw new Error('storage')
    },
    setItem: () => {},
  }
  expect(storedScreen(broken)).toBe('tv')
  expect(storedScreen(undefined)).toBe('tv')
})

test("the viewport is the layout's width: 960 for TV, 1920 for Monitor", () => {
  const meta = { content: 'width=960, user-scalable=no' }
  const doc = {
    querySelector: (sel: string) =>
      sel === 'meta[name="viewport"]'
        ? {
            setAttribute: (_: string, v: string) => {
              meta.content = v
            },
          }
        : null,
  }
  applyScreen('monitor', doc)
  expect(meta.content).toBe('width=1920, user-scalable=no')
  applyScreen('tv', doc)
  expect(meta.content).toBe('width=960, user-scalable=no')
  expect(() => applyScreen('tv', { querySelector: () => null })).not.toThrow()
})

test('a switch keeps the choice and restarts the app, so the chart starts at the new size', () => {
  const store = memory()
  const reload = jest.fn()
  switchScreen('monitor', store, reload)
  expect(store.data.get('oa.screen')).toBe('monitor')
  expect(reload).toHaveBeenCalledTimes(1)
})
