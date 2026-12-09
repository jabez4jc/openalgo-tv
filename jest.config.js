// babel-preset-expo is nested under expo, so resolve it from there.
const expoPreset = require.resolve('babel-preset-expo', {
  paths: [require.resolve('expo/package.json')],
})

const moduleNameMapper = { '^~/(.*)$': '<rootDir>/src/$1' }

// The node_modules packages babel compiles like app code in the dom project: openalgo-charts ships
// ESM (.mjs) only, and so does expo/dom, which a 'use dom' entry imports for
// useDOMImperativeHandle; openalgo-script (ESM only), which the chart page's tests compile
// OpenScript with.
const ESM_PACKAGES = ['openalgo-charts', 'openalgo-script', 'expo/build/dom']
const transformIgnorePatterns = [`/node_modules/(?!(${ESM_PACKAGES.join('|')})/)`]
// Built for web, as Expo exports a web page.
const webTransform = {
  '\\.[mc]?[jt]sx?$': [
    'babel-jest',
    { presets: [expoPreset], caller: { name: 'metro', bundler: 'metro', platform: 'web' } },
  ],
}

/** @type {import('jest').Config} */
module.exports = {
  // The jest-expo preset set this as the root config; inside a project it cannot set a global.
  passWithNoTests: true,
  projects: [
    {
      displayName: 'native',
      preset: 'jest-expo',
      setupFiles: ['<rootDir>/jest.setup.ts'],
      moduleNameMapper,
      testPathIgnorePatterns: [
        '/node_modules/',
        '<rootDir>/scripts/',
        // WebView content, and the contract test that runs the library, run in the "dom" project.
        '<rootDir>/src/dom/(web|chart)/',
        '<rootDir>/test/contract/',
        // the Tizen web build's TV layer runs in the "tv-web" project
        '<rootDir>/src/tv-web/',
      ],
    },
    {
      // WebView content runs in a browser: jsdom, built for web as Expo exports a DOM page. The
      // jest-expo preset cannot host jsdom (its React Native setup redefines window), and its
      // ios caller would turn a 'use dom' file into a WebView proxy.
      displayName: 'dom',
      testEnvironment: 'jsdom',
      roots: ['<rootDir>/src/dom', '<rootDir>/test/contract'],
      testMatch: [
        '<rootDir>/src/dom/{web,chart}/**/*.test.{ts,tsx}',
        '<rootDir>/test/contract/**/*.test.{ts,tsx}',
      ],
      transform: webTransform,
      transformIgnorePatterns,
      moduleNameMapper,
      globals: { __DEV__: false },
      testPathIgnorePatterns: ['/node_modules/'],
    },
    {
      // The Tizen web build's TV layer (Tizen design D3): react-native-web in a browser.
      displayName: 'tv-web',
      testEnvironment: 'jsdom',
      roots: ['<rootDir>/src/tv-web'],
      transform: webTransform,
      // react-native-web's browser build is ESM
      transformIgnorePatterns: [
        `/node_modules/(?!(${[...ESM_PACKAGES, 'react-native-web'].join('|')})/)`,
      ],
      moduleNameMapper,
      globals: { __DEV__: false },
    },
  ],
}
