// Home, a placeholder until the watchlist and chart arrive: which server this TV is signed in to
// and the top bar (design 5.2). Watchlist, Chart and Option chain are shown and not yet
// selectable (they take no focus), and a muted line under the bar says they come next; Settings
// is selectable, and holds the first focus.
import { Redirect, useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { useSignedInState } from '~/features/account/context'
import { HOME_COPY } from '~/features/account/copy'
import { Text } from '~/ui/Text'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'

const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '')

export default function HomeRoute() {
  const router = useRouter()
  const { profile, wiped } = useSignedInState()
  // After a sign-out nothing in this group may look signed in, and Home is never left blank: Back
  // from Settings' notice, or Back while a sign-out was still in flight, lands here once the tokens
  // are gone, so Home sends the TV to the server step itself.
  if (wiped) return <Redirect href="/server" />
  return (
    <Screen>
      <View style={styles.bar}>
        <Text variant="heading" style={styles.brand}>
          OpenAlgo TV
        </Text>
        <Focusable testID="top-watchlist" disabled onPress={() => {}}>
          <Text style={styles.item} tone="muted">
            Watchlist
          </Text>
        </Focusable>
        <Focusable testID="top-chart" disabled onPress={() => {}}>
          <Text style={styles.item} tone="muted">
            Chart
          </Text>
        </Focusable>
        <Focusable testID="top-option-chain" disabled onPress={() => {}}>
          <Text style={styles.item} tone="muted">
            Option chain
          </Text>
        </Focusable>
        <Focusable testID="top-settings" preferred onPress={() => router.push('/settings')}>
          <Text style={styles.item}>Settings</Text>
        </Focusable>
      </View>
      <Text testID="home-coming" variant="caption" tone="muted" style={styles.coming}>
        {HOME_COPY.comingNext}
      </Text>
      <Text testID="home-signed-in" variant="title" style={styles.line}>
        {HOME_COPY.signedIn(hostOf(profile.restOrigin))}
      </Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  brand: { flex: 1 },
  item: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  coming: { marginTop: spacing.sm, textAlign: 'right' },
  line: { marginTop: spacing.xl },
})
