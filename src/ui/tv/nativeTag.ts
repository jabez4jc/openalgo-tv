import { findNodeHandle, type HostInstance } from 'react-native'

/**
 * A mounted view's native tag, the id Android's focus engine knows it by: what the `nextFocus*`
 * props take. Undefined before the view is mounted, and where there is no native view (tests).
 */
export function nativeTag(view: HostInstance | null | undefined): number | undefined {
  if (view === null || view === undefined) return undefined
  const tag = findNodeHandle(view)
  return typeof tag === 'number' ? tag : undefined
}
