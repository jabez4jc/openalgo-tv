import { isBack, registerKeys, TIZEN_KEYS, tvEventOf } from './keys'

const down = (keyCode: number) => ({ type: 'keydown', keyCode })
const up = (keyCode: number) => ({ type: 'keyup', keyCode })

test("the remote's keys become the events the screens read, key down 0 and key up 1", () => {
  expect(tvEventOf(down(38))).toEqual({ eventType: 'up', eventKeyAction: 0 })
  expect(tvEventOf(down(40))).toEqual({ eventType: 'down', eventKeyAction: 0 })
  expect(tvEventOf(down(37))).toEqual({ eventType: 'left', eventKeyAction: 0 })
  expect(tvEventOf(down(39))).toEqual({ eventType: 'right', eventKeyAction: 0 })
  expect(tvEventOf(down(13))).toEqual({ eventType: 'select', eventKeyAction: 0 })
  expect(tvEventOf(up(13))).toEqual({ eventType: 'select', eventKeyAction: 1 })
})

test("Samsung's media, channel and Info keys", () => {
  // Play/Pause read 10252 XF86PlayBack on the M70B (Tizen design, section 5)
  expect(tvEventOf(down(10252))?.eventType).toBe('playPause')
  expect(tvEventOf(down(415))?.eventType).toBe('playPause')
  expect(tvEventOf(down(19))?.eventType).toBe('playPause')
  expect(tvEventOf(down(427))?.eventType).toBe('channelUp')
  expect(tvEventOf(down(428))?.eventType).toBe('channelDown')
  // Samsung's remote has no Menu key; Info stands in for it, a shortcut only
  expect(tvEventOf(down(457))?.eventType).toBe('menu')
})

test("a keyboard's Page Up and Page Down are the channel keys", () => {
  expect(tvEventOf(down(33))?.eventType).toBe('channelUp')
  expect(tvEventOf(down(34))?.eventType).toBe('channelDown')
})

test('Back is not a remote event: BackHandler has it, as on Android', () => {
  expect(tvEventOf(down(10009))).toBeNull()
  expect(isBack(down(10009))).toBe(true)
  expect(isBack(down(27))).toBe(true)
  expect(isBack(up(10009))).toBe(false)
  expect(isBack(down(13))).toBe(false)
})

test('any other key is none', () => {
  expect(tvEventOf(down(65))).toBeNull()
  expect(tvEventOf({ type: 'keypress', keyCode: 13 })).toBeNull()
})

test('the keys Tizen sends only once asked are registered, each on its own', () => {
  const asked: string[] = []
  const input = {
    registerKey(name: string) {
      asked.push(name)
      if (name === 'MediaPause') throw new Error('not supported')
    },
  }
  expect(registerKeys(input)).toEqual(TIZEN_KEYS.filter((k) => k !== 'MediaPause'))
  expect(asked).toEqual([...TIZEN_KEYS])
  expect(TIZEN_KEYS).toEqual([
    'MediaPlayPause',
    'MediaPlay',
    'MediaPause',
    'ChannelUp',
    'ChannelDown',
    'Info',
  ])
})

test('a browser, with no Tizen, registers nothing', () => {
  expect(registerKeys(undefined)).toEqual([])
})
