// The name this TV sends as `device_name` (PRD "Clients", M-11): 'OpenAlgo TV' and its model in
// brackets, the model reduced to ASCII letters, digits, space and -_.()', the whole at most
// DEVICE_NAME_MAX characters; the server applies the same rule, so the app shows the name the web
// lists. A TV's model is often a code ('MiTV-MOOQ0', 'AFTMM'), so the app's name comes first and
// the trader can tell the TV apart on the web's Connected devices list.
import { DEVICE_NAME_MAX } from './contract'

export const FALLBACK_DEVICE_NAME = 'OpenAlgo TV'

/** Room for the model inside `OpenAlgo TV (...)`. */
const MODEL_MAX = DEVICE_NAME_MAX - FALLBACK_DEVICE_NAME.length - ' ()'.length

export function deviceNameFrom(model: string | null | undefined): string {
  if (typeof model !== 'string') return FALLBACK_DEVICE_NAME
  const name = model
    .replace(/[^A-Za-z0-9 \-_.()']/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MODEL_MAX)
    .trim()
  return name === '' ? FALLBACK_DEVICE_NAME : `${FALLBACK_DEVICE_NAME} (${name})`
}
