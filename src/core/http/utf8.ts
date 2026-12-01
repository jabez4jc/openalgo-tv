// A string's UTF-8 size. The phone keeps this in dom/gateway/domStorage.ts, beside the page's
// storage the TV does not have; here it is on its own, for chart sync's modules and the gateway's
// chart routes.

/** The UTF-8 size of `s`, without a TextEncoder (the JS engine may not have one). */
export function utf8Length(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4
        i++
      } else n += 3
    } else n += 3
  }
  return n
}
