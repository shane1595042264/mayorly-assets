/**
 * A strip's frames as PNGs of their own, without the desk (which does the same for every strip):
 *
 *   npm run frames -- pet.tomato.work [--no-open]
 *
 * Makes the canvas if there is none, puts work/<id>/frame-1.png, frame-2.png... in step with
 * art/<id>@1x.png (lib/frames.mjs), opens frame-1.png in Aseprite, which offers to load the numbered
 * files as one animation, then stacks them back into art/<id>@1x.png on every save. Ctrl+C stops it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { newCanvas } from '../lib/base.mjs';
import { prepareAvatar, saveAvatar, watchAvatar } from '../lib/avatar-work.mjs';
import { frameFile, isFramed, syncFrames, watchFrames } from '../lib/frames.mjs';
import { openAseprite } from '../lib/open.mjs';
import { loadPalette } from '../lib/validate.mjs';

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
if (slot.section === 'avatar') {
  const { file } = await prepareAvatar(slot, cls);
  const { extra } = await saveAvatar(slot, cls);
  if (extra.length) log(`${extra.join(', ')} left out of ${strip}`);
  watchAvatar(slot, cls, {
    onSave: ({ extra }) => log(extra.length ? `${extra.join(', ')} left out of ${strip}` : `saved ${strip}`),
    onError: e => log(e.message),
  });
  if (!noOpen) openAseprite([file]);
  log(`Watching ${file}. Every save goes to ${strip}. Ctrl+C stops it.`);
} else {
  if (!isFramed(cls)) {
    console.error(`${id} is one picture, not a strip of frames: draw art/${id}@1x.png as it is.`);
    process.exit(1);
  }

  if (!existsSync(strip)) {
    writeFileSync(strip, await newCanvas(slot, cls, [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))]));
    log(`made ${strip}`);
  }
  const did = await syncFrames(id, cls);
  log({ made: `made ${cls.frames} frames in work/${id}/ from ${strip}`, joined: `your frames were newer: stacked them into ${strip}`, split: `${strip} was newer: split it into the frames again (the old ones are in work/${id}/replaced-*)`, same: `work/${id}/ and ${strip} already match` }[did]);
  if (!noOpen) {
    openAseprite([frameFile(id, 0)]);
    log(`opened ${frameFile(id, 0)} in Aseprite: Agree to load the ${cls.frames} frames as an animation. Close any ${strip} tab, so it is not saved over`);
  }
  watchFrames(id, cls, {
    onJoin: () => log(`saved: ${strip} stacked from ${cls.frames} frames`),
    onError: (e) => log(`not stacked: ${e.message}`),
  });
  log(`watching work/${id}: every save there is stacked into ${strip}. Ctrl+C stops it.`);
}
