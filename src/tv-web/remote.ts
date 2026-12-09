// The remote on the page (Tizen plan T1, task 4): what react-native-tvos does on Android TV, for the
// web build. Each key goes to useTVEventHandler's handlers (keys.ts); an arrow then moves the focus
// as Android's focus engine would (spatial.ts, over the boxes and guides the layer marks on the
// page); Back goes to BackHandler's listeners.
//
// - The handlers hear a key before its focus moves, as on Android (the key reaches JS before the
//   focus it moved). A handler that moves the focus itself has the last word.
// - Left and Right move a text field's caret until it is at that end, as an EditText's do.
// - With no focus shown, a key starts from the screen's top left (Down, Right) or bottom right (Up,
//   Left), as Android's FocusFinder does with nothing focused.
// - The focused element removed, the first box shown takes the focus, as Android's root gives it.
// - Back, as Android's onBackPressed: once per press, never repeated while held; the listeners last
//   added are asked first; when none takes it, the app's own Back (onUnhandledBack).

import { isBack, type TvEvent, tvEventOf } from './keys'
import { type Box, type Dir, type Guide, nextFocus, type Rect } from './spatial'

const FOCUSABLE = '[tabindex]:not([tabindex="-1"]),input:not([disabled]),textarea:not([disabled])'
const DIRS = new Set<string>(['up', 'down', 'left', 'right'])
/** How long the page settles after a change before a focus lost is given back. */
export const SETTLE_MS = 100

type Handler = (e: TvEvent) => void
const handlers = new Set<Handler>()

/** useTVEventHandler's subscription: every key down and up; returns the unsubscribe. */
export function listen(handler: Handler): () => void {
  const entry: Handler = (e) => handler(e)
  handlers.add(entry)
  return () => {
    handlers.delete(entry)
  }
}

type BackListener = () => boolean | null | undefined
const backs: BackListener[] = []
type TizenGlobal = { tizen?: { application: { getCurrentApplication(): { exit(): void } } } }

export const BackHandler = {
  addEventListener(_event: 'hardwareBackPress', listener: BackListener) {
    backs.push(listener)
    return {
      remove() {
        const i = backs.lastIndexOf(listener)
        if (i >= 0) backs.splice(i, 1)
      },
    }
  },
  /** Out of the app, on Tizen; in a browser, nothing. */
  exitApp() {
    ;(globalThis as TizenGlobal).tizen?.application.getCurrentApplication().exit()
  },
}

let unhandled: () => void = () => BackHandler.exitApp()
/** The app's own Back, for a Back no listener takes (the router's, on web). */
export function onUnhandledBack(f: () => void) {
  unhandled = f
}

function back() {
  for (const listener of [...backs].reverse()) if (listener()) return
  unhandled()
}

function rectOf(el: Element): Rect | null {
  const r = el.getBoundingClientRect()
  return r.width > 0 || r.height > 0
    ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    : null
}

/** The box last focused in each guide (for autoFocus). */
const lastIn = new WeakMap<Element, Element>()

type Page = {
  boxes: Box[]
  guides: Guide[]
  element: Map<string, HTMLElement>
  idOf: Map<Element, string>
}

/** The boxes (focusable elements shown) and guides on the page, as the engine reads them. */
function readPage(doc: Document): Page {
  const element = new Map<string, HTMLElement>()
  const idOf = new Map<Element, string>()
  const rects = new Map<string, Rect>()
  const add = (kind: 'g' | 'b', el: HTMLElement) => {
    const r = rectOf(el)
    if (r === null) return
    const id = `${kind}${idOf.size}`
    idOf.set(el, id)
    element.set(id, el)
    rects.set(id, r)
  }
  for (const el of doc.querySelectorAll<HTMLElement>('[data-tv-guide]')) add('g', el)
  for (const el of doc.querySelectorAll<HTMLElement>(FOCUSABLE)) add('b', el)

  const tagged = new Map<string, Element>()
  for (const el of doc.querySelectorAll<HTMLElement>('[data-tv-id]')) {
    if (el.dataset.tvId) tagged.set(el.dataset.tvId, el)
  }
  const named = (tag: string | undefined) => {
    const el = tag === undefined ? undefined : tagged.get(tag)
    return el === undefined ? undefined : idOf.get(el)
  }
  const guidesOf = (el: Element) => {
    const out: string[] = []
    for (let p = el.parentElement; p !== null; p = p.parentElement) {
      const id = idOf.get(p)
      if (id?.startsWith('g')) out.push(id)
    }
    return out
  }

  const boxes: Box[] = []
  const guides: Guide[] = []
  for (const [id, el] of element) {
    const rect = rects.get(id) as Rect
    const d = el.dataset
    if (id.startsWith('b')) {
      boxes.push({
        id,
        rect,
        guides: guidesOf(el),
        next: {
          up: named(d.tvUp),
          down: named(d.tvDown),
          left: named(d.tvLeft),
          right: named(d.tvRight),
        },
      })
      continue
    }
    const last = lastIn.get(el)
    guides.push({
      id,
      rect,
      guides: guidesOf(el),
      destinations: (d.tvDest ?? '').split(' ').flatMap((t) => named(t) ?? []),
      autoFocus: d.tvAuto !== undefined,
      trap: Object.fromEntries((d.tvTrap ?? '').split(' ').map((t) => [t, true])),
      lastFocused: last === undefined ? null : (idOf.get(last) ?? null),
    })
  }
  return { boxes, guides, element, idOf }
}

