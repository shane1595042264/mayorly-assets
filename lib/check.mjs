/**
 * A drawing against its slot: the standard (lib/validate.mjs, which the workshop has a copy of, byte
 * for byte) and what only this desk knows. A letter sheet is finished when every letter on it is
 * drawn; a loop with frames still as they began says so, and is no worse for it, since a blink can be
 * one frame in four.
 */
import { validate } from './validate.mjs';
import { parsePNG } from './validate.mjs';
import { baseFrames } from './base.mjs';
import { readSheet } from './font.mjs';

export async function checkSlot(bytes, slot, cls, { master = null, dir = '.' } = {}) {
  const r = await validate(bytes, { ...cls, id: slot.id, masterPalette: master, bays: slot.bays });
  const add = (c) => {
    r.checks.push(c);
    if (c.ok) return;
    if (c.soft) r.warnings.push(c);
    else { r.blocking.push(c); r.ok = false; }
  };
  if (!r.checks.some((c) => c.id === 'canvas.size' && c.ok)) return r;

  if (cls.sheet) {
    const P = await parsePNG(bytes);
    const got = P.px ? readSheet(P.px, P.meta.w, slot.chars) : new Map();
    const missing = [...slot.chars].filter((c) => !got.has(c));
    r.letters = { drawn: got.size, total: slot.chars.length, missing: missing.join('') };
    add({ id: 'letters.all', ok: !missing.length, label: 'Every letter is drawn', soft: false,
      value: missing.length ? `${got.size} of ${slot.chars.length}, still to draw: ${missing.join(' ')}` : `all ${slot.chars.length}`,
      fix: 'Draw each letter in its own cell in any dark colour. The pale colours the sheet is ruled in are paper and never count as ink.' });
  } else if (cls.strip && cls.frames > 1 && slot.base) {
    const still = await baseFrames(bytes, slot, cls, dir);
    add({ id: 'frames.moved', ok: !still.length, label: 'Every frame is drawn on', soft: true,
      value: still.length ? `frame ${still.map((f) => f + 1).join(', ')} still as it began` : `all ${cls.frames}`,
      fix: 'Fine if you mean it: a frame may stay as it was, such as three still ones round a blink.' });
  }
  return r;
}
