/**
 * The two files nobody writes: the table in README.md and desk.json, both worked out from what is staged,
 * so they describe the commit they land in. It writes them and stages them. The pre-commit hook runs it,
 * and the desk's sync once its commits stand on GitHub's.
 * Run: node scripts/made.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deskJson } from '../lib/deskstate.mjs';
import { statusTable, withTable } from '../lib/readme.mjs';
import { fromStaged } from '../lib/staged.mjs';

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 1e8 });
const staged = file => { try { return git(['show', `:${file}`]); } catch { return null; } };

const made = await fromStaged(async () => ({ table: (await statusTable()).text, json: await deskJson() }));
/** One file: the new words staged, and on the disk. What somebody is writing around the table stays. */
function put(file, next, here) {
  if (next !== null && next !== staged(file)) {
    git(['update-index', '--add', '--cacheinfo', `100644,${git(['hash-object', '-w', '--stdin'], next).trim()},${file}`]);
    console.log(`refreshed ${file}`);
  }
  if (here !== null && (!existsSync(file) || readFileSync(file, 'utf8') !== here)) writeFileSync(file, here);
}
put('README.md', withTable(staged('README.md') ?? '', made.table), existsSync('README.md') ? withTable(readFileSync('README.md', 'utf8'), made.table) : null);
put('desk.json', made.json, made.json);
