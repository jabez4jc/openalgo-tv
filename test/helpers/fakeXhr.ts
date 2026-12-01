// XMLHttpRequest as React Native's behaves, answered by an in-memory server (moved here from chart
// sync's controller test, unchanged, so the watchlists' test drives the same fake). The server
// decides each reply when the request is sent: an answer, `hang` (it waits in the server's own
// list until the test answers it) or `error` (no reply at all).
import type { XhrLike } from '~/core/http/conditional'

export type Reply =
  | { status: number; body?: string; headers?: Record<string, string> }
  | 'hang'
  | 'error'

/** What an Xhr is sent to: the test's in-memory server. */
export type XhrServer = { take(x: Xhr): void }

export class Xhr implements XhrLike {
  readyState = 0
  status = 0
  responseText = ''
  responseType: '' | 'text' = ''
  withCredentials = true
  timeout = 0
  url = ''
  headers: Record<string, string> = {}
  aborted = false
  private res: Record<string, string> = {}
  onreadystatechange: (() => void) | null = null
  onprogress: ((e: { loaded?: number }) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor(private server: XhrServer) {}
  open(_m: string, url: string) {
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  getResponseHeader(k: string) {
    return this.res[k.toLowerCase()] ?? null
  }
  send() {
    this.server.take(this)
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  answer(r: Exclude<Reply, 'hang' | 'error'>) {
    if (this.aborted) return
    this.status = r.status
    this.res = Object.fromEntries(
      Object.entries({ 'content-type': 'application/json', ...r.headers }).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    )
    this.readyState = 2
    this.onreadystatechange?.()
    this.responseText = r.body ?? ''
    this.onprogress?.({ loaded: this.responseText.length })
    this.readyState = 4
    this.onload?.()
  }
}
