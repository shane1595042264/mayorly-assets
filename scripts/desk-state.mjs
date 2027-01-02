/**
 * desk.json: every slot's state (to draw, drawing, passing, done, and what its checks say), which
 * shanejli.com/art-desk reads from GitHub to show the desk on any computer, the desk running or not.
 * The pre-commit hook writes it from what is staged, so it describes the commit it lands in, and
 * stages it, as it does the README's table.
 *
 * Run: node scripts/desk-state.mjs            from the files here
 *      node scripts/desk-state.mjs --staged   from what is staged (the hook)
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deskJson } from '../lib/deskstate.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

let json;
if (process.argv.includes('--staged')) {
  // What is staged, written out on its own (art, slots, tickets, classes, palette), and read from there.
  const dir = '.desk/staged';
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const files = execFileSync('git', ['ls-files', '-z', '--', 'art', 'slots', 'tickets', 'classes.json', 'palette'], { encoding: 'utf8' });
  execFileSync('git', ['checkout-index', '-f', '-z', '--stdin', `--prefix=${dir}/`], { input: files });
  mkdirSync(`${dir}/art`, { recursive: true });
  process.chdir(dir);
  json = await deskJson();
  process.chdir(root);
  rmSync(dir, { recursive: true, force: true });
} else {
  json = await deskJson();
}
writeFileSync('desk.json', json);
const { slots, avatar } = JSON.parse(json);
const tickets = slots.filter((s) => s.ticket).length;
console.log(`desk.json: ${slots.length - tickets} app slots, ${avatar.slots.length} avatar slots, ${tickets} tickets`);
