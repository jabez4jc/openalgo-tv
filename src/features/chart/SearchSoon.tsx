// The symbol search's place until task 9b builds it (task 9a brief A): the top bar's symbol and the
// pane menu's Symbol go to /search, which says so in one sentence with one button (design 5.0 item
// 7), so nothing the remote reaches is dead. The button, or Back, returns to the chart.
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { spacing } from '~/ui/tokens'
import { Screen } from '~/ui/tv/Screen'
import { TvButton } from '~/ui/tv/TvButton'
import { SEARCH_SOON_COPY } from './copy'

export function SearchSoon() {
  const router = useRouter()
  return (
    <Screen>
      <View style={styles.body}>
        <Text testID="search-soon" variant="heading">
          {SEARCH_SOON_COPY.line}
        </Text>
        <TvButton
          testID="search-soon-back"
          label={SEARCH_SOON_COPY.back}
          preferred
          onPress={() => router.back()}
        />
      </View>
      <Text testID="search-soon-hint" variant="caption" tone="muted" numberOfLines={1}>
        {SEARCH_SOON_COPY.hint}
      </Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
})
