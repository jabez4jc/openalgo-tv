// Chart sync's files on web, in place of bindings.ts: expo-file-system has no web store, so they are
// kept in memory (memoryFiles.ts, as the Tizen design's table says). The chart setup and its
// modules are fetched again each time the app opens, which one-way sync allows: nothing the TV
// changes outlives the app. SHA-256 by expo-crypto, which is WebCrypto on web.
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from 'expo-crypto'
import { memoryChartSyncFiles } from './memoryFiles'

export const expoChartSyncFiles = memoryChartSyncFiles((text) =>
  digestStringAsync(CryptoDigestAlgorithm.SHA256, text, { encoding: CryptoEncoding.HEX }),
)
