// The DOM export check (TV design 6.1): the one page, the chart grid, is one self-contained script
// whose bytes hold what its prelude does (DOM_CSP, the env seed, the prelude's literal), loads in
// jsdom as the WebView loads it, and has the OpenScript runtime file beside it, as committed.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compare, measure } from './check-bundles.mjs'
import { RUNTIME_FILES } from './gen-chart-runtime.mjs'
import {
  CHART_RUNTIME,
  checkChartRuntime,
  checkDomExport,
  DOM_MARKERS,
  domPages,
  preludeNeedles,
} from './lib/dom-export.mjs'
import { initialProps, loadPage, loadProblems } from './lib/dom-load.mjs'

const NEEDLES = preludeNeedles()
/** What a page's JS holds when its prelude shipped: the policy, the env seed and the literal. */
const PRELUDE_JS = `var P="${NEEDLES.policy}",E={MODE:'production',VITE_API_URL:''},L='${NEEDLES.prelude}';`
/** The phone's chart policy (its DOM_CSP_CHART): `blob:` scripts and workers, which the TV refuses. */
const PHONE_CHART_POLICY =
  "default-src 'none'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "worker-src blob:; form-action 'none'; base-uri 'none'"

const page = (scripts, styles = []) =>
  `<!DOCTYPE html><html><head>${styles.map((s) => `<link rel="stylesheet" href="${s}">`).join('')}<style>x{}</style></head><body><div id="root"></div><script>var polyfill=1</script>${scripts.map((s) => `<script src="${s}" defer></script>`).join('')}</body></html>`

/** An export dir whose www.bundle holds the given pages: {name, scripts:{file: js}, styles?}. */
function exportDir(pages, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dom-export-'))
  const www = join(dir, 'www.bundle')
  mkdirSync(www, { recursive: true })
  for (const p of pages) {
    for (const [file, js] of Object.entries(p.scripts)) writeFileSync(join(www, file), js)
    writeFileSync(join(www, `${p.name}.html`), page(Object.keys(p.scripts), p.styles))
  }
  for (const [file, text] of Object.entries(extra)) writeFileSync(join(www, file), text)
  return dir
}

const CHART_JS = `${PRELUDE_JS}document.title="${DOM_MARKERS.chartDom}";window.__loadBundleAsync=function(){}`

test("the one marker is the chart page's, and the page is given what the host gives it", () => {
  assert.deepEqual(DOM_MARKERS, { chartDom: 'oa-dom:chart' })
  // src/dom/chart/marker.ts DOM_BUNDLE
  const marker = readFileSync(new URL('../src/dom/chart/marker.ts', import.meta.url), 'utf8')
  assert.match(marker, /export const DOM_BUNDLE = 'oa-dom:chart'/)
  // GridDomProps: the scheme alone (the bridge is the host's)
  assert.deepEqual(initialProps({ marker: 'chartDom' }), { scheme: 'dark' })
})

test('domPages finds each page, its one script and its marker', () => {
  const dir = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'c', scripts: { 'u.js': 'nothing' } },
  ])
  const pages = domPages(dir)
  assert.equal(pages.length, 2)
  const byMarker = Object.fromEntries(pages.map((p) => [p.marker, p]))
  assert.deepEqual(byMarker.chartDom.scripts, [{ file: 'c.js', bytes: CHART_JS.length }])
  assert.equal(byMarker[null].scripts[0].file, 'u.js')
  assert.deepEqual(byMarker.chartDom.styles, [])
})

test('domPages is empty when the export holds no DOM pages', () => {
  assert.deepEqual(domPages(mkdtempSync(join(tmpdir(), 'dom-none-'))), [])
})

test('chartDom is the JS size of the chart page', () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }])
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({ fileMetadata: {} }))
  assert.equal(measure(dir).chartDom, CHART_JS.length)
})

test('two scripts, a __common chunk or a web chunk path fails the export check', () => {
  const two = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS, 'd.js': 'y' } }])
  assert.match(checkDomExport(two).join('\n'), /2 scripts/)

  const none = exportDir([{ name: 'a', scripts: {} }])
  assert.match(checkDomExport(none).join('\n'), /0 scripts/)

  const common = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }], {
    '__common-abc.js': 'z',
  })
  assert.match(checkDomExport(common).join('\n'), /__common/)

  const web = exportDir([
    { name: 'a', scripts: { 'c.js': `${CHART_JS};n("/_expo/static/js/web/chunk-1.js")` } },
  ])
  assert.match(checkDomExport(web).join('\n'), /_expo\/static\/js\/web\//)
})

