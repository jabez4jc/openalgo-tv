// A value once the focus has rested on it (Milestone 3, task 3c; TV design 5.2: depth "switched once
// focus has rested on a tile for about 300 ms"). The watchlist's shown list and its depth panel
// follow the rested tab and tile, so a tab or a tile the focus only passes shows nothing and
// acquires nothing.
import { useEffect, useRef, useState } from 'react'

type Rested<T> = { key: string | null; value: T | null }

/**
 * `value` once its id (or null) has been unchanged for `ms`; until then the value that rested last,
 * or null before any has. While the rested id is the current one, the newest object with it is
 * returned (a refreshed list's new item for the same symbol). `id` is read at each render, so an
 * inline function is fine.
 */
export function useRested<T>(value: T | null, ms: number, id: (v: T) => string): T | null {
  const key = value === null ? null : id(value)
  const latest = useRef(value)
  latest.current = value
  const [rested, setRested] = useState<Rested<T> | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setRested({ key, value: latest.current }), ms)
    return () => clearTimeout(t)
  }, [key, ms])
  if (rested === null) return null
  return rested.key === key ? value : rested.value
}
