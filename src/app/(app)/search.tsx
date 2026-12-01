// The symbol search, `/search?pane=<id>` (TV design 5.3, 5.6): the top bar's symbol and the pane
// menu's Symbol open it for that pane, and the remote's search key on the chart opens it with
// `&voice=1`, which starts voice input once the microphone has the focus. The pane is used as
// expo-router hands it, decoded once (the chart encodes it).
// Back (Android's own) returns to the chart.
import { useLocalSearchParams } from 'expo-router'
import { paneParam, SearchScreen } from '~/features/chart/SearchScreen'

export default function SearchRoute() {
  const { pane, voice } = useLocalSearchParams<{ pane?: string; voice?: string }>()
  return <SearchScreen pane={paneParam(pane)} voice={voice === '1'} />
}
