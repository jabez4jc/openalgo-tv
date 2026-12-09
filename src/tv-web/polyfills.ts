// What the web bundle calls that Tizen 6.5's Chromium 85 lacks (Tizen plan T1, task 5). Metro runs
// this before any other module (metro.config.js), and scripts/chromium85.mjs fails the web export on
// a call to one with no `fill` here. Each is added only where the engine has none, out of a for-in.

/** The literal the web entry uses, so tree shaking keeps this module (scripts/export-web.mjs checks
 *  that the export holds it). */
export const POLYFILLS = 'oa-web:polyfills'

/** Adds `name` to `target` unless it has one. scripts/chromium85.mjs reads these calls. */
export function fill(target: object, name: string, value: unknown) {
  if (!(name in target)) {
    Object.defineProperty(target, name, { value, writable: true, configurable: true })
  }
}

export const hasOwn = (o: object, key: PropertyKey) =>
  // biome-ignore lint/suspicious/noPrototypeBuiltins: this is Object.hasOwn, where the engine has none
  Object.prototype.hasOwnProperty.call(o, key)

export function at(this: ArrayLike<unknown>, index: number) {
  const n = Math.trunc(index) || 0
  return this[n < 0 ? this.length + n : n]
}

type Test = (value: unknown, index: number, array: unknown[]) => unknown

export function findLastIndex(this: unknown[], test: Test, thisArg?: unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (test.call(thisArg, this[i], i, this)) return i
  return -1
}

export function findLast(this: unknown[], test: Test, thisArg?: unknown) {
  return this[findLastIndex.call(this, test, thisArg)]
}

export function toSpliced(this: unknown[], ...args: unknown[]) {
  const copy = Array.prototype.slice.call(this)
  ;(copy.splice as (...a: unknown[]) => unknown[])(...args)
  return copy
}

export function replaceChildren(this: Element, ...nodes: (Node | string)[]) {
  while (this.lastChild) this.removeChild(this.lastChild)
  this.append(...nodes)
}

export function randomUUID() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function timeout(ms: number) {
  const c = new AbortController()
  setTimeout(() => c.abort(), ms)
  return c.signal
}

/** Chromium 85 has no `signal.reason` either: without one the error is an AbortError, as
 *  abort() with no argument gives. */
export function throwIfAborted(this: AbortSignal) {
  if (this.aborted)
    throw this.reason ?? new DOMException('This operation was aborted', 'AbortError')
}

// ponytail: one radius for all four corners (a list uses its first), which is all the chart page
// passes; per-corner and elliptical radii if a caller needs them.
export function roundRect(
  this: CanvasPath,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: number | number[] = 0,
) {
  const first = Array.isArray(radii) ? radii[0] : radii
  const r = Math.max(0, Math.min(Number(first) || 0, Math.abs(w) / 2, Math.abs(h) / 2))
  this.moveTo(x + r, y)
  this.arcTo(x + w, y, x + w, y + h, r)
  this.arcTo(x + w, y + h, x, y + h, r)
  this.arcTo(x, y + h, x, y, r)
  this.arcTo(x, y, x + w, y, r)
  this.closePath()
  this.moveTo(x, y)
}

export function canParse(url: string, base?: string) {
  try {
    new URL(url, base)
    return true
  } catch {
    return false
  }
}

fill(Object, 'hasOwn', hasOwn)
fill(Array.prototype, 'at', at)
fill(String.prototype, 'at', at)
fill(Array.prototype, 'findLast', findLast)
fill(Array.prototype, 'findLastIndex', findLastIndex)
fill(Array.prototype, 'toSpliced', toSpliced)
if (typeof Element !== 'undefined') fill(Element.prototype, 'replaceChildren', replaceChildren)
if (typeof crypto !== 'undefined') fill(Object.getPrototypeOf(crypto), 'randomUUID', randomUUID)
if (typeof AbortSignal !== 'undefined') {
  fill(AbortSignal, 'timeout', timeout)
  fill(AbortSignal.prototype, 'throwIfAborted', throwIfAborted)
}
if (typeof CanvasRenderingContext2D !== 'undefined') {
  fill(CanvasRenderingContext2D.prototype, 'roundRect', roundRect)
}
fill(URL, 'canParse', canParse)
