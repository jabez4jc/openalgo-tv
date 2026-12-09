// The size a web build lays the app out at (screenSize.web.ts). Android TV lays it out at the
// TV's own density, 960 x 540 dp on a 1080p TV, so it offers no choice and Settings shows no
// Screen row.

export type ScreenSize = 'tv' | 'monitor'

/** The size in use, and the switch to another (which restarts the app). */
export type ScreenChoice = { size: ScreenSize; switchTo: (size: ScreenSize) => void }

export function useScreenSize(): ScreenChoice | null {
  return null
}
