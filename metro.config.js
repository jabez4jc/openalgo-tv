// `~/x` is the app's src/x.
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const root = __dirname
const appSrc = path.join(root, 'src')

const config = getDefaultConfig(root)

// On web (Tizen design D3) expo-router's entry is the app's own, which starts the router at '/'
// for a page opened from file: (src/tv-web/entry.tsx); Android's entry is unchanged.
const WEB_ENTRY = path.join(appSrc, 'tv-web', 'entry.tsx')

const upstream = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && moduleName === 'expo-router/entry-classic') {
    return { type: 'sourceFile', filePath: WEB_ENTRY }
  }
  const resolve = upstream ?? context.resolveRequest
  if (moduleName.startsWith('~/')) {
    return resolve(context, path.join(appSrc, moduleName.slice(2)), platform)
  }
  return resolve(context, moduleName, platform)
}

// What Chromium 85 lacks (src/tv-web/polyfills.ts), before React Native's and Expo's setup run. Metro
// runs only the modules in the bundle's graph: the web entry imports it, Android's bundle has none.
const POLYFILLS = path.join(appSrc, 'tv-web', 'polyfills.ts')
const runBefore = config.serializer.getModulesRunBeforeMainModule
config.serializer.getModulesRunBeforeMainModule = (entry) => [POLYFILLS, ...runBefore(entry)]

module.exports = config
