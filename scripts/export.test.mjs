import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { copyChartRuntime, expoExportArgs } from './export.mjs'

function exp(files) {
  const dir = mkdtempSync(join(tmpdir(), 'export-android-'))
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({ fileMetadata: { android: { bundle: '_expo/static/js/android/b.hbc' } } }),
  )
  return dir
}

test('the export is Android only, cold, into the directory it is given', () => {
  assert.deepEqual(expoExportArgs('/x/dist-export'), [
    'expo',
    'export',
    '--clear',
    '--platform',
    'android',
    '--output-dir',
    '/x/dist-export',
  ])
})

test("the chart runtime file goes beside the DOM page, as Expo's embed export puts public/ there", () => {
  const root = mkdtempSync(join(tmpdir(), 'export-root-'))
  mkdirSync(join(root, 'public', 'chart-runtime'), { recursive: true })
  writeFileSync(join(root, 'public', 'chart-runtime', 'openscript-0.9.0.js'), 'S')
  const out = exp({
    'www.bundle/p.html': 'page',
    'www.bundle/chart-runtime/old.js': 'x',
  })
  assert.deepEqual(copyChartRuntime(root, out), ['openscript-0.9.0.js'])
  assert.equal(readFileSync(join(out, 'www.bundle/chart-runtime/openscript-0.9.0.js'), 'utf8'), 'S')
  // a file the generator no longer writes does not stay
  assert.equal(existsSync(join(out, 'www.bundle/chart-runtime/old.js')), false)
  // the repo's own: exactly the generated file, and no indicator worker
  const repo = new URL('..', import.meta.url).pathname
  const into = exp({ 'www.bundle/p.html': 'page' })
  assert.deepEqual(copyChartRuntime(repo, into), ['openscript-0.9.0.js'])
  assert.throws(
    () => copyChartRuntime(mkdtempSync(join(tmpdir(), 'empty-')), out),
    /gen-chart-runtime/,
  )
  // an export without the DOM page has nowhere to put it
  assert.throws(() => copyChartRuntime(root, exp({})), /no www\.bundle/)
})
