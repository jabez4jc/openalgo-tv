// `node scripts/export-web.mjs`: the web export Tizen opens from a file: URL (Tizen plan T1, task 1),
// into dist-web. Expo writes root paths (/_expo/static/js/web/...), which from file: are the disk's
// root, so the page's own paths become relative. The export is one bundle (app.config.ts turns
// async routes off on web), so no chunk is fetched by a root path later. The export fails on what
// Tizen 6.5's Chromium 85 cannot run (scripts/chromium85.mjs).
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { polyfilled, problems } from './chromium85.mjs'

/** The page's root paths (src="/..." and href="/...") made relative to the page. */
export function relativePaths(html) {
  return html.replace(/\b(src|href)="\/(?!\/)/g, '$1="./')
}

/** The `npx` arguments of the one web export: cold, into `outDir`. */
export function expoWebArgs(outDir) {
  return ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', outDir]
}

function main() {
  const out = resolve('dist-web')
  const r = spawnSync('npx', expoWebArgs(out), { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`expo export (web) exited ${r.status}`)
  const page = join(out, 'index.html')
  writeFileSync(page, relativePaths(readFileSync(page, 'utf8')))
  const filled = polyfilled(readFileSync(resolve('src/tv-web/polyfills.ts'), 'utf8'))
  const js = join(out, '_expo', 'static', 'js', 'web')
  const found = readdirSync(js)
    .filter((f) => f.endsWith('.js'))
    .flatMap((f) => problems(readFileSync(join(js, f), 'utf8'), filled).map((p) => `${f}: ${p}`))
  if (found.length > 0) throw new Error(`Chromium 85 cannot run the export:\n${found.join('\n')}`)
  console.log(`Exported: ${out}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
