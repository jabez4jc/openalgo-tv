// The web export, made to open from a file: URL (Tizen plan T1, task 1).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { expoWebArgs, missingNeedles, relativePaths, webNeedles } from './export-web.mjs'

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

test("on web the app's react-native is its TV layer; Android's and the libraries' are unchanged", () => {
  const babel = createRequire(import.meta.url)('@babel/core')
  const src = join(process.cwd(), 'src')
  const layer = join(src, 'tv-web', 'index.tsx')
  const source = (filename, platform) =>
    babel
      .transformSync(
        "import { View, TVFocusGuideView } from 'react-native'\nexport const both = [View, TVFocusGuideView]\nexport { Text } from 'react-native'",
        {
          filename,
          cwd: process.cwd(),
          caller: { name: 'metro', bundler: 'metro', platform, supportsStaticESM: true },
        },
      )
      .code.match(/from\s*["'][^"']+["']/g)
      .map((s) => s.replace(/^from\s*["']|["']$/g, ''))
  const screen = join(src, 'features', 'x.tsx')
  assert.deepEqual(source(screen, 'web'), [layer, layer])
  assert.deepEqual(source(screen, 'android'), ['react-native', 'react-native'])
  // WebView content never takes the layer, nor do libraries
  for (const file of [
    join(src, 'dom', 'chart', 'x.tsx'),
    join(process.cwd(), 'node_modules', 'x', 'x.js'),
  ]) {
    assert.ok(source(file, 'web').every((s) => s.includes('react-native-web/dist/')))
  }
})

test('on web the polyfills run first, before React Native and Expo set up', () => {
  const config = createRequire(import.meta.url)('../metro.config.js')
  const first = config.serializer.getModulesRunBeforeMainModule('/entry.js')
  assert.equal(first[0], join(process.cwd(), 'src', 'tv-web', 'polyfills.ts'))
  assert.ok(first.length > 1)
})

test("the web entry's literals: the polyfills and zod's jitless, read from their modules", () => {
  assert.deepEqual(webNeedles(), ['oa-web:polyfills', 'oa-web:jitless'])
})

test('an export that lost either module fails: tree shaking drops a module no binding uses', () => {
  const needles = ['oa-web:polyfills', 'oa-web:jitless']
  assert.deepEqual(missingNeedles(['a "oa-web:polyfills" b', 'c "oa-web:jitless"'], needles), [])
  assert.deepEqual(missingNeedles(['a "oa-web:polyfills" b'], needles), ['oa-web:jitless'])
  assert.deepEqual(missingNeedles([], needles), needles)
})
