import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { DeviceKitContext } from '~/core/auth/contract'
import { defaultDeviceKit } from '~/core/services/deps'

export default function RootLayout() {
  return (
    <DeviceKitContext.Provider value={defaultDeviceKit}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#000000' } }} />
    </DeviceKitContext.Provider>
  )
}
