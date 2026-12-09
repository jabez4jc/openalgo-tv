// The chart frame's half of the bridge on Tizen (Tizen design D4; T2 plan, task 1). On Android the
// chart page runs in a WebView that gives it `ReactNativeWebView`, and native reaches it with
// injectJavaScript. On Tizen it runs in a sandboxed srcdoc frame, which this script, its first,
// gives the same object; what native would inject comes from the app as postMessage data, and
// becomes the call Expo's injected script makes (expo/src/dom/injection.ts getInjectEventScript,
// webview-wrapper.tsx's ref proxy), with no eval. The app's policy allows this text by its hash,
// so it never changes with the props: those come in the frame's name. Plain ES2019, run as is.
// The name also carries the app page's pixel ratio, its viewport's zoom included (ChartFrame's
// pagePixels): the frame's own ratio leaves the zoom out, and the chart sizes its canvases by it.
;(() => {
  const app = window.parent
  try {
    const ratio = JSON.parse(window.name).pixelRatio
    if (typeof ratio === 'number' && ratio > window.devicePixelRatio)
      window.devicePixelRatio = ratio
  } catch {}
  // Chromium 85 (Tizen 6.5) drops a whole rule that uses :is() (Chrome 88) and ignores inset (Chrome
  // 87), and the chart library's stylesheets use both: a maximized pane kept its half of the grid
  // beside an empty one (M70B, 10 Dec). Each <style> is rewritten as it arrives or changes: :is()
  // becomes :-webkit-any(), which Chromium 85 takes for compound selectors (the library's; any
  // other is dropped, as it was), and inset its four sides. :has() and @container have no stand-in.
  const SIDES = ['top', 'right', 'bottom', 'left']
  const sides = (all, before, value) => {
    // ponytail: values split on spaces, so one with a function (calc) is left as it is
    if (value.includes('(')) return all
    const important = /!important\s*$/.test(value) ? ' !important' : ''
    const [t, r = t, b = t, l = r] = value
      .replace(/!important\s*$/, '')
      .trim()
      .split(/\s+/)
    return before + [t, r, b, l].map((v, i) => `${SIDES[i]}: ${v}${important}`).join('; ')
  }
  const fixStyle = (el) => {
    const css = el.textContent
    const fixed = css
      .replace(/:is\(/g, ':-webkit-any(')
      .replace(/(^|[{;\s])inset\s*:\s*([^;}]+?)(?=\s*[;}]|$)/g, sides)
    if (fixed !== css) el.textContent = fixed
  }
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.target.nodeName === 'STYLE') fixStyle(r.target)
      for (const n of r.addedNodes) if (n.nodeName === 'STYLE') fixStyle(n)
    }
  }).observe(document, { childList: true, subtree: true })
  window.ReactNativeWebView = {
    postMessage: (message) => app.postMessage(String(message), '*'),
    injectedObjectJson: () => window.name,
  }
  window.addEventListener('message', (e) => {
    if (e.source !== app) return
    const d = e.data
    if (d === null || typeof d !== 'object') return
    if ('event' in d) {
      window.dispatchEvent(new CustomEvent('$$dom_event', { detail: d.event }))
      return
    }
    const ref = window._domRefProxy
    if (typeof d.call === 'string' && ref && typeof ref[d.call] === 'function') {
      ref[d.call](...(Array.isArray(d.args) ? d.args : []))
    }
  })
})()
