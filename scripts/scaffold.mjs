/**
 * Create a correctly sized canvas for a slot and open it.
 *
 * With no slot id it is the front door of the whole loop: it first asks
 * whether anything you were working on is finished, marks it done if you say
 * yes, and only then scaffolds the next slot. Say no and it does nothing.
 *
 * Run: tf scaffold [slot-id] [--no-open] [--closed]
 *
 * A drawing begun in numbered frames moves into one file. That is said first, each time, and nothing is
 * made until it is run with --closed: the old tabs are saved and closed.
 */
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { newCanvas } from '../lib/base.mjs';
import { prepareAvatar } from '../lib/avatar-work.mjs';
import { loadPalette } from '../lib/validate.mjs';
import { canvasOf } from '../lib/validate.mjs';
import { loadQueue } from '../lib/queue.mjs';
import { openAseprite } from '../lib/open.mjs';
import { isFramed } from '../lib/frames.mjs';
import { MOVE, moves, prepareStrip } from '../lib/strip-work.mjs';
import { printSlot } from '../lib/print.mjs';
import { compose, renderSketch } from '../lib/sketch.mjs';
import { finish, openIssues } from './done.mjs';

const B = s => `\x1b[1m${s}\x1b[0m`, D = s => `\x1b[2m${s}\x1b[0m`;

/** y/N prompt. Returns null when there is no terminal to ask (CI, pipes). */
async function ask(q) {
  if (!process.stdin.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { const a = (await rl.question(q)).trim().toLowerCase(); return a === 'y' || a === 'yes'; }
  catch { console.log('\nNothing changed.'); process.exit(0); } // Ctrl+C or Ctrl+D at the prompt means no
  finally { rl.close(); }
}

let id = process.argv.slice(2).find(a => !a.startsWith('--'));

if (!id) {
  const { state } = await loadQueue();

  // 1. Anything drawn and passing that has not been marked done yet?
  let open = null;
  try { open = await openIssues(); }
  catch { console.log(D('(cannot reach GitHub, skipping the "did you finish" check)\n')); }
  if (open) {
    for (const x of state.filter(x => x.st === 'done' && open.has(x.s.id))) {
      const yes = await ask(`Did you finish ${B(x.s.id)}? [y/N] `);
      if (yes === null) break;
      if (!yes) { console.log(`OK, keep going on ${x.s.id}. Nothing changed.`); process.exit(0); }
      await finish(x.s.id);
      console.log();
    }
  }

  // 2. Anything half drawn and failing?
  for (const x of state.filter(x => x.st === 'broken')) {
    console.log(`${B(x.s.id)} is started but not passing:`);
    for (const w of x.why) console.log(D('  ' + w));
    const yes = await ask(`Leave it and move on anyway? [y/N] `);
    if (yes === null) break;
    if (!yes) { console.log(`OK. Back to ${x.s.id}: tf watch`); process.exit(0); }
  }

  const { queue } = await loadQueue();
  if (!queue.length) { console.log('Nothing left to scaffold. Everything is drawn.'); process.exit(0); }
  id = queue[0].s.id;
  console.log(`next up: ${B(id)}\n`);
}

if (!existsSync(`slots/${id}.json`)) { console.error(`no slot "${id}". Run: tf next`); process.exit(1); }
const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const slot = JSON.parse(readFileSync(`slots/${id}.json`, 'utf8'));
const cls = classes[slot.class], { w, h } = canvasOf(cls);
const file = `art/${id}@1x.png`;

if (slot.section === 'avatar' || isFramed(cls)) {
  const prepare = slot.section === 'avatar' ? prepareAvatar : prepareStrip;
  if (moves(slot, cls) && !process.argv.includes('--closed')) {
    console.log(`${MOVE}\n\nNothing was made yet. Once they are closed: tf scaffold ${id} --closed`);
    process.exit(2);
  }
  const { file: target, conflict } = await prepare(slot, cls);
  if (conflict) {
    console.log('There is more than one version of this drawing, so nothing was changed. Open the desk and pick the one to keep first.');
    process.exit(1);
  }
  printSlot(slot, classes);
  console.log(`  ${target} opens on the drawing layer. Leave tf watch or the desk running to update ${file}.`);
  if (!process.argv.includes('--no-open')) openAseprite([target]);
  process.exit(0);
}

if (existsSync(file)) console.log(`${file} already exists, leaving it alone.`);
else {
  // Indexed, with Resurrect 64 baked in: Aseprite opens it in Indexed mode with
  // the palette loaded. No "Load Palette" step, on any machine.
  const pal = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
  writeFileSync(file, await newCanvas(slot, cls, pal));
  console.log(`${file}  ${w}x${h}, indexed with the palette built in${slot.base ? `, ${slot.base.from} placed to draw from` : ', transparent'}`);
}

// The brief and the sketch, right here, so you can start without another command.
printSlot(slot, classes, { grid: compose(slot, classes) });
const ref = slot.sketch ? await renderSketch(slot, classes) : null;
console.log(ref ? `\n  ${ref}   the reference. it opens as a second tab; your canvas is the active one.` : '');
console.log('  leave `tf watch` running and every save is checked.');
if (!process.argv.includes('--no-open')) {
  const ok = openAseprite(ref ? [ref, file] : [file]);
  if (!ok) console.log('  (Aseprite not found; opened with the default app instead. Set ASEPRITE=/path/to/Aseprite.app)');
}
