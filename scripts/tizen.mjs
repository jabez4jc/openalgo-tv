// `npm run tizen`: OpenAlgo TV for Samsung Tizen (Tizen design; T2 plan, tasks 3 and 4), from the
// web export (dist-web, `npm run export:web`) and the Android export's chart page (dist-export,
// `npm run export`), into dist-tizen/app and dist-tizen/OpenAlgoTV.wgt with its .sha256.
//
// The chart page runs in a sandboxed srcdoc frame (D4), which loads no file, so its document holds
// every script inline: the Chromium 85 polyfills, the frame's shim, the OpenScript runtime, the
// page's own scripts and its bundle. The app's policy allows each by its SHA-256 and nothing else
// inline; it is the config's <tizen:content-security-policy> and, the same text, the index's
// <meta>, so a desktop browser enforces what the TV does. The .wgt is unsigned: Apps2Samsung signs
// it with the trader's own certificate for their TV (D5).
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { polyfilled, problems } from './chromium85.mjs'
import { RUNTIME_FILES } from './gen-chart-runtime.mjs'
import { domPages } from './lib/dom-export.mjs'
import { packWgt } from './tizen-probe.mjs'

/** `text`, unless it would end its <script> early, open a comment that changes how the rest is
 *  parsed, or carry a character the HTML parser rewrites (so the hash would not match). */
export function inlineSafe(name, text) {
  const bad = /<\/script|<!--|\r|\0/i.exec(text)
  if (bad) throw new Error(`${name} cannot be inlined: it holds ${JSON.stringify(bad[0])}`)
  return text
}

/** The policy's source for a script: the SHA-256 of its UTF-8 text. */
export const cspHash = (text) =>
  `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

const BUNDLE = /<script src="\.\/([^"]+\.js)" defer><\/script>/g
const INLINE = /<script>([\s\S]*?)<\/script>/g
const tag = (text) => `<script>${text}</script>`

/** The chart page as one document: `before` first, then the page's own inline scripts, then its
 *  bundle (`read(file)`) inline where it was loaded. Returns the html and its scripts in order. */
export function frameDocument(page, read, before) {
  if (/<link\b[^>]*\brel="stylesheet"/.test(page)) {
    throw new Error('the chart page links a stylesheet, which a srcdoc frame cannot load')
  }
  const bundles = [...page.matchAll(BUNDLE)]
  if (bundles.length !== 1) {
    throw new Error(`the chart page must load one bundle, not ${bundles.length}`)
  }
  const [whole, file] = bundles[0]
  // replacer functions throughout: a `$` in the code is not a pattern
  let html = page.replace(whole, () => tag(inlineSafe(file, read(file))))
  const ours = before.map((s, i) => tag(inlineSafe(`frame script ${i + 1}`, s))).join('\n')
  const first = html.indexOf('<script>')
  html =
    first === -1
      ? html.replace('</body>', () => `${ours}\n</body>`)
      : `${html.slice(0, first)}${ours}\n${html.slice(first)}`
  const scripts = [...html.matchAll(INLINE)].map((m) => m[1])
  // the text between the inline scripts: code may spell "<script" in a string
  if (/<script\b/.test(html.replace(INLINE, ''))) {
    throw new Error('the chart page has a script that is neither inline nor its bundle')
  }
  return { html, scripts }
}

/** The app's policy: its own files, the frame's scripts by hash, any OpenAlgo server (the trader
 *  types its address), and no inline script, eval, worker or plugin. */
export function appPolicy(hashes) {
  return [
    "default-src 'self' file:",
    `script-src 'self' file: ${hashes.join(' ')}`,
    "style-src 'self' file: 'unsafe-inline'",
    "img-src 'self' file: data: blob:",
    "font-src 'self' file: data:",
    'connect-src http: https: ws: wss:',
    "media-src 'none'",
    "object-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

const attr = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
const VIEWPORT = /<meta name="viewport"[^>]*>/
const CHARSET = /<meta charset="utf-8"\s*\/?>/i

/** The web export's index for Tizen: the policy right after the charset (which must stay in the
 *  first 1024 bytes), before anything it governs; 960 CSS px wide, so the TV scales the 960x540
 *  layout to its screen (Samsung's "Managing Screen Resolution"); Samsung's product API (the
 *  screensaver) and the frame's document before the app's bundle. */
export function tizenIndex(index, policy) {
  if (!VIEWPORT.test(index)) throw new Error('the web export has no viewport <meta> to replace')
  if (!CHARSET.test(index)) throw new Error('the web export has no charset <meta> to follow')
  const scripts =
    '<script src="$WEBAPIS/webapis/webapis.js"></script>\n<script src="./chart-frame.js"></script>\n'
  const first = index.indexOf('<script')
  if (first === -1) throw new Error('the web export loads no script')
  return `${index.slice(0, first)}${scripts}${index.slice(first)}`
    .replace(VIEWPORT, () => '<meta name="viewport" content="width=960, user-scalable=no" />')
    .replace(
      CHARSET,
      (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${attr(policy)}" />`,
    )
}

