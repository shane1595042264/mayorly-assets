/**
 * The work queue: every slot with its real state, ranked so a beginner is
 * never handed the hardest thing first. Shared by next, scaffold and done.
 */
import { readFileSync, readdirSync, existsSync } from 'fs';
import { loadPalette, isUntouched } from './validate.mjs';
import { isBaseOnly } from './base.mjs';
import { checkSlot } from './check.mjs';
import { classOf, readTickets } from './tickets.mjs';

// A flat tile is one drawing; a char sheet is sixteen that must line up.
const HARD = { tile: 1, icon: 1, ui9: 2, prop1x1: 2, pet: 2, font: 3, prop2x2: 3,
  prop2x4: 4, 'pet.anim': 4, 'pet.loop': 4, 'pet.look': 3, 'font.sheet': 4, 'icon.anim': 4, 'char.stand': 5 };

// Unnamed lists are always the app's, even on a desk with other work in progress. 'tickets' are the
// drawings asked for by anything else.
export function readSlots(section) {
  if (section === 'tickets') return readTickets();
  return readdirSync('slots').filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync(`slots/${f}`, 'utf8')))
    .filter(s => s.section === section);
}

export async function loadQueue(section) {
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const master = existsSync('palette/resurrect-64.hex')
    ? loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8')) : null;
  const slots = readSlots(section);

  const state = [];
  for (const s of slots) {
    const cls = classOf(s, classes), file = `art/${s.id}@1x.png`;
    if (!existsSync(file)) { state.push({ s, cls, st: 'todo' }); continue; }
    const bytes = new Uint8Array(readFileSync(file));
    const r = await checkSlot(bytes, s, cls, { master });
    // Still exactly its base (the tomato a pet state starts from): passes, but nothing is drawn yet.
    if (s.base && (r.ok || r.letters) && await isBaseOnly(bytes, s, cls)) state.push({ s, cls, st: 'started', r, base: true });
    else if (r.ok) state.push({ s, cls, st: 'done', r });
    else if (isUntouched(r)) state.push({ s, cls, st: 'started', r });
    else state.push({ s, cls, st: 'broken', r, why: r.blocking.map(c => `${c.label}: ${c.value}`) });
  }

  // Today's first, in each slot's `order` (the pet, the coin, then the icons), then
  // what can wait; finishing beats starting.
  const rank = x => (x.s.blocks === 'today' ? 0 : 1000) + (x.s.order ?? 999) + (x.st === 'started' ? -500 : 0);
  const queue = state.filter(x => x.st === 'todo' || x.st === 'started').sort((a, b) => rank(a) - rank(b));
  return { classes, state, queue, master };
}
