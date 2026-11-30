// expo-router turns every file under src/app into a route and bundles it into the release APK, so a
// test file there pulls Node-only imports into Metro and breaks the Android build (CI run 46447289169).
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app')

test('no test file sits under src/app', () => {
  const files = readdirSync(appDir, { recursive: true, encoding: 'utf8' })
  assert.deepEqual(
    files.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f)),
    [],
  )
})
