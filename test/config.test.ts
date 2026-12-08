import type { ConfigContext } from 'expo/config'
import createConfig from '../app.config'

const config = createConfig({ config: {} } as ConfigContext)

describe('app.config', () => {
  it('is the TV app', () => {
    expect(config.android?.package).toBe('in.openalgo.tv')
    expect(config.name).toBe('OpenAlgo TV')
    // 0.1.2 installs over 0.1.1 (version code 2), from GitHub or Google Play: design section 12
    expect(config.version).toBe('0.1.2')
    expect(config.android?.versionCode).toBe(3)
    expect(config.scheme).toBe('openalgo-tv')
    expect(config.android?.allowBackup).toBe(false)
  })

  it('builds for TV', () => {
    expect(config.plugins).toContainEqual([
      '@react-native-tvos/config-tv',
      { isTV: true, androidTVRequired: true, androidTVBanner: './assets/images/tv-banner.png' },
    ])
  })

  it('never asks for the microphone (no voice search in the app, ruling M2-R21)', () => {
    expect(config.android?.blockedPermissions).toContain('android.permission.RECORD_AUDIO')
  })
})
