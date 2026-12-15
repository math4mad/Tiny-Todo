/**
 * Register the TypeDoc loader hook.
 *
 * TypeDoc 0.28 needs the TypeScript 6 JS compiler API, while the app itself is
 * on TypeScript 7 (`typescript` exports no compiler API). The hook in
 * `typedoc-loader.mjs` redirects TypeDoc's `typescript` import to the
 * `typescript-docs` alias installed in devDependencies.
 */
import { register } from 'node:module'

register('./typedoc-loader.mjs', import.meta.url)
