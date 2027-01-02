/** The table in README.md: every drawing the app has a slot for and how far it is, from the files here. */
import { existsSync, readFileSync } from 'node:fs';
import { isBaseOnly } from './base.mjs';
import { checkSlot } from './check.mjs';
import { readSlots } from './queue.mjs';
import { canvasOf, isUntouched } from './validate.mjs';

const START = '<!-- STATUS:START -->', END = '<!-- STATUS:END -->';

export async function statusTable() {
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const slots = readSlots()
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
  return {
    text: [
      `**${done} of ${slots.length} drawn. ${todayLeft} of today's still to draw.**`,
      '',
      '| | slot | canvas | frames | max colours | when | where it shows in the app | state |',
      '|---|---|---|---|---|---|---|---|',
      ...rows,
    ].join('\n'),
    done, all: slots.length, todayLeft,
  };
}

/** A README with this table in it, or null where it has no place for one. */
export function withTable(readme, text) {
  const i = readme.indexOf(START), j = readme.indexOf(END);
  return i < 0 || j < i ? null : readme.slice(0, i + START.length) + '\n' + text + '\n' + readme.slice(j);
}
