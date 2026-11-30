// What the onboarding screens share while the group is mounted: the deps and what the server step
// learned about the address. Copied from the phone's context and trimmed: the TV keeps no saved
// profile, signed-out notice or sign-in here (the device screen adds its own). Nothing here is a
// token.
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react'
import type { DeviceAvailability } from '~/core/auth/contract'
import type { ServerProduct } from '~/core/config/product'
import type { KV } from '~/core/config/storage'

export type OnboardingDeps = {
  fetch: typeof fetch
  allowDevHosts: boolean
  /** Where the profile is saved (the kit's own store), and the source of a new profile's id. */
  kv: KV
  uuid: () => string
}

/** From the server step: the address, its host as entered, and what discovery and app-info said. */
export type ServerFound = {
  url: string
  host: string
  availability: DeviceAvailability
  product: ServerProduct
  version: string | null
}

export type Draft = { server?: ServerFound }

type Value = { deps: OnboardingDeps; draft: Draft; update: (patch: Partial<Draft>) => void }

const OnboardingContext = createContext<Value | null>(null)

export function OnboardingProvider({
  deps,
  initial,
  children,
}: {
  deps: OnboardingDeps
  initial?: Draft
  children: ReactNode
}) {
  const [draft, setDraft] = useState<Draft>(initial ?? {})
  const current = useRef(draft)
  const update = useCallback((patch: Partial<Draft>) => {
    current.current = { ...current.current, ...patch }
    setDraft(current.current)
  }, [])
  return (
    <OnboardingContext.Provider value={{ deps, draft, update }}>
      {children}
    </OnboardingContext.Provider>
  )
}

export function useOnboarding(): Value {
  const v = useContext(OnboardingContext)
  if (!v) throw new Error('OnboardingProvider is missing')
  return v
}
