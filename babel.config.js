const path = require('node:path')

// babel-preset-expo is nested under expo, so resolve it from there.
const expoPreset = require.resolve('babel-preset-expo', {
  paths: [require.resolve('expo/package.json')],
})

// On web (the Tizen build, Tizen design D3) the app's screens import `react-native` from its TV
// layer: react-native-web with what react-native-tvos adds. This runs before the preset's
// babel-plugin-react-native-web, which would send each import to react-native-web's own files.
// WebView content (src/dom) and the libraries keep react-native-web.
const src = path.join(__dirname, 'src') + path.sep
const LAYER = path.join(src, 'tv-web', 'index.tsx')
const isScreen = (file) =>
  file?.startsWith(src) && !file.startsWith(path.join(src, 'dom') + path.sep) && file !== LAYER

function tvLayer() {
  const swap = (p, state) => {
    if (p.node.source?.value === 'react-native' && isScreen(state.filename)) {
      p.node.source.value = LAYER
    }
  }
  return { name: 'tv-layer', visitor: { ImportDeclaration: swap, ExportNamedDeclaration: swap } }
}

module.exports = (api) => {
  const web = api.caller((caller) => caller?.platform === 'web')
  return { presets: [expoPreset], plugins: web ? [tvLayer] : [] }
}
