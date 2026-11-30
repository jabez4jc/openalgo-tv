// The adb steps that install the APK on a TV over the network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adbSteps } from './install-tv.mjs'

test('connects to port 5555 and installs the APK', () => {
  assert.deepEqual(adbSteps('192.168.1.9', 'x.apk'), [
    ['adb', 'connect', '192.168.1.9:5555'],
    ['adb', '-s', '192.168.1.9:5555', 'install', '-r', 'x.apk'],
  ])
})

test('a host with a port keeps it', () => {
  assert.deepEqual(adbSteps('192.168.1.9:37099', 'x.apk'), [
    ['adb', 'connect', '192.168.1.9:37099'],
    ['adb', '-s', '192.168.1.9:37099', 'install', '-r', 'x.apk'],
  ])
})

test('an empty host throws', () => {
  assert.throws(() => adbSteps('', 'x.apk'), /Give the TV's address/)
  assert.throws(() => adbSteps('  ', 'x.apk'), /Give the TV's address/)
})
