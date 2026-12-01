// The navigation lock (the phone's chart sync design 12.6; TV design 6.1: "every link is refused,
// the WebView is never focusable and locked to its bundle"; defence in depth). @expo/dom-webview
// lets page code navigate the WebView anywhere with the bridge attached: Android has no
// shouldOverrideUrlLoading and injects its scripts at every onPageStarted. This applies exact-text
// edits to the pinned version's Android source (DomWebView.kt) so that the page can only ever be
// the bundle the view was given:
//
// - shouldOverrideUrlLoading cancels every URL but the bundle's (its fragment aside),
//   onPageStarted and onPageFinished inject nothing on another URL, and both bridge entries
//   (postMessage's dispatch, the eval bridge) drop a call made off the bundle (the phone's edits);
// - and, for the TV's remote, the WebView never takes D-pad focus: the host view blocks focus for
//   its descendants and is not focusable itself, and the WebView is focusable neither by key nor by
//   touch. Native's views keep the focus; the page is driven by native's commands.
//
// The phone's iOS edits are not here: OpenAlgo TV builds for Android alone. It refuses to run,
// writing nothing, on another package or version, on a source whose text is not exactly what an
// edit expects (each must be found once), or on a source that leaves the directory. A copy patched
// already is left alone. It writes only the directory it is given: CI's Android TV job runs it on
// its own checkout's node_modules before the build; it is never a postinstall, and a worktree never
// runs it on its shared node_modules (the test patches a copy).
//
//   node scripts/patch-dom-webview.mjs node_modules/@expo/dom-webview
import { readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGE = '@expo/dom-webview'
export const PINNED = '58.0.2'
export const MARKER = 'openalgo-tv: navigation lock'
export const ANDROID = 'android/src/main/java/expo/modules/webview/DomWebView.kt'

export class PatchRefused extends Error {
  constructor(message) {
    super(message)
    this.name = 'PatchRefused'
  }
}

/** One edit: `find` must occur exactly once in the file as shipped; `replace` takes its place. */
const KOTLIN = [
  {
    find: 'import android.webkit.RenderProcessGoneDetail\n',
    replace:
      'import android.webkit.RenderProcessGoneDetail\nimport android.webkit.WebResourceRequest\n',
  },
  {
    find: '  private var source: DomWebViewSource? = null\n',
    replace: `  private var source: DomWebViewSource? = null

  // ${MARKER} (chart sync design 12.6 in openalgo-mobile). The page may only ever be
  // the bundle this view was given: any other navigation is cancelled, no script is injected into
  // another page, and the bridge drops what a page off the bundle sends.
  @Volatile private var onBundle = false

  private fun isBundleUrl(url: String?): Boolean {
    val bundle = source?.uri ?: return false
    if (url == null) return false
    return url.substringBefore('#') == bundle.substringBefore('#')
  }
`,
  },
  {
    find: '  init {\n    this.webView = createWebView()\n',
    replace: `  init {
    // ${MARKER}: the TV remote's D-pad focus never enters the page. This view blocks
    // focus for its children and takes none itself; native's views keep it.
    descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    isFocusable = false
    this.webView = createWebView()
`,
  },
  {
    find: '  fun dispatchMessageEvent(message: String) {\n    webView.post {\n',
    replace:
      '  fun dispatchMessageEvent(message: String) {\n    webView.post {\n      if (!onBundle || !isBundleUrl(webView.url)) return@post\n',
  },
  {
    find: '    if (!useExpoModulesBridge) {\n',
    replace: '    if (!useExpoModulesBridge || !onBundle) {\n',
  },
  {
    find: '    return WebView(context).apply {\n      setBackgroundColor(Color.TRANSPARENT)\n',
    replace: `    return WebView(context).apply {
      setBackgroundColor(Color.TRANSPARENT)
      // ${MARKER}: the WebView never takes D-pad focus, by key or by touch.
      isFocusable = false
      isFocusableInTouchMode = false
`,
  },
  {
    find: `  private fun createWebViewClient() = object : WebViewClient() {
    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
      super.onPageStarted(view, url, favicon)
`,
    replace: `  private fun createWebViewClient() = object : WebViewClient() {
    // ${MARKER}: the page's own navigations (a link, location, window.open, a form,
    // a meta refresh) to anything but the bundle are cancelled; the view's own loadUrl never
    // comes here.
    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
      return !this@DomWebView.isBundleUrl(request?.url?.toString())
    }

    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
      super.onPageStarted(view, url, favicon)
      this@DomWebView.onBundle = this@DomWebView.isBundleUrl(url)
      if (!this@DomWebView.onBundle) return
`,
  },
  {
    find: `    override fun onPageFinished(view: WebView?, url: String?) {
      super.onPageFinished(view, url)
`,
    replace: `    override fun onPageFinished(view: WebView?, url: String?) {
      super.onPageFinished(view, url)
      if (!this@DomWebView.isBundleUrl(url)) return
`,
  },
]

export const EDITS = { [ANDROID]: KOTLIN }

const count = (text, part) => text.split(part).length - 1

/** The file's real path, refused when it is not inside the package's directory. */
function inside(root, rel) {
  let real
  try {
    real = realpathSync(join(root, rel))
  } catch {
    throw new PatchRefused(`${rel}: not found in ${root}`)
  }
  const r = relative(root, real)
  if (r === '' || r.startsWith('..') || isAbsolute(r)) {
    throw new PatchRefused(`${rel}: resolves outside ${root}`)
  }
  return real
}

/**
 * Patches the @expo/dom-webview package at `dir` in place. Returns `{status: 'patched'}` with the
 * files written, or `{status: 'already'}` for a copy that carries the lock; throws PatchRefused,
 * having written nothing, otherwise.
 */
export function patchDomWebView(dir) {
  const root = realpathSync(resolve(dir))
  let pkg
  try {
    pkg = JSON.parse(readFileSync(join(inside(root, 'package.json')), 'utf8'))
  } catch (e) {
    throw e instanceof PatchRefused ? e : new PatchRefused(`${root}: no readable package.json`)
  }
  if (pkg.name !== PACKAGE) throw new PatchRefused(`${root} is not ${PACKAGE} (${pkg.name})`)
  if (pkg.version !== PINNED) {
    throw new PatchRefused(
      `${PACKAGE} ${pkg.version} is not the pinned ${PINNED}: check the navigation lock's edits against the new sources first`,
    )
  }
  const files = Object.entries(EDITS).map(([rel, edits]) => {
    const path = inside(root, rel)
    return { rel, path, edits, text: readFileSync(path, 'utf8') }
  })
  const marked = files.filter((f) => f.text.includes(MARKER))
  if (marked.length === files.length) return { status: 'already', files: [] }
  if (marked.length > 0) {
    throw new PatchRefused(`${marked[0].rel} carries the lock and another source does not`)
  }
  // every edit of every file is checked before anything is written
  const out = files.map((f) => {
    let text = f.text
    for (const [i, e] of f.edits.entries()) {
      const n = count(text, e.find)
      if (n !== 1) {
        throw new PatchRefused(
          `${f.rel}: edit ${i + 1} expects its text once and found it ${n} times: the source changed`,
        )
      }
      text = text.replace(e.find, () => e.replace)
    }
    return { ...f, text }
  })
  for (const f of out) {
    const tmp = `${f.path}.lock-tmp`
    writeFileSync(tmp, f.text)
    renameSync(tmp, f.path)
  }
  return { status: 'patched', files: out.map((f) => f.rel) }
}

function main(argv) {
  const dir = argv[0]
  if (!dir || argv.length > 1) {
    console.error(
      'usage: node scripts/patch-dom-webview.mjs <path to node_modules/@expo/dom-webview>',
    )
    return 2
  }
  try {
    const r = patchDomWebView(dir)
    if (r.status === 'already') console.log(`navigation lock: ${dir} is patched already`)
    else for (const f of r.files) console.log(`navigation lock: patched ${f}`)
    return 0
  } catch (e) {
    console.error(`navigation lock: refused. ${e instanceof Error ? e.message : String(e)}`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
