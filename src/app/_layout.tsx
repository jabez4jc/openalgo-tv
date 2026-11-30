import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { DeviceKitContext } from '~/core/auth/contract'
import { defaultAccountDeps, defaultDeviceKit } from '~/core/services/deps'
import { AccountProvider } from '~/features/account/context'
import { ThemeProvider, useTheme } from '~/ui/theme'

// Routing by sign-in: "/" is Home in the (app) group, whose layout sends a TV with no finished
// sign-in to /server (onboarding); a finished approval replaces to /(app).
function Routes() {
  const { c, scheme } = useTheme()
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
      />
    </>
  )
}

export default function RootLayout() {
  return (
    <DeviceKitContext.Provider value={defaultDeviceKit}>
      <AccountProvider deps={defaultAccountDeps}>
        <ThemeProvider>
          <Routes />
        </ThemeProvider>
      </AccountProvider>
    </DeviceKitContext.Provider>
  )
}
