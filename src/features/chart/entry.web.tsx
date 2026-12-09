// The grid's DOM page on web (Tizen design D4), in place of entry.tsx: the page in its sandboxed
// frame (tv-web/ChartFrame), never inline. Expo renders a 'use dom' page inline on web, where the
// page's prelude would put its CSP (no network, no eval) on the app's own document, and the page
// would share the app's context and its token. Android's chart page bundle starts at GridDom.tsx
// and never includes this file.
export { ChartFrame as GridDom } from '~/tv-web/ChartFrame'
