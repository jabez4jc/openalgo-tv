// On web, zod checks without compiling code (Tizen plan T2, task 4): its JIT builds each object
// schema's checker with `new Function`, which the app's policy refuses (no 'unsafe-eval'). zod reads
// this as each schema is made, so the web entry imports this module before any other app module.
import { z } from 'zod'

z.config({ jitless: true })

/** The literal the web entry uses, so tree shaking keeps this module (scripts/export-web.mjs checks
 *  that the export holds it). */
export const JITLESS = 'oa-web:jitless'
