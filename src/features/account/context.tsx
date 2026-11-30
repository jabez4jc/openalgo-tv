// What the signed-in screens share: the stores and fetch sign-out needs, and the signed-in profile
// the app group loaded. Nothing here is a token.
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { type AccountDeps, loadSignedIn, type SignedInProfile } from './signedIn'

const AccountContext = createContext<AccountDeps | null>(null)
type SignedInValue = { profile: SignedInProfile; wiped: boolean; markWiped: () => void }
const SignedInContext = createContext<SignedInValue | null>(null)

export function AccountProvider({ deps, children }: { deps: AccountDeps; children: ReactNode }) {
  return <AccountContext.Provider value={deps}>{children}</AccountContext.Provider>
}

export function useAccountDeps(): AccountDeps {
  const d = useContext(AccountContext)
  if (!d) throw new Error('AccountProvider is missing')
  return d
}

export function SignedInProvider({
  profile,
  children,
}: {
  profile: SignedInProfile
  children: ReactNode
}) {
  // Set once the tokens are deleted: no screen of the group shows a signed-in view after that.
  const [wiped, setWiped] = useState(false)
  const value = useMemo(
    () => ({ profile, wiped, markWiped: () => setWiped(true) }),
    [profile, wiped],
  )
  return <SignedInContext.Provider value={value}>{children}</SignedInContext.Provider>
}

/** The signed-in profile; only screens inside the app group call it. */
export function useSignedIn(): SignedInProfile {
  return useSignedInState().profile
}

/** The profile, whether its tokens are already deleted, and the call that says so. */
export function useSignedInState(): SignedInValue {
  const v = useContext(SignedInContext)
  if (!v) throw new Error('SignedInProvider is missing')
  return v
}

export type Boot =
  | { status: 'loading' }
  | { status: 'out' }
  | { status: 'in'; profile: SignedInProfile }

/** Reads the sign-in once when the app group mounts (a screen never decides on a stale read). */
export function useBoot(): Boot {
  const deps = useAccountDeps()
  const [boot, setBoot] = useState<Boot>({ status: 'loading' })
  useEffect(() => {
    let live = true
    loadSignedIn(deps)
      .then((profile) => live && setBoot(profile ? { status: 'in', profile } : { status: 'out' }))
      .catch(() => live && setBoot({ status: 'out' }))
    return () => {
      live = false
    }
  }, [deps])
  return boot
}
