// Tests import the BUILT UI (node next/tools/build-ui.mjs -> next/src/Recharge.App/ui/), because ui-src imports use
// .js paths. Run via: node --test tests/ui/   (the run-tests skill builds the UI first).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const uiDir = new URL('../../next/src/Recharge.App/ui/', import.meta.url);
if (!existsSync(fileURLToPath(new URL('router.js', uiDir)))) {
  throw new Error('UI not built: run `node next/tools/build-ui.mjs` first');
}
export const ui = (path) => import(new URL(path, uiDir).href);
