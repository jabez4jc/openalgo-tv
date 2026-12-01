const { applyKeyDownEvents, IMPORT, LINE } = require('./keyDownEvents')

// The onCreate of the MainApplication.kt that `expo prebuild` writes for Expo 58 (expo/template.tgz).
const MAIN_APPLICATION = `package in.openalgo.tv

import android.app.Application
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication

import expo.modules.ApplicationLifecycleDispatcher

class MainApplication : Application(), ReactApplication {

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }
}
`

describe('applyKeyDownEvents', () => {
  test('sets the flag first thing in onCreate, after super.onCreate(), and imports it', () => {
    const out = applyKeyDownEvents(MAIN_APPLICATION, 'kt')
    expect(IMPORT).toBe('import com.facebook.react.config.ReactFeatureFlags')
    expect(LINE).toBe('ReactFeatureFlags.enableKeyDownEvents = true')
    expect(out).toContain(
      '  override fun onCreate() {\n    super.onCreate()\n    ReactFeatureFlags.enableKeyDownEvents = true\n    loadReactNative(this)\n',
    )
    expect(out).toContain(`import android.app.Application\n${IMPORT}\n`)
    // nothing else changes
    expect(out.replace(`    ${LINE}\n`, '').replace(`${IMPORT}\n`, '')).toBe(MAIN_APPLICATION)
  })

  test('a second prebuild over the same file changes nothing', () => {
    const once = applyKeyDownEvents(MAIN_APPLICATION, 'kt')
    expect(applyKeyDownEvents(once, 'kt')).toBe(once)
  })

  test('a MainApplication without that onCreate fails the prebuild', () => {
    expect(() =>
      applyKeyDownEvents(MAIN_APPLICATION.replace('super.onCreate()', 'init()'), 'kt'),
    ).toThrow('no onCreate')
  })

  test('a Java MainApplication fails the prebuild', () => {
    expect(() => applyKeyDownEvents(MAIN_APPLICATION, 'java')).toThrow('Kotlin')
  })
})
