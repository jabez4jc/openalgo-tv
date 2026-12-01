// In-app voice search was removed at the owner's request (2026-12-01, ruling M2-R21): symbols are
// typed with the TV keyboard, whose own dictation (if it has one) still fills the field. Nothing of
// it may come back unnoticed: no local voice module, no RecognizerIntent query and no handling of
// the remote's search or microphone key in any native source, manifest, config plugin or app file.
// The app still never asks for the microphone: its config blocks RECORD_AUDIO should any library
// add it, and CI's APK check refuses RECORD_AUDIO in aapt's report and in the merged manifest, and
// a RecognizerIntent query in the merged manifest (the merged manifest exists only in CI's build).
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8')

/** Every file under a folder, by its path from the repository's root; none for a missing folder. */
const filesUnder = (dir) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f))
    : []

/** What starts voice input or takes the remote's search or microphone key. */
const VOICE = /RecognizerIntent|RECOGNIZE_SPEECH|KEYCODE_SEARCH|KEYCODE_VOICE_ASSIST|onSearchKey/

test('the local voice module is gone', () => {
  assert.equal(existsSync(join(root, 'modules', 'voice-input')), false)
})

test('no native source, manifest or config plugin starts voice input, records, or names RECORD_AUDIO', () => {
  const sources = [...filesUnder('modules'), ...filesUnder('plugins')].filter((f) =>
    /\.(xml|kt|java|js|gradle|json)$/.test(f),
  )
  for (const f of sources) {
    const text = read(f)
    assert.doesNotMatch(text, VOICE, f)
    assert.doesNotMatch(text, /RECORD_AUDIO/, f)
    // SpeechRecognizer and AudioRecord record in the app's own process, which needs the permission
    assert.doesNotMatch(text, /SpeechRecognizer|AudioRecord|MediaRecorder|requestPermissions/, f)
  }
})

test('no app file imports the voice module or listens for the search key', () => {
  const files = [...filesUnder('src'), 'app.config.ts'].filter((f) => /\.(ts|tsx)$/.test(f))
  assert.ok(files.some((f) => f.endsWith('SearchScreen.tsx')))
  for (const f of files) {
    const text = read(f)
    assert.doesNotMatch(text, /modules\/voice-input/, f)
    assert.doesNotMatch(text, VOICE, f)
  }
})

test("the app's config blocks RECORD_AUDIO, so no library can merge it in", () => {
  const config = read('app.config.ts')
  const blocked = /blockedPermissions:\s*\[([^\]]*)\]/.exec(config)
  assert.ok(blocked, 'app.config.ts has no blockedPermissions')
  assert.match(blocked[1], /'android\.permission\.RECORD_AUDIO'/)
})

test("CI's APK check refuses RECORD_AUDIO in aapt's report and the merged manifest, and a RecognizerIntent query in the merged manifest", () => {
  const action = read('.github', 'actions', 'android-build', 'action.yml')
  assert.match(
    action,
    /if grep -qF "android\.permission\.RECORD_AUDIO" "\$WORK\/badging\.txt"; then\n\s*echo "::error::/,
  )
  assert.match(
    action,
    /if grep -qF "android\.permission\.RECORD_AUDIO" "\$WORK\/manifest\.txt"; then\n\s*echo "::error::/,
  )
  assert.match(
    action,
    /if grep -qF "android\.speech\.action\.RECOGNIZE_SPEECH" "\$WORK\/manifest\.txt"; then\n\s*echo "::error::/,
  )
  // the check that wanted the query is gone
  assert.doesNotMatch(action, /if ! grep -qF "android\.speech\.action\.RECOGNIZE_SPEECH"/)
})
