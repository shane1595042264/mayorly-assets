// Open one timed animation and keep its strip up to date without the desk.
// npm run frames -- pet.tomato.work [--no-open]
import { existsSync, readFileSync } from 'node:fs';
import { prepareAvatar, saveAvatar, watchAvatar } from '../lib/avatar-work.mjs';
import { isFramed } from '../lib/frames.mjs';
import { prepareStrip, watchFrames } from '../lib/strip-work.mjs';
import { openAseprite } from '../lib/open.mjs';

const id = process.argv[2];
const noOpen = process.argv.includes('--no-open');
if (!id || !/^[\w.-]+$/.test(id) || !existsSync(`slots/${id}.json`)) {
  console.error(`usage: npm run frames -- <slot id>   (no slot "${id ?? ''}")`);
  process.exit(1);
}
const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const slot = JSON.parse(readFileSync(`slots/${id}.json`, 'utf8'));
const cls = classes[slot.class];
const strip = `art/${id}@1x.png`;
const log = (m) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${m}`);
const avatar = slot.section === 'avatar';
if (!avatar && !isFramed(cls)) {
  console.error(`${id} is one picture. Draw directly in ${strip}.`);
  process.exit(1);
}

const { file, extra } = await (avatar ? prepareAvatar : prepareStrip)(slot, cls);
if (avatar) await saveAvatar(slot, cls);
if (extra.length) log(`${extra.join(', ')} left out of ${strip}`);
const watch = avatar ? watchAvatar : watchFrames;
watch(slot, cls, {
  onSave: ({ extra, conflict }) => log(conflict ? 'the file and the old frames differ: nothing was written. Pick one on the desk (npm run desk)' : extra.length ? `${extra.join(', ')} left out of ${strip}` : `saved ${strip}`),
  onError: e => log(e.message),
});
if (!noOpen) openAseprite([file]);
log(`Watching ${file}. Every save goes to ${strip}. Ctrl+C stops it.`);
