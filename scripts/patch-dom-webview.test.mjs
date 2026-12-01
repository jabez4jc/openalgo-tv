// The navigation lock (the phone's chart sync design 12.6; TV design 6.1) and the no-focus edit:
// the patch applies to a copy of the pinned @expo/dom-webview under TMPDIR, never to the shared
// node_modules. The patched Kotlin holds the phone's navigation-lock edits, and keeps the remote's
// D-pad focus out of the WebView; another version, changed text or a path outside the package is
// refused, and nothing is written then.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  ANDROID,
  EDITS,
  MARKER,
  PACKAGE,
  PatchRefused,
  PINNED,
  patchDomWebView,
} from './patch-dom-webview.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(root, 'scripts', 'patch-dom-webview.mjs')
/** The installed package: read only, as every worktree shares it. */
const installed = realpathSync(join(root, 'node_modules', '@expo', 'dom-webview'))
const scratch = mkdtempSync(join(tmpdir(), 'patch-dom-webview-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

let copies = 0
/** A copy of the installed package's package.json and its Android source, under TMPDIR. */
function copy() {
  const dir = join(scratch, `pkg-${++copies}`)
  for (const rel of ['package.json', ANDROID]) {
    cpSync(join(installed, rel), join(dir, rel), { recursive: true })
  }
  return dir
}
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8')
const count = (text, part) => text.split(part).length - 1

test("the exports are the phone's, the marker the TV's, and iOS is not patched", () => {
  assert.equal(PACKAGE, '@expo/dom-webview')
  assert.equal(PINNED, '58.0.2')
  assert.equal(MARKER, 'openalgo-tv: navigation lock')
  assert.equal(ANDROID, 'android/src/main/java/expo/modules/webview/DomWebView.kt')
  assert.deepEqual(Object.keys(EDITS), [ANDROID])
  assert.ok(new PatchRefused('x') instanceof Error)
})

test('the installed package is the pinned version, and the patch leaves it as it is', () => {
  assert.equal(JSON.parse(read(installed, 'package.json')).version, PINNED)
  const before = read(installed, ANDROID)
  const dir = copy()
  assert.equal(patchDomWebView(dir).status, 'patched')
  assert.equal(read(installed, ANDROID), before)
  assert.ok(!before.includes(MARKER), 'the shared node_modules is never patched')
})

test('Android: navigations off the bundle are cancelled, scripts go only to the bundle, the bridge drops calls off it', () => {
  const dir = copy()
  patchDomWebView(dir)
  const kt = read(dir, ANDROID)
  assert.ok(kt.includes(MARKER))
  // each navigation-lock edit is there exactly once
  for (const [i, e] of EDITS[ANDROID].entries()) {
    assert.equal(count(kt, e.replace), 1, `edit ${i + 1} once`)
  }
  assert.match(kt, /import android\.webkit\.WebResourceRequest\n/)
  // the override: anything but the bundle's own URL is cancelled
  assert.match(
    kt,
    /override fun shouldOverrideUrlLoading\(view: WebView\?, request: WebResourceRequest\?\): Boolean \{\n\s+return !this@DomWebView\.isBundleUrl\(request\?\.url\?\.toString\(\)\)/,
  )
  // the bundle is the source the host gave, its fragment aside
  assert.match(kt, /private fun isBundleUrl\(url: String\?\): Boolean \{/)
  assert.match(kt, /url\.substringBefore\('#'\) == bundle\.substringBefore\('#'\)/)
  // onPageStarted notes where the page is and injects nothing anywhere else
  assert.match(
    kt,
    /super\.onPageStarted\(view, url, favicon\)\n\s+this@DomWebView\.onBundle = this@DomWebView\.isBundleUrl\(url\)\n\s+if \(!this@DomWebView\.onBundle\) return\n/,
  )
  assert.match(
    kt,
    /super\.onPageFinished\(view, url\)\n\s+if \(!this@DomWebView\.isBundleUrl\(url\)\) return\n/,
  )
  // both bridge entries drop what a page off the bundle sends
  assert.match(
    kt,
    /fun dispatchMessageEvent\(message: String\) \{\n\s+webView\.post \{\n\s+if \(!onBundle \|\| !isBundleUrl\(webView\.url\)\) return@post\n/,
  )
  assert.match(kt, /if \(!useExpoModulesBridge \|\| !onBundle\) \{/)
  assert.match(kt, /@Volatile private var onBundle = false/)
  // nothing else of the file moved: the original text is all still there
  const original = read(installed, ANDROID)
  assert.ok(kt.length > original.length)
  assert.ok(kt.includes('override fun onRenderProcessGone('))
})

test('Android TV: the WebView never takes D-pad focus, and the view blocks it for its children', () => {
  const dir = copy()
  patchDomWebView(dir)
  const kt = read(dir, ANDROID)
  assert.equal(count(kt, 'FOCUS_BLOCK_DESCENDANTS'), 1)
  assert.equal(count(kt, 'isFocusableInTouchMode = false'), 1)
  // in init, before the WebView is made: the host view blocks its descendants and is not focusable
  assert.match(
    kt,
    /init \{\n(\s+\/\/ [^\n]*\n)+\s+descendantFocusability = ViewGroup\.FOCUS_BLOCK_DESCENDANTS\n\s+isFocusable = false\n\s+this\.webView = createWebView\(\)\n/,
  )
  // in createWebView()'s apply: the WebView itself is never focusable
  assert.match(
    kt,
    /return WebView\(context\)\.apply \{\n\s+setBackgroundColor\(Color\.TRANSPARENT\)\n(\s+\/\/ [^\n]*\n)+\s+isFocusable = false\n\s+isFocusableInTouchMode = false\n/,
  )
  // ViewGroup is the file's own import
  assert.match(kt, /^import android\.view\.ViewGroup$/m)
})

test('a copy patched already is left as it is; the command line says so', () => {
  const dir = copy()
  patchDomWebView(dir)
  const once = read(dir, ANDROID)
  assert.equal(patchDomWebView(dir).status, 'already')
  assert.equal(read(dir, ANDROID), once)
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /already/)
  assert.equal(read(dir, ANDROID), once)
})

test('the command line patches the directory it is given and names the file', () => {
  const dir = copy()
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /DomWebView\.kt/)
  assert.doesNotMatch(r.stdout, /DomWebView\.swift/)
  assert.ok(read(dir, ANDROID).includes(MARKER))
  // no directory: the usage, and nothing done
  const none = spawnSync(process.execPath, [script], { encoding: 'utf8' })
  assert.notEqual(none.status, 0)
  assert.match(none.stderr, /usage/i)
})

test('another version is refused, and nothing is written', () => {
  const dir = copy()
  const pkg = JSON.parse(read(dir, 'package.json'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, version: '58.0.3' }))
  const before = read(dir, ANDROID)
  assert.throws(() => patchDomWebView(dir), /58\.0\.3.*58\.0\.2|58\.0\.2.*58\.0\.3/)
  assert.equal(read(dir, ANDROID), before)
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.equal(read(dir, ANDROID), before)
  // not the package at all
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, name: 'other' }))
  assert.throws(() => patchDomWebView(dir), /@expo\/dom-webview/)
})

test('changed text is refused, and nothing is written', () => {
  const dir = copy()
  const kt = read(dir, ANDROID)
  // a release that reworded one line the patch edits
  writeFileSync(
    join(dir, ANDROID),
    kt.replace('    this.webView = createWebView()\n', '    webView = createWebView()\n'),
  )
  const changed = read(dir, ANDROID)
  assert.throws(() => patchDomWebView(dir), /DomWebView\.kt: edit \d+/)
  assert.equal(read(dir, ANDROID), changed)
  assert.ok(!existsSync(join(dir, `${ANDROID}.lock-tmp`)))
  // a line the patch edits found twice is changed text too
  const twice = copy()
  const text = read(twice, ANDROID)
  writeFileSync(join(twice, ANDROID), `${text}\nimport android.webkit.RenderProcessGoneDetail\n`)
  assert.throws(() => patchDomWebView(twice), /DomWebView\.kt/)
})

test('a source that leaves the package directory (a symlink) is refused', () => {
  const dir = copy()
  const outside = join(scratch, `outside-${copies}.kt`)
  writeFileSync(outside, read(dir, ANDROID))
  rmSync(join(dir, ANDROID))
  symlinkSync(outside, join(dir, ANDROID))
  assert.throws(() => patchDomWebView(dir), /outside/)
  assert.ok(!readFileSync(outside, 'utf8').includes(MARKER))
})

/** A workflow's job, from its key to the next job's. */
function job(yaml, name) {
  const start = yaml.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the workflow has a ${name} job`)
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

test("CI's Android TV job patches its own install before the native build; the checks job and npm do not", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const run = 'run: node scripts/patch-dom-webview.mjs node_modules/@expo/dom-webview'
  const text = job(ci, 'android-tv')
  const install = text.indexOf('run: npm ci')
  const patch = text.indexOf(run)
  assert.ok(install >= 0 && patch > install, 'android-tv: after npm ci')
  assert.ok(text.indexOf('uses: ./.github/actions/android-build') > patch, 'before the build')
  assert.equal(text.split(run).length, 2, 'once')
  assert.ok(
    !job(ci, 'checks').includes('patch-dom-webview'),
    'the checks job builds nothing native',
  )

  // never a postinstall: a worktree's npm never patches the node_modules the trees share
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  for (const [k, v] of Object.entries(pkg.scripts ?? {})) {
    assert.ok(!String(v).includes('patch-dom-webview'), `package.json scripts.${k}`)
  }
  assert.equal(pkg.scripts?.postinstall, undefined)
})
