// Building OpenAlgo TV's Tizen app (Tizen plan T2, tasks 3 and 4): the chart frame's document,
// the app's policy, its index and config, and the .wgt.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { JSDOM } from 'jsdom'
import {
  appPolicy,
  buildTizen,
  configXml,
  cspHash,
  frameDocument,
  inlineSafe,
  polyfillScript,
  tizenIndex,
} from './tizen.mjs'

const PAGE = `<!DOCTYPE html>
<html><head><meta charset="utf-8" /><style>#root{display:flex}</style></head>
<body><div id="root"></div>
<script>window.expoPolyfill = 1</script>
<script>window.$$EXPO_INITIAL_PROPS = 1</script>
<script src="./abc123.js" defer></script>
</body></html>`

const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

test("a script's hash is the policy's sha256 of its UTF-8 text", () => {
  assert.equal(cspHash('alert(1)'), sha('alert(1)'))
  assert.equal(cspHash('"₹"'), sha('"₹"'))
})

test('a script that would end its element, open a comment or carry a CR is refused', () => {
  assert.equal(inlineSafe('ok.js', 'a < b && c > d'), 'a < b && c > d')
  for (const bad of ['x = "</script>"', 'x = "</SCRIPT"', '<!-- y', 'a\r\nb', 'a\0b']) {
    assert.throws(() => inlineSafe('bad.js', bad), /bad\.js cannot be inlined/, bad)
  }
})

test("the frame's document is the page with every script inline: ours first, its bundle last", () => {
  const read = (file) => (file === 'abc123.js' ? 'window.bundle = 1' : assert.fail(file))
  const { html, scripts } = frameDocument(PAGE, read, ['/*poly*/', '/*shim*/', '/*runtime*/'])
  assert.deepEqual(scripts, [
    '/*poly*/',
    '/*shim*/',
    '/*runtime*/',
    'window.expoPolyfill = 1',
    'window.$$EXPO_INITIAL_PROPS = 1',
    'window.bundle = 1',
  ])
  assert.doesNotMatch(html, /<script[^>]*src=/)
  // what a browser parses out of it is exactly what was hashed
  const doc = new JSDOM(html).window.document
  assert.deepEqual(
    [...doc.scripts].map((s) => s.textContent),
    scripts,
  )
  assert.equal(doc.querySelector('#root')?.tagName, 'DIV')
})

test('code that spells a script tag in a string is framed as it is', () => {
  const code = 'el.innerHTML = "<script src=x>"'
  const { scripts } = frameDocument(PAGE, () => code, [])
  assert.equal(scripts.at(-1), code)
})

test('a page with no bundle, two, or a stylesheet to fetch cannot be framed', () => {
  const read = () => 'x'
  assert.throws(
    () => frameDocument(PAGE.replace(/<script src[^<]*<\/script>/, ''), read, []),
    /one bundle/,
  )
  const two = PAGE.replace('</body>', '<script src="./d.js" defer></script></body>')
  assert.throws(() => frameDocument(two, read, []), /one bundle/)
  const css = PAGE.replace('</head>', '<link rel="stylesheet" href="./a.css"></head>')
  assert.throws(() => frameDocument(css, read, []), /stylesheet/)
})

test("the app's policy allows the frame's scripts by hash and nothing inline or evaluated", () => {
  const policy = appPolicy(["'sha256-AAA='", "'sha256-BBB='"])
  const of = (name) =>
    policy
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith(`${name} `))
  assert.equal(of('script-src'), "script-src 'self' file: 'sha256-AAA=' 'sha256-BBB='")
  assert.equal(of('connect-src'), 'connect-src http: https: ws: wss:')
  assert.equal(of('object-src'), "object-src 'none'")
  assert.equal(of('base-uri'), "base-uri 'none'")
  assert.doesNotMatch(of('script-src'), /unsafe-inline|unsafe-eval|blob:|data:/)
  assert.doesNotMatch(policy, /worker-src [^;]*blob:/)
})

test("the app's index: the policy after the charset, 960 CSS px wide, Samsung's API and the frame before the app", () => {
  const index = `<!doctype html><html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
<title>OpenAlgo TV</title></head><body><div id="root"></div>
<script src="./_expo/static/js/web/entry-1.js" defer></script></body></html>`
  const out = tizenIndex(index, "default-src 'self'")
  const doc = new JSDOM(out).window.document
  const head = [...doc.head.children]
  assert.equal(head[0].getAttribute('charset'), 'utf-8')
  assert.equal(head[1].getAttribute('http-equiv'), 'Content-Security-Policy')
  assert.equal(head[1].getAttribute('content'), "default-src 'self'")
  assert.deepEqual(
    [...doc.querySelectorAll('meta[name="viewport"]')].map((m) => m.getAttribute('content')),
    ['width=960, user-scalable=no'],
  )
  assert.deepEqual(
    [...doc.scripts].map((s) => s.getAttribute('src')),
    ['$WEBAPIS/webapis/webapis.js', './chart-frame.js', './_expo/static/js/web/entry-1.js'],
  )
  assert.throws(() => tizenIndex(index.replace(/<meta name="viewport"[^>]*>/, ''), 'x'), /viewport/)
})

