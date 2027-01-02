/** One place that prints a slot: header, spec, brief, note, sketch. brief and sketch both use it. */
import { isFramed } from './frames.mjs';
import { aseFile } from './work.mjs';
import { canvasOf } from './validate.mjs';
const B = s => `\x1b[1m${s}\x1b[0m`, D = s => `\x1b[2m${s}\x1b[0m`, R = s => `\x1b[31m${s}\x1b[0m`;
const wrap = (t, ind = '  ') => ind + t.replace(/(.{78}\s)/g, '$1\n' + ind);
export const LEGEND = '# outline   - shadow   o mid   + light   = accent   . transparent';

export function printSlot(s, classes, { grid = null } = {}) {
  const c = classes[s.class], animation = !s.section && isFramed(c);
  const d = animation ? c : canvasOf(c);
  console.log(`\n${B(s.id)}  ${s.section ? D(`[VTuber avatar ${s.order}]`) : s.blocks === 'v0' ? R('[blocks first playable]') : D('[v1]')}\n`);
  console.log(`  ${B(d.w + 'x' + d.h)}${c.grid ? D(`  = a 4 x 4 grid of ${c.w / 4}x${c.h / 4} cells`) : ''}`);
  const layout = animation ? ' on one timeline' : c.strip ? ', stacked top to bottom' : '';
  console.log(`  ${c.frames > 1 ? c.frames + ' frames' + layout + '  ' : ''}max ${c.colors} colours  anchor ${c.anchor}${c.opaque ? '  fully opaque' : ''}`);
  if (s.bays) console.log(`  bays  ${s.bays.rects.map(([x, y, w, h]) => `${w}x${h} at (${x},${y})`).join(', ')}  ${D(`the game draws ${s.bays.holds} here, keep flat`)}`);
  if (animation) console.log(`  draw  ${aseFile(s.id)}  (Enter plays the loop)`);
  console.log(`  ${animation ? 'strip' : 'file'}  art/${s.id}@1x.png\n`);
  if (s.section === 'avatar') {
    const [x, y, w, h] = s.at;
    console.log(`  ${w}x${h} at (${x},${y}) on each ${c.w}x${c.h} canvas. Draw on "draw here".`);
    console.log(wrap(s.use));
    if (c.frames > 1) s.poses.forEach((pose, i) => console.log(`  ${i + 1}  ${s.ms[i]} ms  ${pose}`));
  }
  console.log(wrap(s.brief) + '\n');
  const rows = grid || s.sketch;
  if (rows) {
    if (s.sketchNote) console.log(wrap(s.sketchNote) + '\n');
    for (const r of rows) console.log('  ' + r.split('').join(' '));
    console.log('\n' + D('  ' + LEGEND));
  }
}
