// The device kit's bindings on web (Tizen), in place of bindings.ts: the same browser calls, and the
// model from Samsung's product info (`webapis.productinfo`, with the productinfo privilege in
// tizen/app/config.xml). The browser names no model for a Samsung TV (expo-device's web model is
// its user agent's, which has none), so OpenAlgo web's Connected devices would list a plain
// "OpenAlgo TV". Outside a Samsung TV (the desktop check), no model.
import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'

/** As bindings.ts: a browser tab, here the browser's own window. */
export async function openInBrowserTab(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url)
}

/** As bindings.ts: the system browser. */
export async function openInSystemBrowser(url: string): Promise<void> {
  await Linking.openURL(url)
}

type ProductInfo = { getRealModel(): string }

/** The TV's full model name ("LS43BM700U"), or null when Samsung's API is not there or refuses. */
export const deviceModelName = (): string | null => {
  const info = (globalThis as { webapis?: { productinfo?: ProductInfo } }).webapis?.productinfo
  try {
    const model = info?.getRealModel()
    return typeof model === 'string' && model !== '' ? model : null
  } catch {
    return null
  }
}