test('a correct page, whose JS holds __loadBundleAsync, passes', () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }])
  assert.deepEqual(checkDomExport(dir), [])
})

test('a page that is not the chart page fails: the TV ships one DOM page', () => {
  const dir = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'b', scripts: { 't.js': `${PRELUDE_JS}document.title="oa-dom:tool";` } },
  ])
  assert.deepEqual(checkDomExport(dir), ['b.html: not the chart page (no oa-dom:chart)'])
})

test('the needles are the app source: the whole release policy and the prelude literal', () => {
  assert.deepEqual(Object.keys(NEEDLES).sort(), ['policy', 'prelude'])
  assert.equal(
    NEEDLES.policy,
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
      "worker-src 'none'; form-action 'none'; base-uri 'none'",
  )
  assert.equal(NEEDLES.prelude, 'oa-prelude:csp+env')
})

test("the chart page is held to DOM_CSP: the phone's chart policy, with blob: scripts and workers, fails", () => {
  const phone = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS.replace(NEEDLES.policy, PHONE_CHART_POLICY) } },
  ])
  assert.deepEqual(checkDomExport(phone), [
    'a.html: its JS holds no release Content-Security-Policy (DOM_CSP)',
  ])
})

test('a page whose JS lacks the policy, the env seed or the prelude fails the export check', () => {
  // the tree-shaken export at the phone's ecb4f00: the prelude gone from every page
  const title = `document.title="${DOM_MARKERS.chartDom}";`
  const cases = [
    [title, /no release Content-Security-Policy[\s\S]*no import\.meta\.env seed[\s\S]*no prelude/],
    [
      PRELUDE_JS.replace(NEEDLES.policy, "default-src 'none'"),
      /no release Content-Security-Policy/,
    ],
    [PRELUDE_JS.replace("VITE_API_URL:''", "VITE_API_URL:'x'"), /no import\.meta\.env seed/],
    [PRELUDE_JS.replace(NEEDLES.prelude, 'oa-prelude:x'), /no prelude/],
  ]
  for (const [js, want] of cases) {
    const dir = exportDir([{ name: 'a', scripts: { 'c.js': `${js}${title}` } }])
    assert.match(checkDomExport(dir).join('\n'), want)
  }
  // a double-quoted seed is the same seed
  const dq = exportDir([
    {
      name: 'a',
      scripts: { 'c.js': CHART_JS.replace("VITE_API_URL:''", 'VITE_API_URL:""') },
    },
  ])
  assert.deepEqual(checkDomExport(dq), [])
})

/** A page that does at load what the prelude and the entry do, less what `drop` names. */
const LOADING_JS = (drop = [], policy = NEEDLES.policy) =>
  [
    drop.includes('throw')
      ? 'throw new Error("Cannot read properties of undefined (reading \'VITE_API_URL\')")'
      : '',
    drop.includes('env')
      ? ''
      : "globalThis.__ExpoImportMetaRegistry={url:location.href,env:{VITE_API_URL:''}}",
    drop.includes('csp')
      ? ''
      : `var m=document.createElement('meta');m.httpEquiv='Content-Security-Policy';m.content="${policy}";document.head.prepend(m)`,
    drop.includes('entry')
      ? ''
      : `setTimeout(function(){document.documentElement.dataset.oaPrelude='${NEEDLES.prelude}';window.ReactNativeWebView.postMessage(JSON.stringify({type:'$$native_action',data:{args:[{v:1,kind:'event',name:'loaded'}]}}))},10)`,
    `document.title="${DOM_MARKERS.chartDom}"`,
  ].join(';\n')

test('a page loaded in jsdom passes with its CSP, its env and its entry run', async () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': LOADING_JS() } }])
  const [p] = domPages(dir)
  const r = await loadPage(dir, p, { settleMs: 100 })
  assert.deepEqual(loadProblems(p.name, r, NEEDLES), [])
  assert.equal(r.csp, NEEDLES.policy)
})

