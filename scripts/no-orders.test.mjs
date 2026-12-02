// OpenAlgo TV is charting only (CLAUDE.md, design 2): it never places, modifies or cancels an order.
// The code that could reach one, the chart page and everything around the chart and live data, is
// scanned for the words of an order call: OpenAlgo's order routes, the socket's order stream and
// the chart library's order hook, in any case. A test or a comment counts too: none of them
// belongs there.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Where order code must never be (Global Constraints). */
const SCANNED = [
  'src/dom',
  'src/features/chart',
  'src/core/chartsync',
  'src/core/realtime',
  'src/core/watchlists',
  'src/features/watchlist',
  'src/features/optionchain',
  'src/market',
]

/**
 * OpenAlgo's order routes, the socket's order stream and openalgo-charts' order hook. Milestone 3,
 * task 8 (the option chain): the option and GTT order routes too.
 */
const ORDER_WORDS = [
  'placeorder',
  'placesmartorder',
  'modifyorder',
  'cancelorder',
  'cancelallorder',
  'closeposition',
  'basketorder',
  'splitorder',
  'subscribe_orders',
  'onOrder:',
  'optionsorder',
  'optionsmultiorder',
  'placegttorder',
  'modifygttorder',
  'cancelgttorder',
]

/** The option chain's order routes (Milestone 3, task 8): none may be named where it is scanned. */
const OPTION_ORDER_WORDS = [
  'optionsorder',
  'optionsmultiorder',
  'placegttorder',
  'modifygttorder',
  'cancelgttorder',
]

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name)
    if (e.isDirectory()) yield* files(path)
    else if (e.isFile()) yield path
  }
}

/**
 * Every `file:line: word` under `dirs` of `root`, the word found in any case (`PlaceOrder`,
 * `ONORDER:`); a folder not there yet has nothing in it.
 */
function findOrderWords(root, dirs = SCANNED, words = ORDER_WORDS) {
  const out = []
  for (const dir of dirs) {
    const at = join(root, dir)
    if (!existsSync(at)) continue
    for (const file of files(at)) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const lower = line.toLowerCase()
          for (const word of words) {
            if (lower.includes(word.toLowerCase())) {
              out.push(`${relative(root, file)}:${i + 1}: ${word}`)
            }
          }
        })
    }
  }
  return out
}

test('no order call in the chart page, the chart, the watchlist, the option chain, chart sync, live data or market code', () => {
  assert.deepEqual(findOrderWords(ROOT), [])
  // the scan reads real folders: the page, live data and the option chain are there
  assert.ok(existsSync(join(ROOT, 'src/dom/chart')))
  assert.ok(existsSync(join(ROOT, 'src/core/realtime')))
  assert.ok(existsSync(join(ROOT, 'src/features/optionchain')))
})

test("the scan finds the option and GTT order routes in the option chain's folder, in any case", () => {
  for (const w of OPTION_ORDER_WORDS) assert.ok(ORDER_WORDS.includes(w), w)
  const root = mkdtempSync(join(tmpdir(), 'no-orders-'))
  try {
    mkdirSync(join(root, 'src/features/optionchain'), { recursive: true })
    const text = OPTION_ORDER_WORDS.map((w) => `api.call('${w.toUpperCase()}')`).join('\n')
    writeFileSync(join(root, 'src/features/optionchain/LegSheet.tsx'), text)
    assert.deepEqual(
      findOrderWords(root),
      OPTION_ORDER_WORDS.map((w, i) => `src/features/optionchain/LegSheet.tsx:${i + 1}: ${w}`),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the scan finds each word, in any file of a scanned folder, by file and line', () => {
  const root = mkdtempSync(join(tmpdir(), 'no-orders-'))
  try {
    mkdirSync(join(root, 'src/dom/chart/deep'), { recursive: true })
    mkdirSync(join(root, 'src/core/auth'), { recursive: true })
    const text = ORDER_WORDS.map((w) => `const x = '${w}'`).join('\n')
    writeFileSync(join(root, 'src/dom/chart/deep/page.test.ts'), `// ok\n${text}\n`)
    // outside the scanned folders: the sign-in's scope table names the routes it refuses
    writeFileSync(join(root, 'src/core/auth/scopes.ts'), text)
    const found = findOrderWords(root)
    assert.equal(found.length, ORDER_WORDS.length)
    assert.deepEqual(
      found,
      ORDER_WORDS.map((w, i) => `src/dom/chart/deep/page.test.ts:${i + 2}: ${w}`),
    )
    // in any case: a route or a hook written another way is still one
    writeFileSync(
      join(root, 'src/dom/chart/deep/page.test.ts'),
      'api.PlaceOrder()\nx = { ONORDER: f }',
    )
    assert.deepEqual(findOrderWords(root), [
      'src/dom/chart/deep/page.test.ts:1: placeorder',
      'src/dom/chart/deep/page.test.ts:2: onOrder:',
    ])
    // the library's hook is the option, with its colon: `onOrderUpdate` is not it
    writeFileSync(join(root, 'src/dom/chart/deep/page.test.ts'), 'onOrderUpdate(); place_order')
    assert.deepEqual(findOrderWords(root), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
