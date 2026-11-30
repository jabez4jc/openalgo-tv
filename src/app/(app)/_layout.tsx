// The signed-in app group. Cold start lands here ("/" is the chart, TV design 5.3): no finished
// sign-in goes to the server address step, a signed-in TV shows the chart. Back on the chart leaves
// the app (the Android default) and never signs out; this layout intercepts no Back. Settings does:
// Back on its sign-out confirm cancels it, and Back on its could-not-reach notice goes to the server
// step.
//
// The group's screens run inside its services (core/services): built once the sign-in is read,
// cold-started once, told of every AppState change, and disposed when the group unmounts. When the
// server ends this device's sign-in, the services have deleted the tokens and the TV goes to the
// server step.
import { Redirect, Stack, useRouter } from 'expo-router'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { log } from '~/core/log/logger'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
  usePlatformDeps,
} from '~/core/services/services'
import { SignedInProvider, useBoot } from '~/features/account/context'
import type { SignedInProfile } from '~/features/account/signedIn'
import { useTheme } from '~/ui/theme'

export default function AppLayout() {
  const boot = useBoot()
  const { c } = useTheme()
  if (boot.status === 'loading') return null
  if (boot.status === 'out') return <Redirect href="/server" />
  return (
    <SignedInProvider profile={boot.profile}>
      <SignedInServices profile={boot.profile}>
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
        />
      </SignedInServices>
    </SignedInProvider>
  )
}

/** One services container for the signed-in profile, for as long as the group is mounted. */
function SignedInServices({
  profile,
  children,
}: {
  profile: SignedInProfile
  children: ReactNode
}) {
  const platform = usePlatformDeps()
  const router = useRouter()
  // The latest router, for a sign-out that comes long after the services were built.
  const toServer = useRef<() => void>(() => {})
  useEffect(() => {
    toServer.current = () => router.replace('/server')
  }, [router])
  const [services, setServices] = useState<Services | null>(null)

  useEffect(() => {
    const s = createServices(profile, { ...platform, onSignedOut: () => toServer.current() })
    setServices(s)
    s.lifecycle.coldStart().catch((e: unknown) => log.warn('app', 'the cold start failed', e))
    const sub = AppState.addEventListener('change', (next) => s.lifecycle.appState(next))
    return () => {
      sub.remove()
      disposeServices(s)
      setServices(null)
    }
  }, [profile, platform])

  if (services === null) return null
  return <ServicesProvider value={services}>{children}</ServicesProvider>
}
