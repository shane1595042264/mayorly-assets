// Only the flat PNG travels. The artist keeps the layered document on this computer. Beside the drawing
// it has two locked guides: what is under it on the avatar, and what is over it. What becomes of a save
// is in lib/settle.mjs.
import { readFileSync } from 'node:fs';
import { avatarAt, isPart } from '../desk/avatar.js';
import { LAYOUT } from '../desk/expressions.js';
import { renewAse, writeAse } from './ase.mjs';
import { slotStates } from './deskstate.mjs';
import { settler } from './settle.mjs';
import { parsePNG } from './validate.mjs';
import { aseFile, palette, strip, watchFolders, watchWork } from './work.mjs';
export { aseFile };

// No body is invented for the first canvas. The corners are on the locked layer,
// behind any drawings. Two ticks at either side give the level of the ground.
function ruler(slot, w, h, frame) {
  const [x, y, width, height] = slot.at;
  const tick = (a, b) => frame.set([0x7f, 0x70, 0x8a, 255], (b * w + a) * 4);
  for (const [a, dx] of [[x, 1], [x + width - 1, -1]]) {
    for (const [b, dy] of [[y, 1], [y + height - 1, -1]]) {
      tick(a, b);
      tick(a + dx, b);
      tick(a, b + dy);
    }
  }
  if (slot.id === 'vt.body' || slot.id.startsWith('vt.body.')) {
    tick(w / 2, 0);
    tick(w / 2, h - 1);
    for (const a of [0, 1, w - 2, w - 1]) tick(a, LAYOUT.ground);
  }
}

function place(dst, src, { x, y, frame, half }) {
  const n = LAYOUT.size;
  for (let j = 0; j < n; j++) {
    if (j + y < 0 || j + y >= n) continue;
    for (let i = half === 'right' ? n / 2 : 0; i < (half === 'left' ? n / 2 : n); i++) {
      if (i + x < 0 || i + x >= n) continue;
      const p = ((frame * n + j) * n + i) * 4;
      if (src[p + 3]) dst.set(src.subarray(p, p + 4), ((j + y) * n + i + x) * 4);
    }
  }
}

// Use the same pose as the page. Split the stack at the chosen piece, never
// putting its own pixels (or an example from the desk) into either guide.
export async function guides(slot, cls) {
  const size = cls.w * cls.h * 4;
  const under = new Uint8Array(size * cls.frames);
  const over = isPart(slot.id) ? new Uint8Array(under.length) : undefined;
  const slots = over && new Map((await slotStates('avatar')).map(s => [s.id, s]));
  const seen = new Map();
  for (let frame = 0; frame < cls.frames; frame++) {
    const slice = px => px.subarray(frame * size, (frame + 1) * size);
    let dst = slice(under);
    ruler(slot, cls.w, cls.h, dst);
    if (!over) continue;
    const { pieces } = avatarAt(slots, { slot: slot.id, guide: true, frame });
    for (const piece of pieces) {
      if (piece.id === slot.id) { dst = slice(over); continue; }
      if (!seen.has(piece.id)) {
        const p = await parsePNG(readFileSync(strip(piece.id)));
        seen.set(piece.id, p.meta?.w === cls.w && p.meta.h === cls.h * slots.get(piece.id).frames ? p.px : null);
      }
      const src = seen.get(piece.id);
      if (src) place(dst, src, piece);
    }
  }
  return { under, over };
}

const parts = {
  frames: () => [],
  guides: true,
  // A canvas nobody has drawn on follows its base.
  rebase: true,
  async maker(slot, cls) {
    const context = await guides(slot, cls);
    const write = (px, mark) => writeAse({ id: slot.id, w: cls.w, h: cls.h, ms: slot.ms, palette: palette(), px, mark, ...context });
    return {
      settings: { ms: slot.ms }, write,
      // Every opening has the guides as they are now. In a file somebody saved nothing else is touched.
      renew: ({ untouched, px, doc }) => untouched ? { bytes: write(px, doc.mark), own: true } : { bytes: renewAse(doc.bytes, context), own: false },
    };
  },
};

/** Start working is the only place that writes to an Aseprite file (`prepareAvatar`). */
export const { save: saveAvatar, prepare: prepareAvatar, pick: pickAvatar, back: bringBackAvatar, version: avatarVersion } = settler(parts);

export const watchAvatar = (slot, cls, options) => watchWork(slot, cls, saveAvatar, options);
export const watchDocuments = options => watchFolders(slot => slot.section === 'avatar', saveAvatar, options);
