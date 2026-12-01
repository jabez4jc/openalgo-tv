// Bundle budgets (Global Constraints, "Budgets"): the Android bundle, the chart page's JS and the
// OpenScript runtime file, each against its committed baseline (at most 5% growth) and its limit.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compare, measure, rebaseline } from './check-bundles.mjs'

const limits = { android: 7000000, chartDom: 2330000, chartRuntime: 742835 }
const cfg = (baseline, extra = {}) => ({ growth: 0.05, limits, baseline, ...extra })
const base = { android: 1000, chartDom: null, chartRuntime: null }

test('1050 against a baseline of 1000 passes', () => {
  const r = compare({ android: 1050 }, cfg(base))
  assert.equal(r.ok, true)
})

test('1051 fails and names the growth', () => {
  const r = compare({ android: 1051 }, cfg(base))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /android \+5\.1%/)
})

test('over the absolute limit fails', () => {
  const r = compare({ android: 7000001 }, cfg({ ...base, android: 7000000 }))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /android: 7000001 \(\+0\.0%\) FAIL, over the 7000000 byte limit/)
})

test('a missing Android bundle fails; there is no iOS bundle to measure', () => {
  const r = compare({}, cfg(base))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /android: FAIL, no bundle in the export/)
  assert.equal(
    r.lines.some((l) => l.startsWith('ios')),
    false,
  )
})

test('a null baseline is skipped; a baseline with nothing built fails', () => {
  const r = compare({ android: 1000 }, cfg(base))
  assert.equal(r.ok, true)
  assert.match(r.lines.join('\n'), /chartDom: not built \(skipped\)/)
  assert.match(r.lines.join('\n'), /chartRuntime: not built \(skipped\)/)
  const gone = compare({ android: 1000 }, cfg({ ...base, chartDom: 2000 }))
  assert.equal(gone.ok, false)
  assert.match(gone.lines.join('\n'), /chartDom: FAIL, baseline exists but nothing was built/)
})

test('a passing bundle names its room under the limit, and warns when one PR could use it up', () => {
  const sizes = { android: 6720691 }
  const r = compare(sizes, cfg({ ...base, ...sizes }))
  assert.equal(r.ok, true)
  // 279,309 B is less than the 336,035 B one 5% PR may add: the limit trips before the rule
  assert.equal(
    r.lines[0],
    'android: 6720691 (+0.0%) ok, 279309 B under the limit, less than one 5% PR (336035 B)',
  )
})

/** An export with the Android bundle, the chart page and the OpenScript runtime file. */
function fakeExport({ android = 10, chart = 100, runtime = 30 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bundles-'))
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true })
  mkdirSync(join(dir, 'www.bundle/chart-runtime'), { recursive: true })
  writeFileSync(join(dir, '_expo/static/js/android/a.hbc'), 'x'.repeat(android))
  writeFileSync(
    join(dir, 'www.bundle/a.html'),
    '<!DOCTYPE html><html><body><script src="./c.js" defer></script></body></html>',
  )
  const marker = 'document.title="oa-dom:chart";'
  writeFileSync(join(dir, 'www.bundle/c.js'), marker + 'c'.repeat(chart - marker.length))
  writeFileSync(join(dir, 'www.bundle/chart-runtime/openscript-0.9.0.js'), 's'.repeat(runtime))
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({ fileMetadata: { android: { bundle: '_expo/static/js/android/a.hbc' } } }),
  )
  return dir
}

test('measure reads the Android bundle from metadata.json, the chart page and the runtime file', () => {
  assert.deepEqual(measure(fakeExport()), { android: 10, chartDom: 100, chartRuntime: 30 })
})

test('a fake export with android, a chart page and the runtime file reports three lines', () => {
  const r = compare(measure(fakeExport()), cfg({ android: 10, chartDom: 100, chartRuntime: 30 }))
  assert.equal(r.ok, true)
  assert.deepEqual(r.lines, [
    'android: 10 (+0.0%) ok, 6999990 B under the limit',
    'chartDom: 100 (+0.0%) ok, 2329900 B under the limit',
    'chartRuntime: 30 (+0.0%) ok, 742805 B under the limit',
  ])
})

test('chartRuntime over 742,835 fails', () => {
  const over = compare(measure(fakeExport({ runtime: 742836 })), cfg(base))
  assert.equal(over.ok, false)
  assert.ok(
    over.lines.includes('chartRuntime: 742836 FAIL, over the 742835 byte limit'),
    over.lines.join('\n'),
  )
  assert.equal(compare(measure(fakeExport({ runtime: 742835 })), cfg(base)).ok, true)
})

test('the committed config holds the Global Constraints limits and a measured baseline', () => {
  const committed = JSON.parse(
    readFileSync(new URL('../bundle-baseline.json', import.meta.url), 'utf8'),
  )
  assert.equal(committed.growth, 0.05)
  assert.deepEqual(committed.limits, limits)
  assert.deepEqual(Object.keys(committed.baseline).sort(), ['android', 'chartDom', 'chartRuntime'])
  for (const [name, bytes] of Object.entries(committed.baseline)) {
    assert.equal(typeof bytes, 'number', `${name} was measured`)
    assert.ok(bytes > 0 && bytes <= limits[name], `${name} is within its limit`)
  }
  // the runtime file is the committed one: 707,461 B
  assert.equal(committed.baseline.chartRuntime, 707461)
})

test('rebaseline takes every limited bundle from the export, and keeps the limits', () => {
  const c = cfg(base)
  const next = rebaseline(c, { android: 5, chartDom: 6, chartRuntime: 7 })
  assert.deepEqual(next.baseline, { android: 5, chartDom: 6, chartRuntime: 7 })
  assert.deepEqual(next.limits, limits)
  assert.equal(next.growth, 0.05)
  // the config it was given is as it was
  assert.deepEqual(c.baseline, base)
  // nothing built: null, so the line is skipped
  assert.deepEqual(rebaseline(c, { android: 1 }).baseline, {
    android: 1,
    chartDom: null,
    chartRuntime: null,
  })
})