test("the config names the app, its version, Chromium 85's Tizen and the policy", () => {
  const xml = configXml('<widget version="{{VERSION}}"><p>{{POLICY}}</p></widget>', {
    version: '0.1.2',
    policy: "script-src 'self' 'sha256-A&B='",
  })
  assert.equal(xml, "<widget version=\"0.1.2\"><p>script-src 'self' 'sha256-A&amp;B='</p></widget>")
  assert.throws(
    () => configXml('<widget version="{{VERSION}}"/>', { version: '1.0', policy: 'x' }),
    /x\.y\.z/,
  )
})

test('the polyfills run as a plain script and fill what Chromium 85 lacks', () => {
  const source = readFileSync(join(process.cwd(), 'src/tv-web/polyfills.ts'), 'utf8')
  const script = polyfillScript(source)
  const ctx = vm.createContext({ URL })
  vm.runInContext('delete Array.prototype.at; delete Object.hasOwn', ctx)
  vm.runInContext(script, ctx)
  assert.equal(vm.runInContext('[1, 2, 3].at(-1)', ctx), 3)
  assert.equal(vm.runInContext('Object.hasOwn({ a: 1 }, "a")', ctx), true)
  assert.doesNotMatch(script, /\bimport\b|\brequire\(/)
})

/** A web export and an Android export, as small as the build accepts. */
function exportsIn(dir) {
  const web = join(dir, 'web')
  mkdirSync(join(web, '_expo', 'static', 'js', 'web'), { recursive: true })
  writeFileSync(
    join(web, 'index.html'),
    '<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /></head>' +
      '<body><div id="root"></div><script src="./_expo/static/js/web/entry-1.js" defer></script></body></html>',
  )
  writeFileSync(join(web, '_expo', 'static', 'js', 'web', 'entry-1.js'), 'window.app = 1')
  const www = join(dir, 'android', 'www.bundle')
  mkdirSync(join(www, 'chart-runtime'), { recursive: true })
  writeFileSync(join(www, 'p.html'), PAGE)
  writeFileSync(join(www, 'abc123.js'), 'window.bundle = "oa-dom:chart"')
  writeFileSync(
    join(www, 'chart-runtime', 'openscript-0.9.0.js'),
    'window.OpenAlgoScriptRuntime = {}',
  )
  return { web, android: join(dir, 'android') }
}

test('the build: the web export, the frame and the config, packed as an unsigned .wgt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tizen-'))
  try {
    const { web, android } = exportsIn(dir)
    const out = join(dir, 'app')
    const { files, wgt } = buildTizen({
      root: process.cwd(),
      web,
      android,
      out,
      wgt: join(dir, 'a.wgt'),
    })
    assert.deepEqual(files, [
      '_expo/static/js/web/entry-1.js',
      'chart-frame.js',
      'config.xml',
      'icon.png',
      'index.html',
    ])
    const frame = vm.runInNewContext(
      `${readFileSync(join(out, 'chart-frame.js'), 'utf8')}; window.OA_CHART_FRAME`,
      { window: {} },
    )
    const scripts = [...new JSDOM(frame).window.document.scripts].map((s) => s.textContent)
    assert.equal(scripts.length, 6)
    assert.equal(scripts[1], readFileSync(join(process.cwd(), 'src/tv-web/frame/shim.js'), 'utf8'))
    assert.equal(scripts[5], 'window.bundle = "oa-dom:chart"')
    const config = readFileSync(join(out, 'config.xml'), 'utf8')
    const version = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version
    assert.match(config, new RegExp(`version="${version.replaceAll('.', '\\.')}"`))
    assert.match(config, /required_version="6\.5"/)
    // the TV's model for the device name OpenAlgo web lists (webapis.productinfo.getRealModel)
    assert.match(
      config,
      /<tizen:privilege name="http:\/\/developer\.samsung\.com\/privilege\/productinfo"\/>/,
    )
    for (const s of scripts) assert.ok(config.includes(cspHash(s)), 'every frame script by hash')
    const index = readFileSync(join(out, 'index.html'), 'utf8')
    for (const s of scripts) assert.ok(index.includes(cspHash(s)), 'the same policy in the index')
    const listed = execFileSync('unzip', ['-Z1', wgt], { encoding: 'utf8' }).trim().split('\n')
    assert.deepEqual(listed.filter((f) => !f.endsWith('/')).sort(), files)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the build fails on an Android export with no chart page', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tizen-'))
  try {
    const { web, android } = exportsIn(dir)
    writeFileSync(join(android, 'www.bundle', 'abc123.js'), 'window.other = 1')
    assert.throws(
      () =>
        buildTizen({
          root: process.cwd(),
          web,
          android,
          out: join(dir, 'app'),
          wgt: join(dir, 'a.wgt'),
        }),
      /chart page/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the build fails when a frame script uses what Chromium 85 lacks and no polyfill fills', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tizen-'))
  try {
    const { web, android } = exportsIn(dir)
    writeFileSync(
      join(android, 'www.bundle', 'abc123.js'),
      'window.b = structuredClone("oa-dom:chart")',
    )
    assert.throws(
      () =>
        buildTizen({
          root: process.cwd(),
          web,
          android,
          out: join(dir, 'app'),
          wgt: join(dir, 'a.wgt'),
        }),
      /Chromium 85/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
