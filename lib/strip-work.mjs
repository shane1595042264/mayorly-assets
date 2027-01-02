// The app's animations and the tickets': each strip is one timed Aseprite document. A drawing begun
// before there was one keeps its numbered frames beside it, and an old tab may still save into them.
// What becomes of a save is in lib/settle.mjs.
import { existsSync } from 'node:fs';
import { writeAse } from './ase.mjs';
import { frameFile, isFramed } from './frames.mjs';
import { settler } from './settle.mjs';
import { aseFile, palette, timesOf, watchFolders, watchWork } from './work.mjs';

const numbered = (slot, cls) => Array.from({ length: cls.frames }, (_, f) => frameFile(slot.id, f));

const strips = {
  frames: numbered,
  // No layer of a strip is a guide, whatever it is called.
  guides: false,
  async maker(slot, cls) {
    const ms = timesOf(slot, cls), tag = slot.poses?.length ? slot.poses.map((pose, i) => `${i + 1} ${pose}`).join('   ') : slot.id;
    const write = (px, mark) => writeAse({ id: slot.id, w: cls.w, h: cls.h, px, palette: palette(), ms, tag, mark });
    return {
      settings: { ms, tag }, write,
      // A file nobody has saved yet follows the slot's times and poses.
      renew: ({ last, untouched, px, doc }) => untouched && Array.isArray(last.ms) && (last.tag !== tag || last.ms.join() !== ms.join()) ? { bytes: write(px, doc.mark), own: true } : null,
    };
  },
};

/** Said before the one file of a drawing is made that was begun in numbered frames: an old tab may be open. */
export const MOVE = 'This drawing moves into one file now. If any old frame tab is open in Aseprite, save it there first and close it. What you draw in an old tab after that does not reach the new file by itself.';
/** Whether the next opening makes that move. */
export const moves = (slot, cls) => !slot.section && isFramed(cls) && !existsSync(aseFile(slot.id)) && numbered(slot, cls).some(existsSync);

// Only an explicit open can write to work/. Startup, saves and Mark done just export.
export const { save: saveStrip, prepare: prepareStrip, pick: pickVersion, back: bringBack, version } = settler(strips);
export const watchFrames = (slot, cls, options) => watchWork(slot, cls, saveStrip, options);
export const watchStrips = options => watchFolders((slot, cls) => !slot.section && isFramed(cls), saveStrip, options);
