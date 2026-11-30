// The signed-in app group. Cold start lands here ("/" is Home): no finished sign-in goes to the
// server address step, a signed-in TV shows Home. Back on Home leaves the app (the Android
// default) and never signs out; this layout intercepts no Back. Settings does: Back on its sign-out
// confirm cancels it, and Back on its could-not-reach notice goes to the server step.
import { Redirect, Stack } from 'expo-router'
import { SignedInProvider, useBoot } from '~/features/account/context'
import { useTheme } from '~/ui/theme'

export default function AppLayout() {
  const boot = useBoot()
  const { c } = useTheme()
  if (boot.status === 'loading') return null
  if (boot.status === 'out') return <Redirect href="/server" />
  return (
    <SignedInProvider profile={boot.profile}>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
      />
    </SignedInProvider>
  )
}
