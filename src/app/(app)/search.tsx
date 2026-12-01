// The symbol search, `/search?pane=<id>` (TV design 5.3): the top bar's symbol and the pane menu's
// Symbol open it for that pane. The pane is used as expo-router hands it, decoded once (the chart
// encodes it). Typed with the TV keyboard: in-app voice search was removed at the owner's request
// (ruling M2-R21). Back (Android's own) returns to the chart.
import { useLocalSearchParams } from 'expo-router'
import { paneParam, SearchScreen } from '~/features/chart/SearchScreen'

export default function SearchRoute() {
  const { pane } = useLocalSearchParams<{ pane?: string }>()
  return <SearchScreen pane={paneParam(pane)} />
}
