/**
 * Regenerate the status table in README.md from the actual state of art/.
 * Runs in CI, so the README is never a stale promise.
 * Run: node scripts/readme-status.mjs [--check]
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { canvasOf, isUntouched } from '../lib/validate.mjs';
import { isBaseOnly } from '../lib/base.mjs';
import { checkSlot } from '../lib/check.mjs';

const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const slots = readdirSync('slots').filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(`slots/${f}`, 'utf8')))
  .sort((a, b) => (a.blocks === b.blocks ? a.id.localeCompare(b.id) : a.blocks < b.blocks ? -1 : 1));

const rows = [];
let done = 0, todayLeft = 0;
for (const s of slots) {
  const cls = classes[s.class], d = canvasOf(cls);
  const file = `art/${s.id}@1x.png`;
  let mark = '&#9744;', note = 'not started';
  if (existsSync(file)) {
    const bytes = new Uint8Array(readFileSync(file));
    const r = await checkSlot(bytes, s, cls);
    if (s.base && (r.ok || r.letters) && await isBaseOnly(bytes, s, cls)) note = r.letters ? 'sheet ready, ruled' : 'canvas ready, nothing drawn on it';
    else if (r.ok) { mark = '&#9745;'; note = `${r.palette.length}/${cls.colors} colours`; done++; }
    else if (isUntouched(r)) note = 'canvas ready, empty';
    else note = '**fix:** ' + r.blocking.map(c => c.label.toLowerCase()).join(', ');
  }
  if (s.blocks === 'today' && mark === '&#9744;') todayLeft++;
  const frames = cls.frames > 1 ? (cls.strip ? `${cls.frames} stacked` : cls.grid) : '1';
  rows.push(`| ${mark} | \`${s.id}\` | **${d.w}&times;${d.h}** | ${frames} | ${cls.colors} | ${s.blocks === 'today' ? '**today**' : s.blocks} | ${s.use ?? ''} | ${note} |`);
}

const table = [
  `**${done} of ${slots.length} drawn. ${todayLeft} of today's still to draw.**`,
  '',
  '| | slot | canvas | frames | max colours | when | where it shows in the app | state |',
  '|---|---|---|---|---|---|---|---|',
  ...rows,
].join('\n');

const src = readFileSync('README.md', 'utf8');
const A = '<!-- STATUS:START -->', B = '<!-- STATUS:END -->';
const i = src.indexOf(A), j = src.indexOf(B);
if (i < 0 || j < 0) { console.error('README is missing the STATUS markers'); process.exit(1); }
const next = src.slice(0, i + A.length) + '\n' + table + '\n' + src.slice(j);

if (process.argv.includes('--check')) {
  if (next !== src) { console.error('README status table is stale. Run: tf status'); process.exit(1); }
  console.log('README status table is current');
} else {
  writeFileSync('README.md', next);
  console.log(`README updated: ${done}/${slots.length} drawn, ${todayLeft} of today's to draw`);
}
