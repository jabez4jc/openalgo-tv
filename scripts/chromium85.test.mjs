// What the web bundle may use on Tizen 6.5's Chromium 85 (Tizen plan T1, task 5).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { polyfilled, problems } from './chromium85.mjs'

test('syntax Chromium 85 cannot parse is a problem', () => {
  for (const code of [
    'class A { static { init() } }',
    'class A { #x; has(o) { return #x in o } }',
    'await load()',
    'const r = /a/d',
    'const r = /[a]/v',
  ]) {
    assert.equal(problems(code, new Set()).length, 1, code)
  }
})

test('syntax Chromium 85 runs is not', () => {
  const code =
    'class A { #x = 1; static y = 2; #m() { return this.#x } }\n' +
    'let a; a ??= b?.c ?? 1_000; Promise.any([]); "x".replaceAll("x", "y")'
  assert.deepEqual(problems(code, new Set()), [])
})

test('an API Chromium 85 lacks is a problem until it is polyfilled', () => {
  const code =
    'xs.at(-1); Object.hasOwn(o, "k"); structuredClone(v); el.replaceChildren(); ' +
    'crypto.randomUUID(); AbortSignal.timeout(5); xs.toSorted(); xs.findLast(f)'
  assert.equal(problems(code, new Set()).length, 8)
  const filled = new Set(['at', 'hasOwn', 'replaceChildren', 'randomUUID', 'timeout', 'findLast'])
  assert.deepEqual(
    problems(code, filled)
      .map((p) => p.split(':')[0])
      .sort(),
    ['.toSorted', 'structuredClone'],
  )
})

// The chart page called both unguarded on the M70B (T2 task 7): throwIfAborted stopped every pane's
// history, and roundRect draws the price and legend labels.
test('AbortSignal.throwIfAborted and canvas roundRect are problems until polyfilled', () => {
  const code = 'signal.throwIfAborted(); ctx.beginPath(); ctx.roundRect(0, 0, 8, 4, 2); ctx.fill()'
  assert.deepEqual(
    problems(code, new Set())
      .map((p) => p.split(':')[0])
      .sort(),
    ['.roundRect', '.throwIfAborted'],
  )
  assert.deepEqual(problems(code, new Set(['throwIfAborted', 'roundRect'])), [])
})

// The grid page's root was { position: 'fixed', inset: 0 } (M70B, second install): Chromium 85 has
// no inset (Chrome 87), so the root shrank to its content and every pane was a strip.
test('a style object placed with inset is a problem; a table that only names inset is not', () => {
  assert.deepEqual(
    problems("const ROOT = { position: 'fixed', inset: 0, overflow: 'hidden' }", new Set()).map(
      (p) => p.split(':')[0],
    ),
    ['{ position, inset }'],
  )
  assert.deepEqual(problems('const order = { display: 2, flex: 2, inset: 2 }', new Set()), [])
  assert.deepEqual(
    problems("const ROOT = { position: 'fixed', top: 0, right: 0, bottom: 0, left: 0 }", new Set()),
    [],
  )
})

test("the polyfills are read from the app's polyfill file", () => {
  const names = polyfilled(
    readFileSync(new URL('../src/tv-web/polyfills.ts', import.meta.url), 'utf8'),
  )
  for (const name of ['at', 'hasOwn', 'findLast', 'randomUUID', 'throwIfAborted', 'roundRect']) {
    assert.ok(names.has(name), name)
  }
})
