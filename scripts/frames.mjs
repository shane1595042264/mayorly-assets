// Open one timed animation and keep its strip up to date without the desk.
// npm run frames -- pet.tomato.work [--no-open] [--closed]
// --closed: the old tabs of a drawing begun in numbered frames are saved and closed, so its one file is made.
import { prepareAvatar, saveAvatar, watchAvatar } from '../lib/avatar-work.mjs';
import { isFramed } from '../lib/frames.mjs';
import { MOVE, moves, prepareStrip, watchFrames } from '../lib/strip-work.mjs';
import { openAseprite } from '../lib/open.mjs';
import { findSlot } from '../lib/tickets.mjs';

const id = process.argv[2];
const noOpen = process.argv.includes('--no-open');
const found = id ? findSlot(id) : null;
if (!found) {
  console.error(`usage: npm run frames -- <slot id>   (no slot "${id ?? ''}")`);
  process.exit(1);
}
const { slot, cls } = found;
const strip = `art/${id}@1x.png`;
const log = (m) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${m}`);
const avatar = slot.section === 'avatar';
if (!avatar && !isFramed(cls)) {
  console.error(`${id} is one picture. Draw directly in ${strip}.`);
  process.exit(1);
}

if (moves(slot, cls) && !process.argv.includes('--closed')) {
  console.log(`${MOVE}\n\nNothing was made yet. Once they are closed: npm run frames -- ${id} --closed`);
  process.exit(2);
}
const PICK = 'there is more than one version of it, so nothing was written. Open the desk and pick the one to keep';
const { file, extra, conflict } = await (avatar ? prepareAvatar : prepareStrip)(slot, cls);
if (conflict) log(PICK);
if (avatar) await saveAvatar(slot, cls);
if (extra.length) log(`${extra.join(', ')} left out of ${strip}`);
const watch = avatar ? watchAvatar : watchFrames;
watch(slot, cls, {
  onSave: ({ extra, conflict }) => log(conflict ? PICK : extra.length ? `${extra.join(', ')} left out of ${strip}` : `saved ${strip}`),
  onError: e => log(e.message),
});
if (!noOpen) openAseprite([file]);
log(`Watching ${file}. Every save goes to ${strip}. Ctrl+C stops it.`);
