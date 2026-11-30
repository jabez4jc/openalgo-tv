import { createWsCaps } from './wsCaps'

describe('createWsCaps (the TV has no capability store)', () => {
  test('the order stream is off from the start: the TV holds no read:account', () => {
    expect(createWsCaps().ws().orderStream).toBe(false)
  })

  test('setWs({ orderStream: true }) leaves ws().orderStream false', () => {
    const caps = createWsCaps()
    caps.setWs({ orderStream: true })
    expect(caps.ws().orderStream).toBe(false)
    caps.setWs({ orderStream: null, ping: true })
    expect(caps.ws().orderStream).toBe(false)
  })

  test('ping and close1012 are kept', () => {
    const caps = createWsCaps()
    expect(caps.ws().ping).toBeNull()
    caps.setWs({ ping: true })
    expect(caps.ws().ping).toBe(true)
    caps.setWs({ ping: false, close1012: false })
    expect(caps.ws()).toEqual({
      orderStream: false,
      ping: false,
      close1012: false,
      authDeadline: true,
    })
    caps.setWs({ close1012: true })
    expect(caps.ws().close1012).toBe(true)
    expect(caps.ws().ping).toBe(false)
  })

  test('every server with device sign-in closes 1012 and has the auth deadline', () => {
    expect(createWsCaps().ws()).toEqual({
      orderStream: false,
      ping: null,
      close1012: true,
      authDeadline: true,
    })
  })

  test('each container has its own caps', () => {
    const a = createWsCaps()
    const b = createWsCaps()
    a.setWs({ ping: false })
    expect(b.ws().ping).toBeNull()
  })
})
