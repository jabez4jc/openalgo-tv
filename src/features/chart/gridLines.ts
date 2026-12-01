// The chart tools' grid lines (task 8, rulings M2-R12 and M2-R17), kept on the TV for the
// signed-in profile, under its own name in the profile's storage. Nothing here reaches the server.
import { z } from 'zod'
import type { ProfileStorage } from '~/core/config/storage'
import { log } from '~/core/log/logger'

/** The record's name in the profile's storage (`oa.<profile id>.chartGridLines`). */
export const GRID_LINES_NAME = 'chartGridLines'

/** The TV's choice, or null when it has none (or its record cannot be read): the web's lines. */
export async function readGridLines(
  storage: Pick<ProfileStorage, 'getJSON'>,
): Promise<boolean | null> {
  try {
    return await storage.getJSON(GRID_LINES_NAME, z.boolean())
  } catch (e) {
    log.warn('chart', 'the grid lines choice could not be read: the web setting applies', e)
    return null
  }
}

/** Keeps the TV's choice; a store that fails costs only the next app open's choice. */
export async function saveGridLines(
  storage: Pick<ProfileStorage, 'setJSON'>,
  on: boolean,
): Promise<void> {
  try {
    await storage.setJSON(GRID_LINES_NAME, on)
  } catch (e) {
    log.warn('chart', 'the grid lines choice could not be kept', e)
  }
}
