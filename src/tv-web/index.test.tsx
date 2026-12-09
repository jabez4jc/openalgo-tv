import { act, type ReactNode } from 'react'
import { Animated, findNodeHandle, Pressable, TVFocusGuideView, useTVEventHandler } from './index'
import type { TvEvent } from './keys'

// The app has no @types/react-dom: the call this file makes, typed here.
type Root = { render(node: ReactNode): void; unmount(): void }
const { createRoot } = require('react-dom/client') as { createRoot(container: Element): Root }

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLElement
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})
const show = (node: ReactNode) => act(async () => root.render(node))
const byTest = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement
const down = (keyCode: number) =>
  act(async () => {
    ;(document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { keyCode, bubbles: true, cancelable: true }),
    )
  })

test("a Pressable's nextFocus* is the engine's: findNodeHandle names the view", async () => {
  await show(<Pressable testID="far" />)
  const tag = findNodeHandle(byTest('far'))
  expect(typeof tag).toBe('number')
  expect(findNodeHandle(byTest('far'))).toBe(tag)
  await show(
    <>
      <Pressable testID="near" nextFocusDown={tag} />
      <Pressable testID="far" />
    </>,
  )
  expect(byTest('near').dataset.tvDown).toBe(String(tag))
})

test('hasTVPreferredFocus gives a Pressable the focus as it is made, and requestTVFocus asks', async () => {
  await show(
    <>
      <Pressable testID="a" />
      <Pressable testID="b" hasTVPreferredFocus />
    </>,
  )
  expect(document.activeElement).toBe(byTest('b'))
  ;(byTest('a') as unknown as { requestTVFocus(): void }).requestTVFocus()
  expect(document.activeElement).toBe(byTest('a'))
})

test('a TVFocusGuideView is a guide the engine reads, with its destinations and traps', async () => {
  await show(<Pressable testID="dest" />)
  const dest = byTest('dest')
  await show(
    <>
      <TVFocusGuideView
        testID="guide"
        destinations={[dest, null]}
        autoFocus
        trapFocusUp
        trapFocusLeft
      >
        <Pressable testID="dest" />
      </TVFocusGuideView>
      <TVFocusGuideView testID="plain" />
    </>,
  )
  expect(byTest('guide').dataset).toMatchObject({
    tvGuide: '',
    tvAuto: '',
    tvTrap: 'up left',
    tvDest: String(findNodeHandle(dest)),
  })
  expect(byTest('plain').dataset.tvTrap).toBeUndefined()
})

function Hears({ onKey }: { onKey: (e: TvEvent) => void }) {
  useTVEventHandler(onKey)
  return null
}

test('useTVEventHandler hears the remote while the component is shown', async () => {
  const heard: string[] = []
  await show(<Hears onKey={(e) => heard.push(e.eventType)} />)
  await down(39)
  await show(null)
  await down(39)
  expect(heard).toEqual(['right'])
})

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

test("an Animated component's ref gets its element once and null once, as on Android", async () => {
  const calls: unknown[] = []
  const ref = (el: unknown) => {
    calls.push(el)
  }
  for (const n of [1, 2, 3])
    await show(<AnimatedPressable testID="a" ref={ref} style={{ opacity: n / 3 }} />)
  expect(calls).toEqual([byTest('a')])
  await show(null)
  expect(calls).toEqual([expect.any(HTMLElement), null])
})

test("an Animated component's ref cleanup runs once, as it goes", async () => {
  const gone = jest.fn()
  const ref = () => gone
  for (const n of [1, 2])
    await show(<AnimatedPressable testID="a" ref={ref} style={{ opacity: n / 2 }} />)
  expect(gone).not.toHaveBeenCalled()
  await show(null)
  expect(gone).toHaveBeenCalledTimes(1)
})
