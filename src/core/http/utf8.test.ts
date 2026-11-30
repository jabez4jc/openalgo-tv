import { utf8Length } from './utf8'

test('utf8Length counts the bytes UTF-8 needs, as TextEncoder does', () => {
  const cases = ['', 'NIFTY', 'é', '₹ 24,500', 'a\u{1F600}b', '日本語', '\u{10FFFF}']
  for (const s of cases) expect(utf8Length(s)).toBe(Buffer.byteLength(s, 'utf8'))
})

test('a lone surrogate counts 3 bytes, as its replacement character does', () => {
  expect(utf8Length('\uD800')).toBe(3)
  expect(utf8Length('\uD800x')).toBe(4)
  expect(utf8Length('\uDC00')).toBe(3)
})
