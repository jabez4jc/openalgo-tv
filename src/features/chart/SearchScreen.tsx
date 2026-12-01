// The symbol search (task 9b; TV design 5.3, 5.6; rulings M2-R9, M2-R16): `/search?pane=<id>`, from
// the top bar's symbol and the pane menu's Symbol; `&voice=1` when the remote's search key opened
// it, which starts voice input once the microphone has the focus.
// - Top to bottom: the microphone (where the TV has Google's voice input; it has the first focus
//   then), the field (the first focus without voice input), and the rows found. Down goes from one
//   to the next, as the hint line says.
// - Typing searches OpenAlgo 400 ms after the last key (`api.call('search', {query})`: the client
//   adds the device token; the body holds no key), and lists at most 50 rows as `symbol · exchange
//   · name`. A search that fails says its sentence with Retry (design 5.0 item 7); one that finds
//   nothing says so.
// - Voice: Google's own overlay listens (modules/voice-input). The words are tidied (spoken.ts) and
//   put in the field, and searched at once. One clear match opens at once, as Select on its row
//   would; otherwise the list opens with its first row focused. Back on the overlay leaves the
//   screen as it was; nothing heard, or voice input failing, is one line.
// - Select on a row picks it for the pane (`gridStore.setPick`) and goes back to the chart, which
//   puts it in that pane and opens the pane full screen (ChartScreen).
//
// Task 10 (carried from task 9b's review, design 5.0):
// - C1: an answer that takes away what had the focus (Retry, or the rows) gives the focus to the
//   first row found, or to the field when nothing is found; never to the microphone above them.
// - C8: the route's pane is used as expo-router hands it, decoded once.
// - C10: `voice=1` starts Google's overlay once the microphone has the focus, not before.
// - C11: the field's hint offers "Down: results" only while there are results.
import { type Href, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { ApiError, userMessage } from '~/core/http/errors'
import { type Instrument, SearchSchema } from '~/core/http/schemas'
import { useServices } from '~/core/services/services'
import { Text } from '~/ui/Text'
import { focus, spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { TvButton } from '~/ui/tv/TvButton'
import { TvTextField } from '~/ui/tv/TvTextField'
import {
  isAvailable,
  onSearchKey,
  start,
  VOICE_LANGUAGE,
  VoiceInputError,
} from '../../../modules/voice-input'
import { SEARCH_COPY, SEARCH_HINT, searchRow } from './copy'
import { useGridStore } from './gridStore'
import { clearMatch, tidySpoken } from './spoken'

/** How long after the last key the search goes (Global Constraints). */
export const SEARCH_DEBOUNCE_MS = 400
/** The most rows the list shows. */
export const SEARCH_MAX_ROWS = 50
/** Rows are inset so a focused row's grow (1.05) is never cut by the list. */
const ROW_INSET = 24

/** The search for `pane`, as the chart opens it; `voice` starts voice input at once. */
export function searchHref(pane: string, voice = false): Href {
  return `/search?pane=${encodeURIComponent(pane)}${voice ? '&voice=1' : ''}` as Href
}

/**
 * The route's `pane` as expo-router hands it: already decoded, so used as it comes (task 10, C8:
 * decoding it again would read a `%` in a pane's id as an escape); null for none.
 */
export function paneParam(raw: string | string[] | undefined): string | null {
  const one = Array.isArray(raw) ? raw[0] : raw
  return one === undefined || one === '' ? null : one
}

/** The rows with each exchange and symbol once (a row's place in the list is its name). */
function distinct(rows: Instrument[]): Instrument[] {
  const seen = new Set<string>()
  return rows.filter((r) => {
    const id = `${r.exchange}:${r.symbol}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

type Found =
  | { kind: 'idle' }
  | { kind: 'rows'; rows: Instrument[]; n: number; focusFirst: boolean }
  | { kind: 'empty'; query: string }
  | { kind: 'error'; message: string; query: string }

/** Where the focus is, for the hint line. */
type Spot = 'mic' | 'field' | 'list' | 'retry'

export function SearchScreen({ pane, voice = false }: { pane: string | null; voice?: boolean }) {
  const router = useRouter()
  const { api } = useServices()
  const [hasVoice] = useState(isAvailable)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found>({ kind: 'idle' })
  const [spot, setSpot] = useState<Spot>(hasVoice ? 'mic' : 'field')
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** The field is made again as the preferred view: an answer took the focus's place away (C1). */
  const [fieldFocus, setFieldFocus] = useState(0)
  /** `voice=1`: voice input starts once the microphone has the focus (C10). */
  const voiceWaits = useRef(voice && hasVoice)
  const [voiceLine, setVoiceLine] = useState<string | null>(null)
  /** The latest search: an answer to an older one is dropped. */
  const seq = useRef(0)
  const inFlight = useRef<AbortController | null>(null)
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** A row was picked: the screen is on its way back. */
  const picked = useRef(false)

  const pick = useCallback(
    (r: Instrument) => {
      if (picked.current) return
      picked.current = true
      useGridStore.getState().setPick({ exchange: r.exchange, symbol: r.symbol }, pane)
      router.back()
    },
    [pane, router],
  )

  const search = useCallback(
    async (text: string, spoken: boolean) => {
      const n = ++seq.current
      inFlight.current?.abort()
      inFlight.current = null
      const q = text.trim()
      if (q === '') {
        setFound({ kind: 'idle' })
        return
      }
      const ctl = new AbortController()
      inFlight.current = ctl
      try {
        const rows = await api.call('search', { query: q }, SearchSchema, { signal: ctl.signal })
        if (n !== seq.current) return
        const hit = spoken ? clearMatch(q, rows) : null
        if (hit !== null) {
          pick(hit)
          return
        }
        // the answer takes away what has the focus (Retry, or the rows): the first row takes it,
        // or the field when nothing is found, never the microphone (C1)
        const away = spotRef.current === 'retry' || spotRef.current === 'list'
        if (rows.length === 0 && away) setFieldFocus((k) => k + 1)
        setFound(
          rows.length === 0
            ? { kind: 'empty', query: q }
            : {
                kind: 'rows',
                rows: distinct(rows).slice(0, SEARCH_MAX_ROWS),
                n,
                focusFirst: spoken || away,
              },
        )
      } catch (e) {
        if (n !== seq.current) return
        const message = e instanceof ApiError ? userMessage(e) : SEARCH_COPY.failed
        setFound({ kind: 'error', message, query: q })
      }
    },
    [api, pick],
  )

  const stopTyping = () => {
    if (typing.current !== null) clearTimeout(typing.current)
    typing.current = null
  }
  const onType = (text: string) => {
    setQuery(text)
    setVoiceLine(null)
    stopTyping()
    typing.current = setTimeout(() => {
      typing.current = null
      void search(text, false)
    }, SEARCH_DEBOUNCE_MS)
  }

  const searchRef = useRef(search)
  searchRef.current = search
  /** Google's voice input once: its words in the field, searched at once. */
  const listen = useCallback(async () => {
    setVoiceLine(null)
    let words: string[]
    try {
      words = await start(SEARCH_COPY.prompt, VOICE_LANGUAGE)
    } catch (e) {
      const reason = e instanceof VoiceInputError ? e.reason : 'failed'
      // Back on the overlay, or a press while it listens: the screen stays as it was
      if (reason === 'cancelled' || reason === 'busy') return
      setVoiceLine(reason === 'noMatch' ? SEARCH_COPY.heardNothing : SEARCH_COPY.voiceFailed)
      return
    }
    const q = tidySpoken(words[0] ?? '')
    if (q === '') {
      setVoiceLine(SEARCH_COPY.heardNothing)
      return
    }
    if (typing.current !== null) clearTimeout(typing.current)
    typing.current = null
    setQuery(q)
    await searchRef.current(q, true)
  }, [])

  // Opened by the remote's search key: voice input once the microphone has the focus (C10). And
  // the key here starts it again.
  useEffect(() => (hasVoice ? onSearchKey(() => void listen()) : undefined), [hasVoice, listen])
  useEffect(
    () => () => {
      if (typing.current !== null) clearTimeout(typing.current)
      // an answer that lands after the screen went is no one's
      seq.current += 1
      inFlight.current?.abort()
    },
    [],
  )

  return (
    <Screen>
      <View style={styles.top}>
        {hasVoice ? (
          <View style={styles.mic}>
            <TvButton
              testID="search-mic"
              label={SEARCH_COPY.mic}
              preferred
              onFocus={() => {
                setSpot('mic')
                if (!voiceWaits.current) return
                voiceWaits.current = false
                void listen()
              }}
              onPress={() => void listen()}
            />
          </View>
        ) : null}
        <TvTextField
          key={`field:${fieldFocus}`}
          testID="search-field"
          label={SEARCH_COPY.field}
          value={query}
          capitals
          preferred={!hasVoice || fieldFocus > 0}
          onFocus={() => setSpot('field')}
          onChangeText={onType}
          onSubmit={() => {
            stopTyping()
            void search(query, false)
          }}
        />
        {voiceLine === null ? null : (
          <Text testID="search-voice-line" variant="caption" tone="muted" numberOfLines={1}>
            {voiceLine}
          </Text>
        )}
      </View>
      <View style={styles.body}>
        {found.kind === 'rows' ? (
          <ScrollView
            testID="search-list"
            style={styles.list}
            contentContainerStyle={styles.listInset}
          >
            {found.rows.map((r, i) => (
              <SearchRow
                key={`${found.n}:${r.exchange}:${r.symbol}`}
                row={r}
                preferred={found.focusFirst && i === 0}
                onFocus={() => setSpot('list')}
                onPress={() => pick(r)}
              />
            ))}
          </ScrollView>
        ) : null}
        {found.kind === 'empty' ? (
          <Text testID="search-empty" tone="muted" style={styles.note}>
            {SEARCH_COPY.empty(found.query)}
          </Text>
        ) : null}
        {found.kind === 'error' ? (
          <View style={styles.problem}>
            <Text testID="search-error" accessibilityRole="alert" numberOfLines={2}>
              {found.message}
            </Text>
            <TvButton
              testID="search-retry"
              label={SEARCH_COPY.retry}
              onFocus={() => setSpot('retry')}
              onPress={() => void search(found.query, false)}
            />
          </View>
        ) : null}
      </View>
      <Text testID="search-hint" variant="caption" tone="muted" numberOfLines={1}>
        {spot === 'field' && found.kind === 'rows' ? SEARCH_HINT.fieldResults : SEARCH_HINT[spot]}
      </Text>
    </Screen>
  )
}

/** One row found: Select picks it. Preferred or not as it is made, never after. */
function SearchRow({
  row,
  preferred,
  onFocus,
  onPress,
}: {
  row: Instrument
  preferred: boolean
  onFocus: () => void
  onPress: () => void
}) {
  const [pref] = useState(preferred)
  return (
    <Focusable
      testID={`search-row-${row.exchange}-${row.symbol}`}
      preferred={pref}
      onFocus={onFocus}
      onPress={onPress}
      style={styles.row}
    >
      <Text numberOfLines={1}>{searchRow(row)}</Text>
    </Focusable>
  )
}

const styles = StyleSheet.create({
  top: { gap: spacing.sm },
  mic: { flexDirection: 'row' },
  body: { flex: 1, marginTop: spacing.md },
  list: { flexGrow: 0, flexShrink: 1 },
  // the grow adds (scale - 1) / 2 of a row's width on each side: 864 dp at most
  listInset: {
    paddingHorizontal: Math.max(ROW_INSET, Math.ceil((864 * (focus.scale - 1)) / 2)),
    paddingVertical: spacing.sm,
  },
  row: { marginVertical: 2, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  note: { marginTop: spacing.sm },
  problem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
})
