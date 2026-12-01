// Voice search needs no microphone permission (TV design 5.6, ruling M2-R9): the app starts Google's
// own "Speak now" overlay with RecognizerIntent, and Google's app records. So nothing the build
// merges into the APK's manifest may declare RECORD_AUDIO: the local module's manifest asks only to
// see the recognizer, the app's config blocks the permission should any library add it, and CI's
// APK check refuses it in the merged manifest as well as in what aapt reports.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8')
const MODULE = join('modules', 'voice-input')
const MANIFEST = join(MODULE, 'android', 'src', 'main', 'AndroidManifest.xml')

/** Every file under a folder, by its path from the repository's root. */
const filesUnder = (dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f))

test("the voice module's manifest declares no permission and asks only to see the recognizer", () => {
  const xml = read(MANIFEST)
  assert.doesNotMatch(xml, /uses-permission/)
  assert.doesNotMatch(xml, /RECORD_AUDIO/)
  // Android 11 and later show an app another app's activity only when its manifest queries for it
  assert.match(
    xml,
    /<queries>\s*<intent>\s*<action android:name="android\.speech\.action\.RECOGNIZE_SPEECH"\s*\/>/,
  )
})

test('no manifest, config plugin or native source of the app names RECORD_AUDIO or records itself', () => {
  const sources = [...filesUnder('modules'), ...filesUnder('plugins')].filter((f) =>
    /\.(xml|kt|java|js|gradle)$/.test(f),
  )
  assert.ok(sources.some((f) => f.endsWith('VoiceInputModule.kt')))
  for (const f of sources) {
    const text = read(f)
    assert.doesNotMatch(text, /RECORD_AUDIO/, f)
    // SpeechRecognizer and AudioRecord record in the app's own process, which needs the permission
    assert.doesNotMatch(text, /SpeechRecognizer|AudioRecord|MediaRecorder|requestPermissions/, f)
  }
})

test("the app's config blocks RECORD_AUDIO, so no library can merge it in", () => {
  const config = read('app.config.ts')
  const blocked = /blockedPermissions:\s*\[([^\]]*)\]/.exec(config)
  assert.ok(blocked, 'app.config.ts has no blockedPermissions')
  assert.match(blocked[1], /'android\.permission\.RECORD_AUDIO'/)
})

test("CI's APK check refuses RECORD_AUDIO in aapt's report and in the APK's merged manifest", () => {
  const action = read('.github', 'actions', 'android-build', 'action.yml')
  assert.match(
    action,
    /if grep -qF "android\.permission\.RECORD_AUDIO" "\$WORK\/badging\.txt"; then/,
  )
  assert.match(
    action,
    /if grep -qF "android\.permission\.RECORD_AUDIO" "\$WORK\/manifest\.txt"; then/,
  )
})
