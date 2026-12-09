// The web export, made to open from a file: URL (Tizen plan T1, task 1).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { expoWebArgs, relativePaths } from './export-web.mjs'

test("the page's scripts and links load beside it, not from the disk's root", () => {
  const html =
    '<link rel="icon" href="/favicon.ico" /><script src="/_expo/static/js/web/entry-1.js" defer></script>' +
    '<script src="/_expo/static/js/web/__common-2.js" defer></script>'
  assert.equal(
    relativePaths(html),
    '<link rel="icon" href="./favicon.ico" /><script src="./_expo/static/js/web/entry-1.js" defer></script>' +
      '<script src="./_expo/static/js/web/__common-2.js" defer></script>',
  )
})

test('a path that is already relative, or another site, is left alone', () => {
  const html = '<script src="./a.js"></script><a href="https://x.in/y">y</a><a href="#z">z</a>'
  assert.equal(relativePaths(html), html)
})

test('one cold web export into the given folder', () => {
  assert.deepEqual(expoWebArgs('/w/dist-web'), [
    'expo',
    'export',
    '--clear',
    '--platform',
    'web',
    '--output-dir',
    '/w/dist-web',
  ])
})

test("on web expo-router's entry is the app's own; Android's is resolved as before", () => {
  const config = createRequire(import.meta.url)('../metro.config.js')
  const passed = []
  const context = {
    resolveRequest: (_c, name, platform) => {
      passed.push([name, platform])
      return { type: 'sourceFile', filePath: name }
    },
  }
  const web = config.resolver.resolveRequest(context, 'expo-router/entry-classic', 'web')
  assert.equal(web.filePath, join(process.cwd(), 'src', 'tv-web', 'entry.tsx'))
  config.resolver.resolveRequest(context, 'expo-router/entry-classic', 'android')
  assert.deepEqual(passed, [['expo-router/entry-classic', 'android']])
})
