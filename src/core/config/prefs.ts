import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { log } from '../log/logger'
import { persistStorage } from './bindings'

// OpenAlgo TV: the phone's prefs without its trading switches (one-tap orders and their defaults,
// the first-LIVE-order notice), its app lock (no biometrics on the TV) and Vol Surface's mode (no
// tools on the TV). The theme has no 'system' choice: the TV is dark by default (a stored 'system'
// reads as 'dark').

/** Every field falls back to its default, so a corrupt stored value never reaches the app. */
const PrefsSchema = z.object({
  theme: z.enum(['dark', 'light']).catch('dark'),
  hideContentAndroid: z.boolean().catch(false),
  updateCheck: z.boolean().catch(true),
  /**
   * The trader tapped "I understand" under onboarding's disclosure, which shows exactly while
   * this is false. Never in a backup (that holds the trader's content only) or the secure store.
   */
  disclosureAck: z.boolean().catch(false),
})
export type Prefs = z.infer<typeof PrefsSchema>

export const PREFS_DEFAULTS: Prefs = PrefsSchema.parse({})

type PrefsStore = Prefs & { setPrefs: (patch: Partial<Prefs>) => void }

/** The stored prefs could not be read (storage failed, or the JSON is corrupt): defaults apply. */
let readFailed = false
const readFailedListeners = new Set<() => void>()

export const usePrefs = create<PrefsStore>()(
  persist(
    (set) => ({
      ...PREFS_DEFAULTS,
      setPrefs: (patch) => set(patch),
    }),
    {
      name: 'oa.prefs.v1',
      storage: persistStorage,
      partialize: ({ theme, hideContentAndroid, updateCheck, disclosureAck }) => ({
        theme,
        hideContentAndroid,
        updateCheck,
        disclosureAck,
      }),
      onRehydrateStorage: () => (_state, error) => {
        if (error === undefined) return
        log.warn('prefs', 'the stored settings could not be read: the defaults apply', error)
        readFailed = true
        for (const cb of [...readFailedListeners]) cb()
      },
      merge: (persisted, current) => ({
        ...current,
        ...PrefsSchema.parse(persisted && typeof persisted === 'object' ? persisted : {}),
      }),
    },
  ),
)

function onRead(cb: () => void): () => void {
  const off = usePrefs.persist.onFinishHydration(cb)
  readFailedListeners.add(cb)
  return () => {
    off()
    readFailedListeners.delete(cb)
  }
}
const read = () => usePrefs.persist.hasHydrated() || readFailed

/**
 * True once the stored prefs have been read, so a screen never decides on the defaults; also
 * when they could not be read, so a corrupt value never holds a screen back.
 */
export function usePrefsHydrated(): boolean {
  return useSyncExternalStore(onRead, read)
}