test('a page that throws at load, or loads without its CSP, env or entry, fails', async () => {
  const cases = [
    [
      'throw',
      /threw while it loaded: Cannot read properties of undefined \(reading 'VITE_API_URL'\)/,
    ],
    ['csp', /no release CSP <meta> after load/],
    ['env', /import\.meta\.env is not seeded/],
    ['entry', /its entry never ran[\s\S]*never told the host it loaded/],
  ]
  for (const [drop, want] of cases) {
    const dir = exportDir([{ name: 'a', scripts: { 'c.js': LOADING_JS([drop]) } }])
    const [p] = domPages(dir)
    const r = await loadPage(dir, p, { settleMs: 100 })
    assert.match(loadProblems(p.name, r, NEEDLES).join('\n'), want)
  }
})

test("a page that installs the phone's chart policy at load fails", async () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': LOADING_JS([], PHONE_CHART_POLICY) } }])
  const [p] = domPages(dir)
  const r = await loadPage(dir, p, { settleMs: 100 })
  assert.equal(r.csp, PHONE_CHART_POLICY)
  assert.match(loadProblems(p.name, r, NEEDLES).join('\n'), /no release CSP <meta> after load/)
})

/** An export whose www.bundle/chart-runtime holds the committed runtime file, unless dropped. */
function withRuntime({ drop = false, edit = null, extra = {} } = {}) {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }])
  const to = join(dir, 'www.bundle', CHART_RUNTIME)
  mkdirSync(to, { recursive: true })
  const name = RUNTIME_FILES.openscript
  if (!drop) {
    const text = readFileSync(new URL(`../public/chart-runtime/${name}`, import.meta.url), 'utf8')
    writeFileSync(join(to, name), edit ? edit(text) : text)
  }
  for (const [file, text] of Object.entries(extra)) writeFileSync(join(to, file), text)
  return dir
}

test('the OpenScript runtime file is in the export, as committed, and compiles a study in jsdom', async () => {
  const ok = await checkChartRuntime(withRuntime())
  assert.deepEqual(ok.problems, [])
  assert.deepEqual(
    ok.files.map((f) => f.name),
    [RUNTIME_FILES.openscript],
  )
  assert.ok(ok.files[0].bytes > 100_000)
  // the compiler compiled a study
  assert.deepEqual(ok.loaded, { openscript: 'openscript:check' })

  const missing = await checkChartRuntime(withRuntime({ drop: true }))
  assert.deepEqual(missing.problems, [
    `${CHART_RUNTIME}/${RUNTIME_FILES.openscript} is not in the export`,
  ])

  const stale = await checkChartRuntime(withRuntime({ edit: (t) => `${t}\n;` }))
  assert.match(
    stale.problems.join('\n'),
    /openscript-0\.9\.0\.js differs from public\/chart-runtime/,
  )

  const broken = await checkChartRuntime(
    withRuntime({ edit: () => 'globalThis.OpenAlgoScriptRuntime={}' }),
    { committed: false },
  )
  assert.deepEqual(broken.problems, [
    `${CHART_RUNTIME}/${RUNTIME_FILES.openscript}: OpenAlgoScriptRuntime did not compile a study (R.sourceFile is not a function)`,
  ])
  const threw = await checkChartRuntime(withRuntime({ edit: () => 'throw new Error("no")' }), {
    committed: false,
  })
  assert.deepEqual(threw.problems, [
    `${CHART_RUNTIME}/${RUNTIME_FILES.openscript}: threw while it loaded: no`,
  ])

  // the phone's indicator worker is not the TV's: a file the generator does not write fails
  const worker = await checkChartRuntime(
    withRuntime({ extra: { 'indicator-worker-2.7.5.js': 'globalThis.OpenAlgoChartWorker=""' } }),
  )
  assert.deepEqual(worker.problems, [
    `${CHART_RUNTIME}/indicator-worker-2.7.5.js is not a generated runtime file`,
  ])
})

test('a chartDom over 2,330,000 fails the budget', () => {
  const cfg = {
    growth: 0.05,
    limits: { android: 7000000, chartDom: 2330000, chartRuntime: 742835 },
    baseline: { android: null, chartDom: null, chartRuntime: null },
  }
  const r = compare({ android: 1, chartDom: 2330001 }, cfg)
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /chartDom: 2330001 FAIL, over the 2330000 byte limit/)
  assert.equal(compare({ android: 1, chartDom: 2330000 }, cfg).ok, true)
})
