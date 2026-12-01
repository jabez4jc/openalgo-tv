// A study setting's `activeWhen` as the pane menu reads it against its draft (task 9b, from task
// 9a's review): the page sends the condition (bounded data, never a callback) with the setting, so a
// switch turned in the menu enables what it governs before Apply. It reads as openalgo-charts'
// inputConditionMet does: `is` holds when the setting equals the value, or one of the values in a
// list; `isNot` is its negation; `all` holds when every nested condition does and `any` when one
// does (so `all` of nothing holds and `any` of nothing does not). Values compare strictly, and
// only a setting's own value counts.
import type { InputCondition, StudyInput, StudySettings } from '~/dom/bridge/protocol'

type Values = Readonly<Record<string, StudySettings[string]>>

const has = (list: unknown, v: unknown): boolean =>
  Array.isArray(list) ? list.some((x) => x === v) : list === v

/** Whether `c` holds for `values`. */
export function conditionMet(c: InputCondition, values: Values): boolean {
  if ('all' in c) return c.all.every((x) => conditionMet(x, values))
  if ('any' in c) return c.any.some((x) => conditionMet(x, values))
  const value = Object.hasOwn(values, c.key) ? values[c.key] : undefined
  return 'is' in c ? has(c.is, value) : !has(c.isNot, value)
}

/** The settings `c` reads. */
export function conditionKeys(c: InputCondition): string[] {
  if ('all' in c) return c.all.flatMap(conditionKeys)
  if ('any' in c) return c.any.flatMap(conditionKeys)
  return [c.key]
}

/**
 * Whether each setting can be changed now, by key, at the draft's values: a setting with a
 * condition the menu can read (every setting it reads is one the TV shows) holds while that
 * condition does and each setting it reads can be changed itself; any other takes the page's word.
 */
export function activeSettings(
  inputs: readonly StudyInput[],
  values: Values,
): Map<string, boolean> {
  const byKey = new Map(inputs.map((i) => [i.key, i]))
  const out = new Map<string, boolean>()
  const activeOf = (i: StudyInput, seen: Set<string>): boolean => {
    const known = out.get(i.key)
    if (known !== undefined) return known
    const when = i.when
    if (when === undefined) return i.active !== false
    const keys = conditionKeys(when)
    if (!keys.every((k) => byKey.has(k))) return i.active !== false
    if (!conditionMet(when, values)) return false
    // a setting met again while it is being decided counts by its value alone: a cycle ends
    seen.add(i.key)
    return keys.every((k) => seen.has(k) || activeOf(byKey.get(k) as StudyInput, seen))
  }
  for (const i of inputs) out.set(i.key, activeOf(i, new Set()))
  return out
}
