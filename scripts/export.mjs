// `npm run export`: the Android bundle plus the DOM page, into dist-export, then the chart runtime
// file beside the page. OpenAlgo TV builds for Android alone, so there is no iOS export to merge.
// `--clear` makes the run cold. The tree-shaking flags come from the environment (the package
// script and CI set them), so the export measures what the APK ships.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function files(dir, base = dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1)],
  )
}

/** The chart runtime file (the phone's chart sync design 11.3) beside the DOM page, in
 *  `<out>/www.bundle/chart-runtime/`, as Expo's embed export puts public/ there for a native build
 *  (exportEmbedAsync.js:281-282): `expo export` copies public/ to the output's root only. */
export function copyChartRuntime(root, outDir) {
  const from = join(root, 'public', 'chart-runtime')
  const to = join(outDir, 'www.bundle', 'chart-runtime')
  if (!existsSync(from))
    throw new Error('public/chart-runtime is missing: node scripts/gen-chart-runtime.mjs')
  if (!existsSync(join(outDir, 'www.bundle'))) throw new Error(`${outDir} holds no www.bundle`)
  rmSync(to, { recursive: true, force: true })
  cpSync(from, to, { recursive: true })
  return files(to).sort()
}

/** The `npx` arguments of the one export: Android, cold, into `outDir`. */
export function expoExportArgs(outDir) {
  return ['expo', 'export', '--clear', '--platform', 'android', '--output-dir', outDir]
}

function main() {
  const out = resolve('dist-export')
  const r = spawnSync('npx', expoExportArgs(out), { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`expo export (android) exited ${r.status}`)
  copyChartRuntime(resolve('.'), out)
  console.log(`Exported: ${out}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
