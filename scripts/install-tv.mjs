// Install the OpenAlgo TV APK on a TV over the network:
//   node scripts/install-tv.mjs <tv-ip[:port]> <apk>
// It runs `adb connect` and then `adb -s <tv> install -r`, so a phone plugged in too is left alone.
// The TV's IP address is under Settings, Network & Internet (Network on older TVs). The TV needs
// USB debugging on, once, by the menu its Settings shows: Settings, Device Preferences, About:
// press Build seven times, then Device Preferences, Developer options, USB debugging; or Settings,
// System, About: press Android TV OS build seven times, then System, Developer options, USB
// debugging. Some TVs also need Network debugging on in Developer options. Accept "Allow
// debugging?" on the TV; until it is accepted the connect may print "failed to authenticate":
// accept it, then run this again.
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
