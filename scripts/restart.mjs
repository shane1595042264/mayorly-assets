/**
 * Start the desk of this Mac again, with the program that was pulled.
 * Run: npm run restart
 *
 * It waits for nobody and hurries nobody: with a save in work/ or art/ in the last 30 minutes, or a key
 * or the mouse touched in the last 10, it says so and does nothing (exit 2). Otherwise it stops the desk
 * the normal way, which sends what is unsent, starts it as the website's Start does, and compares every
 * drawing and Aseprite before and after. There is no switch to skip any of it.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { restart } from '../lib/restart.mjs';

if (process.platform !== 'darwin') {
  console.error('This is for a Mac. On Windows, close the desk\'s page for ten minutes, or stop node, and open the Art desk shortcut again.');
  process.exit(1);
}
const name = (d) => d?.commit ? `${d.commit} of ${d.date.slice(0, 10)}` : 'one that does not say its version';
try {
  const r = await restart({ root: resolve(dirname(fileURLToPath(import.meta.url)), '..'), port: Number(process.env.DESK_PORT || 4780), log: console.log });
  console.log(`ok    the desk answers with the program on disk: ${name(r.now)}, it was ${name(r.was)} (process ${r.old}, now ${r.pid})`);
  console.log(`ok    ${r.files} files in work/ and art/, every one as it was`);
  console.log(`ok    Aseprite ${r.aseprite.length ? `still runs: ${r.aseprite.join(', ')}` : 'was not open'}`);
  console.log(`      GitHub: ${r.sync?.message ?? 'says nothing'}`);
} catch (e) {
  console.error(e.message);
  process.exit(e.wait ? 2 : 1);
}
