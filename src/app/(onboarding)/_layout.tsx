import { Stack } from 'expo-router'
import { asyncStorageKV } from '~/core/config/bindings'
import { newUuid } from '~/core/config/uuid'
import { OnboardingProvider } from '~/features/onboarding/context'

// The server step's answers live here while the first-run screens are mounted. `__DEV__` lets a
// debug build use localhost; a release build refuses it (urlRules).
const deps = {
  fetch: (...a: Parameters<typeof fetch>) => fetch(...a),
  allowDevHosts: __DEV__,
  kv: asyncStorageKV,
  uuid: newUuid,
}

export default function OnboardingLayout() {
  return (
    <OnboardingProvider deps={deps}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#000000' } }} />
    </OnboardingProvider>
  )
}
