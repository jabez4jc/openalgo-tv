// The web entry (Tizen design D3, plan T1 task 1): metro.config.js resolves expo-router's
// entry-classic here on web, so Android's entry is unchanged. Tizen opens the app from a file: URL,
// where history may not change the path (a SecurityError) and the path is the package's place on
// disk, not a route. The router starts at '/', and history writes are no-ops there, so navigation
// lives in memory and Back never pops a browser entry. A Back no screen takes goes back a route, as
// expo-router's own listener does on Android; on the first route it leaves the app. On Tizen the
// remote's media, channel and Info keys reach the app once registered (Tizen plan T2, task 4). The
// layout's size, TV or Monitor (src/ui/tv/screenSize.web.ts), is set before the first render.
// jitless and the polyfills by name, never bare: Expo's tree shaking (on in CI) drops a module whose
// bindings nothing uses, as it once dropped the chart page's prelude (src/dom/web/prelude.ts). The
// polyfills run before any module all the same (metro.config.js), and jitless before the app's.
import { JITLESS } from './jitless'
import { POLYFILLS } from './polyfills'
import '@expo/metro-runtime'
import { ExpoRoot, router } from 'expo-router'
import { ctx } from 'expo-router/_ctx'
import { renderRootComponent } from 'expo-router/build/renderRootComponent'
import { Head } from 'expo-router/head'
import { applyScreen, storedScreen } from '~/ui/tv/screenSize.web'
import { registerKeys } from './keys'
import { BackHandler, onUnhandledBack } from './remote'

if (typeof document !== 'undefined')
  document.documentElement.dataset.oaWeb = `${POLYFILLS}+${JITLESS}`

// The size chosen in Settings (TV unless Monitor), before the first render lays anything out
applyScreen(storedScreen())

type Tizen = { tvinputdevice?: { registerKey(name: string): void } }
registerKeys((globalThis as { tizen?: Tizen }).tizen?.tvinputdevice)

if (typeof location !== 'undefined' && location.protocol === 'file:') {
  const none = () => {}
  history.pushState = none
  history.replaceState = none
  history.go = none
}

onUnhandledBack(() => (router.canGoBack() ? router.back() : BackHandler.exitApp()))

function App() {
  return (
    <Head.Provider>
      <ExpoRoot context={ctx} location="/" />
    </Head.Provider>
  )
}

renderRootComponent(App)