const xml = (s) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** tizen/app/config.xml with the version (Tizen takes x.y.z) and the policy. */
export function configXml(template, { version, policy }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`version ${version} is not x.y.z`)
  return template
    .replaceAll('{{VERSION}}', () => version)
    .replaceAll('{{POLICY}}', () => xml(policy))
}

/** src/tv-web/polyfills.ts as a plain script for the frame, which no bundler builds. */
export function polyfillScript(source) {
  const out = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
  }).outputText
  return `(function (exports) {\n${out}\n})({});\n`
}

function files(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort()
}

/** Builds the app into `out` from the exports at `web` and `android`, and packs it into `wgt`. */
export function buildTizen({ root, web, android, out, wgt }) {
  const www = join(android, 'www.bundle')
  const page = domPages(android).find((p) => p.marker === 'chartDom')
  if (!page) throw new Error(`no chart page in ${www}: run npm run export`)
  const polyfills = readFileSync(join(root, 'src', 'tv-web', 'polyfills.ts'), 'utf8')
  const before = [
    polyfillScript(polyfills),
    readFileSync(join(root, 'src', 'tv-web', 'frame', 'shim.js'), 'utf8'),
    readFileSync(join(www, 'chart-runtime', RUNTIME_FILES.openscript), 'utf8'),
  ]
  const { html, scripts } = frameDocument(
    page.html,
    (f) => readFileSync(join(www, f), 'utf8'),
    before,
  )
  const filled = polyfilled(polyfills)
  const found = scripts.flatMap((s, i) =>
    problems(s, filled).map((p) => `frame script ${i + 1}: ${p}`),
  )
  if (found.length) throw new Error(`Chromium 85 cannot run the chart frame:\n${found.join('\n')}`)

  const policy = appPolicy(scripts.map(cspHash))
  rmSync(out, { recursive: true, force: true })
  cpSync(web, out, { recursive: true })
  // the runtime is in the frame's document; Expo's export metadata is for its own tools
  rmSync(join(out, 'chart-runtime'), { recursive: true, force: true })
  rmSync(join(out, 'metadata.json'), { force: true })
  writeFileSync(join(out, 'chart-frame.js'), `window.OA_CHART_FRAME = ${JSON.stringify(html)}\n`)
  const index = join(out, 'index.html')
  writeFileSync(index, tizenIndex(readFileSync(index, 'utf8'), policy))
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const template = readFileSync(join(root, 'tizen', 'app', 'config.xml'), 'utf8')
  writeFileSync(join(out, 'config.xml'), configXml(template, { version, policy }))
  copyFileSync(join(root, 'assets', 'images', 'icon.png'), join(out, 'icon.png'))
  return { files: files(out), wgt: packWgt(out, wgt) }
}

function main() {
  const web = resolve('dist-web')
  const android = resolve('dist-export')
  if (!existsSync(join(web, 'index.html'))) throw new Error('no dist-web: run npm run export:web')
  const wgt = resolve('dist-tizen', 'OpenAlgoTV.wgt')
  const built = buildTizen({
    root: resolve('.'),
    web,
    android,
    out: resolve('dist-tizen', 'app'),
    wgt,
  })
  const bytes = readFileSync(built.wgt)
  const digest = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(`${wgt}.sha256`, `${digest}  ${basename(wgt)}\n`)
  console.log(`Built ${wgt} (${bytes.length} B, ${built.files.length} files)\nsha256 ${digest}`)
  console.log('Install it with Apps2Samsung (Custom WGT / TPK), which signs it for your TV.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
