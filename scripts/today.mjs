/**
 * Say where today's list is kept on this computer: the drawings to do first, three at most.
 * Run: node scripts/today.mjs <path to today.json>     node scripts/today.mjs off
 * It is kept in .desk/settings.json, which is never committed. The desk reads it when it starts.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deskStates, slotStates } from '../lib/deskstate.mjs';
import { readToday, settings } from '../lib/today.mjs';

const arg = process.argv[2];
if (!arg) { console.error('usage: node scripts/today.mjs <path to today.json> | off'); process.exit(1); }
const file = arg === 'off' ? undefined : resolve(arg);
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
if (file && !existsSync(file)) { console.error(`There is no file at ${file}.`); process.exit(1); }
mkdirSync('.desk', { recursive: true });
writeFileSync('.desk/settings.json', JSON.stringify({ ...settings(), today: file }, null, 2) + '\n');
if (!file) console.log('The desk shows its usual order.');
else {
  const known = new Set([...await deskStates(), ...await slotStates('avatar')].map(s => s.id));
  const { slots, problem } = readToday(file, known);
  console.log(slots.length ? `First today: ${slots.map(s => s.id).join(', ')}.` : 'Nothing is first today.', problem ?? '');
}
