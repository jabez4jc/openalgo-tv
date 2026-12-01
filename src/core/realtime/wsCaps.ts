// What the live feed does on this server (the phone's capability store keeps it per profile, from
// its probe; the TV has no capability store). The TV never asks for the order stream: it holds no
// `read:account`, so `orderStream` is false whatever is set. `ping` stays unknown until the feed
// answers one.

/** The phone's `WsCaps` (core/capabilities/gates.ts), same shape. */
export type WsCaps = {
  orderStream: boolean | null
  ping: boolean | null
  close1012: boolean
  authDeadline: boolean
}

export type WsCapsStore = {
  ws(): WsCaps
  setWs(p: Partial<WsCaps>): void
}

/**
 * The feed's caps for one services container, in memory. Every server the TV can sign in to has
 * device sign-in (OpenAlgo 2.0.3.7 and later, or a Desktop that offers it), so it closes 1012 on a
 * broker's re-login (2.0.3.5) and has the authenticate deadline (2.0.0.5), as the phone's probe
 * would find.
 */
export function createWsCaps(): WsCapsStore {
  let current: WsCaps = { orderStream: false, ping: null, close1012: true, authDeadline: true }
  return {
    ws: () => current,
    setWs(p) {
      current = { ...current, ...p, orderStream: false }
    },
  }
}
