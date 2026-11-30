// Where the chart page finds its runtime file (chart sync design 11.3): beside its own bundle in a
// release build (file://…/www.bundle/), at the dev server's root under __DEV__; loaded once.
// OpenAlgo TV has one runtime file, OpenScript's: no custom indicator worker (TV design 6.1).
import { loadRuntime, RUNTIME_FILES, runtimeUrl } from './runtime'

afterEach(() => jest.restoreAllMocks())

test('the one runtime file is OpenScript, with no worker', () => {
  expect(RUNTIME_FILES).toEqual({ openscript: 'chart-runtime/openscript-0.9.0.js' })
})

test('a file resolves against the bundle script, or the root under __DEV__', () => {
  const bundle = 'file:///android_asset/www.bundle/8a1f.js'
  expect(runtimeUrl(RUNTIME_FILES.openscript, false, bundle)).toBe(
    'file:///android_asset/www.bundle/chart-runtime/openscript-0.9.0.js',
  )
  expect(
    runtimeUrl(RUNTIME_FILES.openscript, false, 'file:///private/var/app/www.bundle/x.js'),
  ).toBe('file:///private/var/app/www.bundle/chart-runtime/openscript-0.9.0.js')
  // Metro serves public/ at its root; a page with no bundle script found asks the root too
  expect(runtimeUrl(RUNTIME_FILES.openscript, true, bundle)).toBe(
    '/chart-runtime/openscript-0.9.0.js',
  )
  expect(runtimeUrl(RUNTIME_FILES.openscript, false, null)).toBe(
    '/chart-runtime/openscript-0.9.0.js',
  )
})

test('a runtime loads once with a script of the page, and fails when its global does not come', async () => {
  const srcs: string[] = []
  let sets = true
  jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLScriptElement,
    src: string,
  ) {
    srcs.push(src)
    queueMicrotask(() => {
      if (sets) (window as { OpenAlgoScriptRuntime?: unknown }).OpenAlgoScriptRuntime = {}
      this.dispatchEvent(new Event('load'))
    })
  })
  await Promise.all([
    loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime'),
    loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime'),
  ])
  await loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime')
  expect(srcs).toEqual(['/chart-runtime/openscript-0.9.0.js'])
  expect(document.head.querySelectorAll('script')).toHaveLength(1)
  // a script that loads but sets nothing (a fresh page: the runtime is not there yet)
  delete (window as { OpenAlgoScriptRuntime?: unknown }).OpenAlgoScriptRuntime
  sets = false
  let fresh = {} as typeof import('./runtime')
  jest.isolateModules(() => {
    fresh = require('./runtime')
  })
  await expect(
    fresh.loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime'),
  ).rejects.toThrow('chart-runtime/openscript-0.9.0.js set no OpenAlgoScriptRuntime')
})
