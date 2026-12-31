/**
 * Watch art/ and validate on every save. Leave this running in a terminal
 * beside Aseprite; save, glance, keep drawing.
 *
 * Editors save atomically: write a temp file, then rename over the target. A
 * naive watcher therefore sees a delete followed by a create, fires twice, and
 * can read the file mid-write. So: debounce, then retry a short read until the
 * bytes stop changing.
 *
 * Run: node scripts/watch.mjs
 */
import { readFileSync, readdirSync, existsSync, watch, statSync } from 'fs';
import { basename } from 'path';
import { isUntouched } from '../lib/validate.mjs';
import { checkSlot } from '../lib/check.mjs';
import { isBaseOnly } from '../lib/base.mjs';
import { frameFile, isFramed, syncFrames, watchFrames } from '../lib/frames.mjs';
import { loadPalette } from '../lib/validate.mjs';
import { readSlots } from '../lib/queue.mjs';
import { watchDocuments } from '../lib/avatar-work.mjs';

const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const MASTER = existsSync('palette/resurrect-64.hex')
  ? loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8')) : null;
const B = s => `\x1b[1m${s}\x1b[0m`, D = s => `\x1b[2m${s}\x1b[0m`;
const G = s => `\x1b[32m${s}\x1b[0m`, R = s => `\x1b[31m${s}\x1b[0m`, Y = s => `\x1b[33m${s}\x1b[0m`;
const time = () => D(new Date().toTimeString().slice(0, 8));

/** Read once the file has stopped growing, so we never parse a half-written PNG. */
async function settled(file, tries = 12) {
  let last = -1;
  for (let i = 0; i < tries; i++) {
    if (!existsSync(file)) { await new Promise(r => setTimeout(r, 40)); continue; }
    const size = statSync(file).size;
    if (size > 0 && size === last) return readFileSync(file);
    last = size;
    await new Promise(r => setTimeout(r, 40));
  }
  return existsSync(file) ? readFileSync(file) : null;
}

async function check(file) {
  const id = basename(file).replace(/@1x\.png$/, '');
  if (basename(file).startsWith('.')) return; // editor temp file, mid atomic save
  if (!existsSync(`slots/${id}.json`)) {
    console.log(`${time()} ${R('?')} ${B(basename(file))}  no slot with id "${id}"`);
    return;
  }
  const slot = JSON.parse(readFileSync(`slots/${id}.json`, 'utf8'));
  const cls = classes[slot.class];
  const bytes = await settled(file);
  if (!bytes) return;

  const r = await checkSlot(new Uint8Array(bytes), slot, cls, { master: MASTER });
  if ((r.ok || r.letters) && slot.base && await isBaseOnly(bytes, slot, cls)) {
    console.log(`${time()} ${D('....')} ${B(id)}  ${D(r.letters ? 'a ruled sheet, waiting for you' : 'nothing drawn on it yet, waiting for you')}`);
  } else if (r.ok) {
    const cols = r.palette ? D(`  ${r.palette.length}/${cls.colors} colours`) : '';
    console.log(`${time()} ${G('PASS')} ${B(id)}${cols}`);
    for (const c of r.warnings) {
      console.log(`        ${Y('!')} ${c.label}  ${D(c.value)}  ${D('(advisory, does not block)')}`);
      if (c.fix) console.log(D(`          ${c.fix.replace(/(.{74}\s)/g, '$1\n          ')}`));
    }
  } else if (isUntouched(r)) {
    console.log(`${time()} ${D('....')} ${B(id)}  ${D('empty canvas, waiting for you')}`);
  } else {
    console.log(`${time()} ${R('FAIL')} ${B(id)}`);
    for (const c of r.blocking) {
      console.log(`        ${R('x')} ${c.label}  ${D(c.value)}`);
      if (c.fix) console.log(D(`          ${c.fix.replace(/(.{74}\s)/g, '$1\n          ')}`));
    }
  }
}

const pending = new Map();
const bounce = file => {
  clearTimeout(pending.get(file));
  pending.set(file, setTimeout(() => { pending.delete(file); check(file); }, 120));
};

const app = readSlots();
const todo = app.length;
const have = app.filter(s => existsSync(`art/${s.id}@1x.png`)).length;
console.log(`\n${B('watching art/')}   ${have} files, ${todo} slots`);
console.log(D('save from Aseprite and the result appears here. ctrl-c to stop.\n'));

for (const f of readdirSync('art').filter(f => f.endsWith('.png') && !f.startsWith('.')))
  await check(`art/${f}`);

watch('art', (_evt, name) => {
  if (name && name.endsWith('.png') && !name.startsWith('.')) bounce(`art/${name}`);
});

await watchDocuments(readSlots('avatar'), classes, {
  onSave(id, { extra }) {
    if (extra.length) console.log(`${id}  ${extra.join(', ')} left out of the strip`);
  },
  onError: (id, e) => console.log(`${time()} ${R('x')} ${B(id)}  ${e.message}`),
});

// A strip drawn one frame at a time (lib/frames.mjs): each save of a frame is stacked into the strip,
// which the watch on art/ then checks. Frames saved while nothing watched are stacked first.
for (const slot of app) {
  const cls = classes[slot.class];
  if (!isFramed(cls) || !existsSync(frameFile(slot.id, 0)) || !existsSync(`art/${slot.id}@1x.png`)) continue;
  try { await syncFrames(slot.id, cls, { split: false }); }
  catch (e) { console.log(`${time()} ${R('x')} ${B(slot.id)}  ${e.message}`); }
  watchFrames(slot.id, cls, { onError: e => console.log(`${time()} ${R('x')} ${B(slot.id)}  frames not stacked: ${e.message}`) });
  console.log(D(`stacking work/${slot.id}/frame-*.png into art/${slot.id}@1x.png on every save`));
}
