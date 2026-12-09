'use dom'
// The grid page (TV design 6.1): openalgo-charts' chart grid in an Expo DOM component, one WebView
// for every pane. Native sends everything as pushes (GRID_TOPICS) through the outbox; the page
// answers with events, and its history, search and socket cross the same typed bridge. The page
// holds no token, no server address and no socket, it saves nothing, and it places nothing.
//
// A 'use dom' file exports only its default component (types aside), so the page's lifecycle lives
// in ./grid; the pieces it puts together are in the modules beside it.
import { PRELUDE } from '~/dom/web/prelude'
import './eagerChunks'
import './tiers'

import { useDOMImperativeHandle } from 'expo/dom'
import { type CSSProperties, type JSX, useEffect, useRef, useState } from 'react'
import type { DomEntryProps, DomEvent, GridDomProps, JSONValue } from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { guardLinks } from '~/dom/web/links'
import { type GridPage, messageOf, openGridPage } from './grid'
import { DOM_BUNDLE } from './marker'
import { LINE_FIT_CSS } from './statusFit'

// The grid fills the WebView; the remote, not a pointer, drives it, through native. The four sides
// and not `inset`, which Tizen 6.5's Chromium 85 lacks (Chrome 87): there the root shrank to its
// content and every pane was a strip (M70B, 9 Dec; scripts/chromium85.mjs fails on it).
const ROOT_STYLE: CSSProperties = {
  position: 'fixed',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  overflow: 'hidden',
  touchAction: 'none',
  userSelect: 'none',
}

/**
 * The widget's own notices are never shown (task 7b, ruling M2-R8): its toast stack and its status
 * row ("History is stale ... Retry", "Could not load ...") with their x and Retry buttons sit in the
 * WebView, which never takes the remote's focus, so the trader could neither dismiss nor retry
 * them. openalgo-charts 2.7.5 has no option to turn them off (toast.ts, data-status.ts), so the page
 * hides those two containers and nothing else. A pane's problem goes to native (grid.ts), which
 * shows it with a Reload the remote reaches.
 */
const QUIET_WIDGET = '.oac-toasts,.oac-data-status{display:none!important}'
/** At most one page error a second reaches native: a throw on every frame would flood it. */
const ERROR_EVERY_MS = 1_000
/** Chromium's harmless "ResizeObserver loop completed with undelivered notifications". */
const RESIZE_LOOP = /ResizeObserver loop/
const ignore = () => {}

export default function GridDom({
  scheme,
  bridge,
  ref,
}: GridDomProps & DomEntryProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<GridPage | null>(null)
  const schemeRef = useRef(scheme)
  schemeRef.current = scheme
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  const [client] = useState(() => createDomClient((m: JSONValue) => bridgeRef.current(m)))

  useDOMImperativeHandle(ref ?? null, () => ({ deliver: client.deliver }), [client])

  // Declared after the handle, so its registration reaches native before 'loaded' does and the
  // outbox's first delivery finds the handle.
  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    document.title = DOM_BUNDLE
    // the prelude ran (a named import that tree shaking keeps; see prelude.ts)
    document.documentElement.dataset.oaPrelude = PRELUDE
    const send = (e: DomEvent) => void client.call(e).catch(ignore)
    // First, before the grid adds a listener of its own. Native refuses every link.
    const stopLinks = guardLinks(document, (url) =>
      send({ v: 1, kind: 'event', name: 'link', url }),
    )
    let reported = Number.NEGATIVE_INFINITY
    const report = (x: unknown) => {
      const now = Date.now()
      if (now - reported < ERROR_EVERY_MS) return
      reported = now
      send({ v: 1, kind: 'event', name: 'error', message: messageOf(x) })
    }
    // The ResizeObserver warning is an error event with no error; the widget's own observer,
    // which resizes the chart inside its callback, can raise it.
    const onError = (e: ErrorEvent) => {
      if (e.error == null && RESIZE_LOOP.test(e.message)) return
      report(e.error ?? e.message)
    }
    const onRejection = (e: PromiseRejectionEvent) => report(e.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)

    const page = openGridPage(client, root, () => schemeRef.current, send)
    pageRef.current = page
    send({ v: 1, kind: 'event', name: 'loaded' })
    return () => {
      pageRef.current = null
      page.dispose()
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      stopLinks()
    }
  }, [client])

  useEffect(() => {
    pageRef.current?.setScheme(scheme)
  }, [scheme])

  // Beside the quiet widget, each pane's info line leaves out whole items rather than cut a number
  // (task 9c): LINE_FIT_CSS hides what the page marked left out (statusFit.ts).
  return (
    <>
      <style>{`${QUIET_WIDGET}\n${LINE_FIT_CSS}`}</style>
      <div ref={rootRef} style={ROOT_STYLE} />
    </>
  )
}
