// Install the OpenAlgo TV APK on a TV over the network:
//   node scripts/install-tv.mjs <tv-ip[:port]> <apk>
// The TV needs USB debugging on (Settings, System, About: press the Android TV OS build seven times;
// then Developer options, USB debugging). Accept "Allow debugging?" on the TV the first time.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The adb commands that connect to the TV and install the APK. Pure; the CLI runs them. */
export function adbSteps(host, apk) {
  const address = String(host ?? '').trim()
  if (address === '') throw new Error("Give the TV's address, for example 192.168.1.9")
  const target = address.includes(':') ? address : `${address}:5555`
  return [
    ['adb', 'connect', target],
    ['adb', '-s', target, 'install', '-r', apk],
  ]
}

function main(argv) {
  const [host, apk] = argv
  if (!apk) {
    console.error('Usage: node scripts/install-tv.mjs <tv-ip[:port]> <apk>')
    return 2
  }
  if (!existsSync(apk)) {
    console.error(`No such file: ${apk}`)
    return 2
  }
  let steps
  try {
    steps = adbSteps(host, apk)
  } catch (error) {
    console.error(error.message)
    return 2
  }
  for (const [cmd, ...args] of steps) {
    console.log(`$ ${cmd} ${args.join(' ')}`)
    const result = spawnSync(cmd, args, { stdio: 'inherit' })
    if (result.error) {
      console.error(`Could not run ${cmd}: ${result.error.message}`)
      return 1
    }
    if (result.status !== 0) return result.status ?? 1
  }
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
