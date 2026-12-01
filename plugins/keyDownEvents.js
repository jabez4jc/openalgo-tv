// ReactFeatureFlags.enableKeyDownEvents = true, first thing in the generated MainApplication.kt's
// onCreate.
//
// react-native-tvos 0.88.1 sends a remote key to useTVEventHandler on its key up only unless this
// flag is set (ReactAndroidHWInputDeviceHelper.shouldDispatchEvent: a key down goes to JS only with
// the flag, or as a long press's `longLeft` and the like). The chart's remote acts on key downs
// (src/features/chart/remote.ts keyOf, design 6.2: the focus engine moves on the key down, and so
// must the chart), so without it no arrow inside a pane, no Menu and no Play/Pause ever reached
// the chart on the TV (Task 8 fix round 1). With it each press is a key down (0) and a key up (1),
// and keyOf takes the key down only. The flag is read at each key, so setting it in onCreate is in
// time for every key the app sees.

const IMPORT = 'import com.facebook.react.config.ReactFeatureFlags'
const LINE = 'ReactFeatureFlags.enableKeyDownEvents = true'
const ON_CREATE = /( *)override fun onCreate\(\) \{\n( *)super\.onCreate\(\)\n/

function applyKeyDownEvents(src, language) {
  if (language !== 'kt') {
    throw new Error(`MainApplication is ${language}: the key down flag is written for Kotlin only`)
  }
  if (src.includes(LINE)) return src
  const at = ON_CREATE.exec(src)
  if (at === null) {
    throw new Error('MainApplication.kt has no onCreate() { super.onCreate() } to set the flag in')
  }
  const end = at.index + at[0].length
  const body = `${src.slice(0, end)}${at[2]}${LINE}\n${src.slice(end)}`
  const firstImport = /^import .*\n/m.exec(body)
  if (firstImport === null) throw new Error('MainApplication.kt has no imports')
  const after = firstImport.index + firstImport[0].length
  return `${body.slice(0, after)}${IMPORT}\n${body.slice(after)}`
}

module.exports = { applyKeyDownEvents, IMPORT, LINE }
