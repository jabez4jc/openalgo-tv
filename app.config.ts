import type { ConfigContext, ExpoConfig } from 'expo/config'
import pkg from './package.json'

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'OpenAlgo TV',
  slug: 'openalgo-tv',
  version: pkg.version,
  scheme: 'openalgo-tv',
  orientation: 'landscape',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'dark',
  android: {
    package: 'in.openalgo.tv',
    // One more for each release (design section 12): 0.1.0 was 1, 0.1.1 was 2, 0.1.2 is 3. Google
    // Play and the GitHub APK share it (one build, one key), so it goes up once per release.
    versionCode: 3,
    allowBackup: false,
    // The app never records (in-app voice search was removed, ruling M2-R21): the microphone is
    // blocked should any library ask for it. The rest are added by libraries and used by nothing.
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
    // The white OpenAlgo mark on black; the images arrive with the brand task.
    adaptiveIcon: {
      backgroundColor: '#000000',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
  },
  plugins: [
    // One web bundle: Tizen opens the web export from file:, where a route chunk fetched by its
    // root path would miss (Tizen plan T1, task 1). Android has no async routes either way.
    ['expo-router', { asyncRoutes: { web: false } }],
    [
      'expo-splash-screen',
      {
        backgroundColor: '#000000',
        image: './assets/images/splash-icon.png',
        imageWidth: 200,
      },
    ],
    [
      '@react-native-tvos/config-tv',
      { isTV: true, androidTVRequired: true, androidTVBanner: './assets/images/tv-banner.png' },
    ],
    // GWP-ASan off: its free-site stack walk faults on Hermes' own stacks (plugins/gwpAsan.js)
    './plugins/withGwpAsanNever',
    // The remote's key downs reach JS, not only its key ups (plugins/keyDownEvents.js)
    './plugins/withKeyDownEvents',
    // The OpenAlgo release key when CI gives a keystore, else the debug key (design section 12)
    './plugins/withReleaseSigning',
    // Plain HTTP to an OpenAlgo server on the LAN (design 3); the URL rule in app code gates the rest.
    ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
})
