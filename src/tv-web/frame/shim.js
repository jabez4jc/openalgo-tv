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
