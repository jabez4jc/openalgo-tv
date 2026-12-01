// The symbol search, `/search?pane=<id>` (TV design 5.3): the top bar's symbol and the pane menu's
// Symbol open it for that pane. Task 9b builds the search; until then it says so (SearchSoon), and
// Back (Android's own) returns to the chart.
import { SearchSoon } from '~/features/chart/SearchSoon'

export default function SearchRoute() {
  return <SearchSoon />
}
