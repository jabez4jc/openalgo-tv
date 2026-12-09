// The TV layer (Tizen plan T1, task 4): what `react-native` is in the web build (metro.config.js), so
// the screens run on Tizen as written for react-native-tvos. react-native-web, with what it lacks:
// - `useTVEventHandler` and `BackHandler`, from the page's keys (remote.ts);
// - `findNodeHandle`: an element's tag, as Android's native tag is, for `nextFocus*` and a guide's
//   `destinations`;
// - `TVFocusGuideView`: a View the focus engine reads as a guide (destinations, autoFocus, traps);
// - `Pressable` keeps `nextFocus*` and `hasTVPreferredFocus` (the focus as it is made, or as the
//   prop turns true, as on Android). Only Pressables take them in the app (Focusable);
// - every element's `requestTVFocus` (src/ui/tv/requestTVFocus.ts) is its focus();
// - `Animated.createAnimatedComponent` keeps the caller's ref steady, as React Native 0.88's does.

import {
  type ComponentType,
  forwardRef,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from 'react'
import * as Web from 'react-native-web'
import type { TvEvent } from './keys'
import { BackHandler, install, listen } from './remote'

export * from 'react-native-web'
export { BackHandler }

if (typeof document !== 'undefined') {
  install(document)
  ;(HTMLElement.prototype as { requestTVFocus?: () => void }).requestTVFocus = function (
    this: HTMLElement,
  ) {
    this.focus()
  }
}

type RefFn = (el: unknown) => unknown

/** Gives a ref its element as React does; returns how it lets go (its cleanup, else null). */
function give(ref: Ref<unknown> | undefined, el: unknown): () => void {
  if (typeof ref === 'function') {
    const cleanup = (ref as RefFn)(el)
    return typeof cleanup === 'function' ? (cleanup as () => void) : () => (ref as RefFn)(null)
  }
  if (ref) (ref as { current: unknown }).current = el
  return () => {
    if (ref) (ref as { current: unknown }).current = null
  }
}

/**
 * react-native-web's Animated makes a new ref on every render (useAnimatedProps memoizes on the
 * props), so React gives the caller's ref null and the element again each time: a screen that reads
 * null as its view gone (the chart's focus reports) loses what it knew. React Native 0.88's keeps
 * it. Here the caller's ref gets its element once and lets go once, when the element goes.
 */
function createAnimatedComponent(Component: ComponentType<unknown>) {
  const Inner = Web.Animated.createAnimatedComponent(Component)
  return forwardRef(function Steady(props: Record<string, unknown>, ref: Ref<unknown>) {
    const held = useRef<{ el: unknown; ref: Ref<unknown>; undo?: () => void; going: boolean }>({
      el: null,
      ref,
      going: false,
    })
    const steady = useCallback((el: unknown) => {
      const h = held.current
      if (el === null) {
        // the same element comes back in this commit when only the ref was made again
        h.going = true
        queueMicrotask(() => {
          if (!h.going) return
          h.going = false
          h.el = null
          h.undo?.()
          h.undo = undefined
        })
        return
      }
      h.going = false
      if (el === h.el) return
      h.undo?.()
      h.el = el
      h.undo = give(h.ref, el)
    }, [])
    // a new ref from the caller: the old one lets go, the new one gets the element
    useLayoutEffect(() => {
      const h = held.current
      if (h.ref === ref) return
      h.ref = ref
      if (h.el === null) return
      h.undo?.()
      h.undo = give(ref, h.el)
    }, [ref])
    return <Inner {...props} ref={steady} />
  })
}

export const Animated = { ...Web.Animated, createAnimatedComponent }

let lastTag = 0
/** An element's tag, given on the first ask; null for anything else. */
export function findNodeHandle(el: unknown): number | null {
  if (!(el instanceof HTMLElement)) return null
  el.dataset.tvId ??= String(++lastTag)
  return Number(el.dataset.tvId)
}

export function useTVEventHandler(handler: (e: TvEvent) => void) {
  useEffect(() => listen(handler), [handler])
}

type DataSet = Record<string, unknown>
type PressableProps = {
  nextFocusUp?: number
  nextFocusDown?: number
  nextFocusLeft?: number
  nextFocusRight?: number
  hasTVPreferredFocus?: boolean
  dataSet?: DataSet
  [prop: string]: unknown
}

export const Pressable = forwardRef(function Pressable(
  {
    nextFocusUp,
    nextFocusDown,
    nextFocusLeft,
    nextFocusRight,
    hasTVPreferredFocus,
    dataSet,
    ...rest
  }: PressableProps,
  ref: Ref<HTMLElement>,
) {
  const key = useId()
  useEffect(() => {
    if (!hasTVPreferredFocus) return
    for (const el of document.querySelectorAll<HTMLElement>('[data-tv-key]')) {
      if (el.dataset.tvKey === key) el.focus()
    }
  }, [hasTVPreferredFocus, key])
  return (
    <Web.Pressable
      {...rest}
      ref={ref}
      dataSet={{
        ...dataSet,
        tvUp: nextFocusUp,
        tvDown: nextFocusDown,
        tvLeft: nextFocusLeft,
        tvRight: nextFocusRight,
        tvKey: hasTVPreferredFocus ? key : undefined,
      }}
    />
  )
})

type GuideProps = {
  destinations?: readonly unknown[]
  autoFocus?: boolean
  trapFocusUp?: boolean
  trapFocusDown?: boolean
  trapFocusLeft?: boolean
  trapFocusRight?: boolean
  dataSet?: DataSet
  [prop: string]: unknown
}

export const TVFocusGuideView = forwardRef(function TVFocusGuideView(
  {
    destinations,
    autoFocus,
    trapFocusUp,
    trapFocusDown,
    trapFocusLeft,
    trapFocusRight,
    dataSet,
    ...rest
  }: GuideProps,
  ref: Ref<HTMLElement>,
) {
  const trap = [
    trapFocusUp && 'up',
    trapFocusDown && 'down',
    trapFocusLeft && 'left',
    trapFocusRight && 'right',
  ]
    .filter(Boolean)
    .join(' ')
  const dest = (destinations ?? []).flatMap((d) => findNodeHandle(d) ?? []).join(' ')
  return (
    <Web.View
      {...rest}
      ref={ref}
      dataSet={{
        ...dataSet,
        tvGuide: '',
        tvAuto: autoFocus ? '' : undefined,
        tvTrap: trap || undefined,
        tvDest: dest || undefined,
      }}
    />
  )
})