/** The element an arrow moves the focus to, or null when it stays. */
function nextElement(doc: Document, dir: Dir): HTMLElement | null {
  const page = readPage(doc)
  const active = doc.activeElement
  let from = active === null ? undefined : page.idOf.get(active)
  if (from === undefined || !from.startsWith('b')) {
    const w = doc.documentElement.clientWidth
    const h = doc.documentElement.clientHeight
    const start = dir === 'down' || dir === 'right'
    const x = start ? 0 : w
    const y = start ? 0 : h
    from = 'start'
    page.boxes.push({ id: from, rect: { left: x, top: y, right: x, bottom: y }, guides: [] })
  }
  const to = nextFocus(page.boxes, page.guides, from, dir)
  return to === null || to === from ? null : (page.element.get(to) ?? null)
}

function caretMoves(el: Element | null, dir: Dir): boolean {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false
  if (dir === 'left') return (el.selectionStart ?? 0) > 0
  if (dir === 'right') return (el.selectionEnd ?? 0) < el.value.length
  return false
}

const focusShown = (doc: Document) => {
  const a = doc.activeElement
  return a !== null && a !== doc.body && rectOf(a) !== null
}

/** Listens to the page's keys and watches for a focus lost; returns the undo (tests). */
export function install(doc: Document): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (isBack(e)) {
      e.preventDefault()
      if (!e.repeat) back()
      return
    }
    const ev = tvEventOf(e)
    if (ev === null) return
    const dir = ev.eventKeyAction === 0 && DIRS.has(ev.eventType) ? (ev.eventType as Dir) : null
    const caret = dir !== null && caretMoves(doc.activeElement, dir)
    const before = doc.activeElement
    const to = dir === null || caret ? null : nextElement(doc, dir)
    for (const h of [...handlers]) h(ev)
    if (dir === null || caret) return
    e.preventDefault()
    if (doc.activeElement === before) to?.focus()
  }
  const onFocusIn = (e: FocusEvent) => {
    const el = e.target
    if (!(el instanceof Element)) return
    for (let p = el.parentElement; p !== null; p = p.parentElement) {
      if (p.hasAttribute('data-tv-guide')) lastIn.set(p, el)
    }
  }
  // ponytail: watches the page's elements coming and going only; a focused element hidden by a
  // style change waits for the next key (which starts from the top left), as a style watch would
  // check the layout on every animation frame.
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    timer = undefined
    if (focusShown(doc)) return
    for (const el of doc.querySelectorAll<HTMLElement>(FOCUSABLE)) {
      if (rectOf(el) === null) continue
      el.focus()
      return
    }
  }
  const watch = new MutationObserver(() => {
    timer ??= setTimeout(settle, SETTLE_MS)
  })
  watch.observe(doc.documentElement, { childList: true, subtree: true })
  doc.addEventListener('keydown', onKey, true)
  doc.addEventListener('keyup', onKey, true)
  doc.addEventListener('focusin', onFocusIn)
  return () => {
    watch.disconnect()
    clearTimeout(timer)
    doc.removeEventListener('keydown', onKey, true)
    doc.removeEventListener('keyup', onKey, true)
    doc.removeEventListener('focusin', onFocusIn)
  }
}
