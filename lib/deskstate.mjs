/**
 * Every slot as the art desk shows it, read from the files in the current directory. The desk adds
 * what only this computer knows (when a file was saved, whether the app has it); desk.json, which
 * shanejli.com/art-desk reads from GitHub, is this alone, so it is the same on every computer.
 *
 * `phase`: todo (no canvas), blank (a canvas nobody has drawn on, or only its base), drawing
 * (started, not passing yet), passing (passes, not marked done), done.
 */
import { existsSync, readFileSync } from 'node:fs';
import { canvasOf } from './validate.mjs';
import { basesOf } from './base.mjs';
import { isFramed } from './frames.mjs';
import { aseFile } from './work.mjs';
import { loadQueue } from './queue.mjs';
import { PRODUCTS, UNITS, productOf } from './tickets.mjs';

/** Frames a second, on the whole: a slot that says how long each of its frames stays (`ms`) goes by that. */
const fpsOf = (s, cls) => (s.ms ? Math.round((s.ms.length * 10_000) / s.ms.reduce((a, b) => a + b, 0)) / 10 : cls.fps ?? 4);

export async function slotStates(section) {
  const { state, queue } = await loadQueue(section);
  const rank = new Map(queue.map((x, i) => [x.s.id, i + 1]));
  const check = (c) => ({ label: c.label, value: c.value, fix: c.fix ?? null });
  return state.map(({ s, cls, st, r }) => {
    const { w, h } = canvasOf(cls);
    const phase = st === 'todo' ? 'todo' : st === 'started' ? 'blank' : st === 'broken' ? 'drawing' : s.status === 'done' ? 'done' : 'passing';
    return {
      id: s.id,
      class: s.class,
      product: productOf(s),
      // A ticket: who asked for it, what opens it and when it is good. `need` is its one line.
      ...(s.ticket ? { ticket: true, tool: s.tool, done: s.done, asked: { ...s.asked, name: UNITS.find((u) => u.id === s.asked.by).name } } : {}),
      ...(section === 'avatar' ? { section, level: s.level, at: s.at, lift: s.lift, draw: s.draw } : {}),
      w, h,
      frames: cls.frames ?? 1,
      strip: !!cls.strip,
      // Drawn one frame at a time: where the frames are and how fast the app plays them.
      framed: isFramed(cls) ? { dir: `work/${s.id}`, file: aseFile(s.id), fps: fpsOf(s, cls), ms: s.ms ?? null, poses: s.poses ?? null, turns: s.class === 'pet.look' } : null,
      // A sheet of letters: which are drawn, in the order of its cells.
      letters: cls.sheet ? { chars: s.chars, ...(r?.letters ?? { drawn: 0, total: s.chars.length, missing: s.chars }) } : null,
      colors: cls.colors,
      blocks: s.blocks,
      order: s.order ?? null,
      rank: rank.get(s.id) ?? null,
      status: s.status ?? 'open',
      phase,
      brief: s.brief ?? '',
      use: s.use ?? '',
      sketchNote: s.sketchNote ?? null,
      sketch: !!s.sketch,
      // What it should show, by an example (desk/examples.js).
      like: s.like ?? null,
      base: basesOf(s).find((b) => b.from && existsSync(`art/${b.from}@1x.png`))?.from ?? null,
      bays: s.bays ? { holds: s.bays.holds, rects: s.bays.rects } : null,
      drawn: existsSync(`art/${s.id}@1x.png`),
      checks: r && phase !== 'blank' ? { ok: r.ok, blocking: r.blocking.map(check), warnings: r.warnings.map(check), used: r.palette?.length ?? null } : null,
    };
  }).sort((a, b) => section === 'avatar' ? a.order - b.order : a.id.localeCompare(b.id));
}

/** Everything on the desk's first tab: the app's drawings, then the tickets of every product. */
export const deskStates = async () => [...await slotStates(), ...await slotStates('tickets')];
export const productNames = Object.fromEntries(PRODUCTS.map((p) => [p.id, p.name]));

/**
 * desk.json: the slots, and with `extra` anything the writer adds (the work-in-progress branch says
 * which slots it carries drawings for, and the commit of main it was made on).
 */
export async function deskJson(extra = {}) {
  const repo = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')).name : 'mayorly-assets';
  const about = 'Every slot of the art desk, for shanejli.com/art-desk. Written by scripts/desk-state.mjs (the pre-commit hook) and the desk\'s sync; never edit it by hand.';
  const avatar = { slots: await slotStates('avatar'), working: null };
  return JSON.stringify({ about, repo, ...extra, products: productNames, slots: await deskStates(), avatar }, null, 2) + '\n';
}
