// The chart, the signed-in TV's landing screen (TV design 5.3): "/" in the app group. Back here
// leaves the app (the Android default; nothing is intercepted) and never signs out. After a
// sign-out nothing in this group may look signed in, and the chart is never left blank: Back from
// Settings' notice, or Back while a sign-out was still in flight, lands here once the tokens are
// gone, so the route sends the TV to the server step itself (ruling M2-R2).
import { Redirect } from 'expo-router'
import { useSignedInState } from '~/features/account/context'
import { ChartScreen } from '~/features/chart/ChartScreen'

export default function ChartRoute() {
  const { wiped } = useSignedInState()
  if (wiped) return <Redirect href="/server" />
  return <ChartScreen />
}
