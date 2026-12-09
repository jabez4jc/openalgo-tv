// What a web bundle uses that Tizen 6.5's Chromium 85 lacks (Tizen plan T1, task 5): syntax it cannot
// parse, and the newer APIs this checks for, unless src/tv-web/polyfills.ts fills them.
// scripts/export-web.mjs runs it on every web export. Feature-detected uses count as uses: the
// polyfill is cheaper than proving each guard.
import { createRequire } from 'node:module'

const { parse } = createRequire(import.meta.url)('@babel/parser')

// Statics and methods newer than Chromium 85, by the object's global name or the method's name.
// The list is picked by hand. On 9 Dec 2026 every name in the Tizen build was checked against MDN's
// browser-compat-data 8.1.12; of the names newer than Chrome 85, only throwIfAborted and roundRect
// were called unguarded, and the M70B had already shown the first one.
const STATICS = {
  Object: ['hasOwn', 'groupBy'],
  Map: ['groupBy'],
  Promise: ['withResolvers'],
  Array: ['fromAsync'],
  AbortSignal: ['timeout', 'any'],
  URL: ['canParse'],
  Response: ['json'],
  Intl: ['Segmenter'],
}
const METHODS = new Set([
  'at',
  'findLast',
  'findLastIndex',
  'toSorted',
  'toReversed',
  'toSpliced',
  'with',
  'replaceChildren',
  'randomUUID',
  'checkVisibility',
  'isWellFormed',
  'toWellFormed',
  'throwIfAborted',
  'roundRect',
])
const GLOBALS = new Set(['structuredClone'])

/** The names src/tv-web/polyfills.ts fills: its `fill(target, 'name', ...)` calls. */
export function polyfilled(source) {
  return new Set([...source.matchAll(/\bfill\(\s*[^,]+,\s*'(\w+)'/g)].map((m) => m[1]))
}

/** Each thing in `code` Chromium 85 cannot run, as `what: why`; empty when it can run it all. */
export function problems(code, filled) {
  let ast
  try {
    ast = parse(code, { sourceType: 'script' })
  } catch (e) {
    return [`syntax: ${e.message}`]
  }
  const found = new Map()
  const note = (what, why) => found.set(what, why)
  const api = (what, name) => {
    if (!filled.has(name)) note(what, 'an API newer than Chromium 85, with no polyfill')
  }
  const stack = [ast.program]
  while (stack.length > 0) {
    const n = stack.pop()
    switch (n.type) {
      case 'StaticBlock':
        note('static block', 'class static blocks are Chromium 94')
        break
      case 'BinaryExpression':
        if (n.operator === 'in' && n.left.type === 'PrivateName') note('#x in', 'Chromium 91')
        break
      case 'RegExpLiteral':
        if (/[dv]/.test(n.flags))
          note(`/re/${n.flags}`, 'the d and v flags are Chromium 90 and 112')
        break
      case 'ObjectExpression': {
        // A React style object: Chromium 85 has no inset (Chrome 87), and drops it without a word.
        const keys = new Set(n.properties.map((p) => p.key?.name ?? p.key?.value))
        if (keys.has('position') && keys.has('inset')) {
          note('{ position, inset }', 'CSS inset is Chromium 87: write top, right, bottom and left')
        }
        break
      }
      case 'MemberExpression':
        if (!n.computed && n.property.type === 'Identifier') {
          const name = n.property.name
          if (n.object.type === 'Identifier' && STATICS[n.object.name]?.includes(name)) {
            api(`${n.object.name}.${name}`, name)
          } else if (METHODS.has(name)) api(`.${name}`, name)
        }
        break
      case 'Identifier':
        if (GLOBALS.has(n.name)) api(n.name, n.name)
        break
    }
    for (const key in n) {
      if (key === 'loc' || key === 'extra') continue
      const v = n[key]
      if (Array.isArray(v)) {
        for (const c of v) if (c && typeof c.type === 'string') stack.push(c)
      } else if (v && typeof v.type === 'string') stack.push(v)
    }
  }
  return [...found].map(([what, why]) => `${what}: ${why}`)
}
