// The watchlist, `/watchlist` (TV design 5.2; Milestone 3, task 4): the trader's OpenAlgo web
// watchlists as live tiles, pushed over the chart. OK on a tile opens it in the chart's active pane;
// Back returns to the chart.
import { WatchlistScreen } from '~/features/watchlist/WatchlistScreen'

export default function WatchlistRoute() {
  return <WatchlistScreen />
}
