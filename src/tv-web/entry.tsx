// The web entry (Tizen design D3, plan T1 task 1): metro.config.js resolves expo-router's
// entry-classic here on web, so Android's entry is unchanged. Tizen opens the app from a file: URL,
// where history may not change the path (a SecurityError) and the path is the package's place on
// disk, not a route. The router starts at '/', and history writes are no-ops there, so navigation
// lives in memory and Back never pops a browser entry.
import '@expo/metro-runtime'
import { ExpoRoot } from 'expo-router'
import { ctx } from 'expo-router/_ctx'
import { renderRootComponent } from 'expo-router/build/renderRootComponent'
import { Head } from 'expo-router/head'

if (typeof location !== 'undefined' && location.protocol === 'file:') {
  const none = () => {}
  history.pushState = none
  history.replaceState = none
  history.go = none
}

function App() {
  return (
    <Head.Provider>
      <ExpoRoot context={ctx} location="/" />
    </Head.Provider>
  )
}

renderRootComponent(App)
