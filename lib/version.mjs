// Which desk this is. The server keeps the program it started with until it is started again, while a
// pull can bring a newer one to the disk, so the desk says both (docs in README, "The desk").
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FOLDERS = ['lib', 'desk'];

/** One word for the program as it is on disk: the same files, the same word. */
export function programHash(root = '.') {
  const hash = createHash('sha256');
  const files = ['scripts/desk.mjs', ...FOLDERS.flatMap(d => existsSync(join(root, d)) ? readdirSync(join(root, d)).filter(f => /\.(mjs|js|css|html)$/.test(f)).sort().map(f => `${d}/${f}`) : [])];
  for (const f of files) hash.update(f).update('\0').update(readFileSync(join(root, f))).update('\0');
  return hash.digest('hex').slice(0, 12);
}

/** { hash, commit, date }: the commit that changed the program last, where git can say. */
export async function programVersion(root = '.') {
  const hash = programHash(root);
  const out = await new Promise(ok => execFile('git', ['log', '-1', '--format=%h %cI', '--', 'scripts/desk.mjs', ...FOLDERS],
    { cwd: root, timeout: 5000, windowsHide: true }, (e, text) => ok(e ? '' : String(text).trim())));
  const [commit = null, date = null] = out ? out.split(' ') : [];
  return { hash, commit, date };
}
