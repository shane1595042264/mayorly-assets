/**
 * Aseprite documents for strips and the avatar. A frame is always one canvas. Outside this module, pixels
 * are straight RGBA, the frames stacked top to bottom in the same order as the PNG strip.
 *
 * Keep the original chunks when reading. The desk can then change the two guides in place without
 * having to understand (or rewrite) the artist's layers, tags, notes or any newer file features.
 */
import { deflateSync, inflateSync } from 'node:zlib';
import { indexPixels } from './frames.mjs';

const LAYER = 0x2004, CEL = 0x2005, TAGS = 0x2018, PALETTE = 0x2019, NOTE = 0x2020;
const UNDER = 'the tomato, only to see', OVER = 'over it, only to see';
const guide = (name) => name === UNDER || name === OVER;
const word = (b, at) => b.readUInt16LE(at);
const long = (b, at) => b.readUInt32LE(at);
const pad = (n) => Buffer.alloc(n);
const words = (...ns) => Buffer.from(ns.flatMap((n) => [n, n >> 8]));
const longs = (...ns) => Buffer.from(ns.flatMap((n) => [n, n >> 8, n >> 16, n >> 24]));
const string = (s) => Buffer.concat([words(Buffer.byteLength(s)), Buffer.from(s)]);
const size = (parts) => parts.reduce((sum, b) => sum + b.length, 0);
const chunk = (type, ...data) => Buffer.concat([longs(6 + size(data)), words(type), ...data]);
const kind = (chunk) => word(chunk, 4);

// Aseprite's frame header has two chunk counts. Older readers take the first, a 16-bit word.
function pack(header, frames) {
  const body = frames.map(({ head, chunks }) => {
    const out = Buffer.from(head);
    out.writeUInt32LE(16 + size(chunks), 0);
    out.writeUInt16LE(Math.min(65535, chunks.length), 6);
    out.writeUInt32LE(chunks.length, 12);
    return Buffer.concat([out, ...chunks]);
  });
  const file = Buffer.concat([header, ...body]);
  file.writeUInt32LE(file.length, 0);
  return file;
}

const layer = (name, flags, opacity = 255) =>
  chunk(LAYER, words(flags, 0, 0, 0, 0, 0), Buffer.from([opacity, 0, 0, 0]), string(name));

const cel = (index, z, w, h, pixels) =>
  chunk(CEL, words(index, 0, 0), Buffer.from([255]), words(2, z), pad(5), words(w, h), deflateSync(pixels));

/**
 * The desk's mark in a document: a word of its own in the note Aseprite keeps with a sprite (Sprite,
 * Properties, User Data). It stays through every save, so the desk knows a save of the document it made
 * last from one out of a tab that has an earlier one open.
 */
const MARK = /^art desk ([0-9a-f]{8})$/;
const note = text => chunk(NOTE, longs(1), string(text));
function markOf({ frames }) {
  for (const c of frames[0].chunks) {
    if (kind(c) !== NOTE || !(long(c, 6) & 1)) continue;
    const found = MARK.exec(c.toString('utf8', 12, 12 + word(c, 10)));
    if (found) return found[1];
  }
  return null;
}

/** One named animation with the master swatches, 1x1 grid and one editable layer. */
export function writeAse({ id, w, h, ms, palette, px, under, over, tag = id, mark }) {
  // Avatar guides need RGBA. A strip can use the same indices as its PNG.
  const indexed = !under && indexPixels(px, palette);
  const count = ms.length, stride = w * h * (indexed ? 1 : 4);
  const colours = indexed ? [0, ...indexed.pal] : palette;
  const header = Buffer.concat([longs(0), words(0xa5e0, count, w, h, indexed ? 8 : 32), longs(1), words(ms[0]),
    pad(12), words(colours.length), Buffer.from([1, 1]), words(0, 0, 1, 1), pad(84)]);
  const swatches = chunk(PALETTE, longs(colours.length, 0, colours.length - 1), pad(8),
    Buffer.from(colours.flatMap((c, i) => [0, 0, c >> 16, c >> 8, c, indexed && !i ? 0 : 255])));
  const tags = chunk(TAGS, words(1), pad(8), words(0, count - 1), pad(13), string(tag));
  // Aseprite selects the bottom layer on open. Put the guide above it in the list, but give
  // each cel a z-index of -2 so the tomato is behind the pencil on the canvas.
  const layers = [layer('draw here', 3)];
  if (under) layers.push(layer(UNDER, 1));
  if (over) layers.push(layer(OVER, 1, 90));
  return pack(header, ms.map((duration, f) => {
    const head = Buffer.concat([longs(0), words(0xf1fa, 0, duration, 0), longs(0)]);
    // A note right behind the colours is the sprite's own.
    const chunks = f ? [] : [swatches, ...(mark ? [note(`art desk ${mark}`)] : []), ...layers, tags];
    const slice = (p) => {
      if (p.length !== count * stride) throw new Error('The layer does not fit the frames.');
      return p.subarray(f * stride, (f + 1) * stride);
    };
    chunks.push(cel(0, 0, w, h, slice(indexed?.indices ?? px)));
    if (under) chunks.push(cel(1, -2, w, h, slice(under)));
    if (over) chunks.push(cel(2, 0, w, h, slice(over)));
    return { head, chunks };
  }));
}

// ---------------------------------------------------------------- reading

function check(ok) {
  if (!ok) throw new Error('The Aseprite file is incomplete or invalid.');
}

/** The new palette can give any range of entries, each with alpha and an optional name. */
function colours(c, pal) {
  if (kind(c) === PALETTE) {
    const first = long(c, 10), last = long(c, 14);
    check(first <= last && last < long(c, 6));
    pal.length = long(c, 6);
    let pos = 26;
    for (let i = first; i <= last; i++) {
      const named = word(c, pos) & 1;
      pal[i] = c.subarray(pos + 2, pos + 6);
      pos += 6;
      if (named) pos += 2 + word(c, pos);
      check(pos <= c.length);
    }
    return;
  }
  // Both older formats use packets of colours, one of them with only six bits per channel.
  const channel = (v) => kind(c) === 0x0011 ? (v << 2) | (v >> 4) : v;
  let pos = 8, index = 0;
  for (let n = word(c, 6); n > 0; n--) {
    index += c[pos++];
    const count = c[pos++] || 256;
    check(pos + count * 3 <= c.length);
    for (let i = 0; i < count; i++)
      pal[index++] = [channel(c[pos++]), channel(c[pos++]), channel(c[pos++]), 255];
  }
}

function parse(bytes) {
  const file = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  check(file.length >= 128 && long(file, 0) === file.length && word(file, 4) === 0xa5e0);
  const header = file.subarray(0, 128), flags = long(file, 14);
  const count = word(file, 6), w = word(file, 8), h = word(file, 10), depth = word(file, 12);
  check(w && h && count && [8, 16, 32].includes(depth));
  const layers = [], frames = [];
  let pos = 128, palette = [];
  for (let f = 0; f < count; f++) {
    const head = file.subarray(pos, pos + 16);
    check(head.length === 16 && word(head, 4) === 0xf1fa);
    const end = pos + long(head, 0);
    check(end <= file.length);
    pos += 16;
    const chunks = [], cels = new Map();
    for (let n = long(head, 12) || word(head, 6); n > 0; n--) {
      const len = long(file, pos);
      check(len >= 6 && pos + len <= end);
      const c = file.subarray(pos, pos + len);
      pos += len;
      chunks.push(c);
      if (kind(c) === LAYER) {
        const nameEnd = 24 + word(c, 22);
        check(nameEnd <= c.length);
        const type = word(c, 8), level = word(c, 10);
        const opacity = (flags & 1) && (!type || (flags & 2)) ? c[18] : 255;
        layers.push({ name: c.toString('utf8', 24, nameEnd), flags: word(c, 6), type, level, opacity });
      } else if (kind(c) === CEL) {
        check(c.length >= 24 && word(c, 6) < layers.length);
        cels.set(word(c, 6), c);
      }
    }
    check(pos === end);
    // Some files include an old palette in the same frame for earlier readers.
    const modern = chunks.some((c) => kind(c) === PALETTE);
    palette = palette.slice();
    for (const c of chunks) {
      if (modern ? kind(c) === PALETTE : kind(c) === 4 || kind(c) === 0x11) colours(c, palette);
    }
    frames.push({ head, chunks, cels, palette });
  }
  check(pos === file.length);
  return { header, w, h, depth, layers, frames, transparent: header[28] };
}

/** Linked cels share only the image. Position, opacity and z-index belong to this frame. */
function image(doc, c) {
  const seen = new Set();
  while (word(c, 13) === 1) {
    check(!seen.has(c));
    seen.add(c);
    c = doc.frames[word(c, 22)]?.cels.get(word(c, 6));
    check(c);
  }
  const type = word(c, 13), w = word(c, 22), h = word(c, 24);
  if (type !== 0 && type !== 2) throw new Error('Use an image layer for this drawing.');
  const len = w * h * (doc.depth / 8);
  const data = c.subarray(26);
  const px = type ? inflateSync(data, { maxOutputLength: len }) : data;
  check(px.length === len);
  return { w, h, px };
}

/** Straight alpha over the layers below. Rounding must never hide a soft edge from the checks. */
function place(dst, i, r, g, b, a) {
  if (!a) return;
  const below = dst[i + 3] * (1 - a / 255), alpha = a + below;
  dst[i] = Math.round((r * a + dst[i] * below) / alpha);
  dst[i + 1] = Math.round((g * a + dst[i + 1] * below) / alpha);
  dst[i + 2] = Math.round((b * a + dst[i + 2] * below) / alpha);
  dst[i + 3] = a === 255 || dst[i + 3] === 255 ? 255 : Math.max(1, Math.min(254, Math.round(alpha)));
}

function paint(doc, frame, dst, layer, c) {
  const { w, h, px } = image(doc, c);
  const dx = c.readInt16LE(8), dy = c.readInt16LE(10);
  const opacity = (layer.opacity * c[12]) / (255 * 255);
  for (let y = Math.max(0, -dy); y < Math.min(h, doc.h - dy); y++) {
    for (let x = Math.max(0, -dx); x < Math.min(w, doc.w - dx); x++) {
      const i = ((y + dy) * doc.w + x + dx) * 4;
      const p = (y * w + x) * (doc.depth / 8);
      if (doc.depth === 32) place(dst, i, px[p], px[p + 1], px[p + 2], px[p + 3] * opacity);
      else if (doc.depth === 16) place(dst, i, px[p], px[p], px[p], px[p + 1] * opacity);
      else {
        if (px[p] === doc.transparent && !(layer.flags & 8)) continue;
        const colour = frame.palette[px[p]];
        check(colour);
        place(dst, i, colour[0], colour[1], colour[2], colour[3] * opacity);
      }
    }
  }
}

/** Each group is one entry in the stack. Skip a hidden group with all its children. */
function flatten(doc, frame, dst, guides) {
  const root = [], stack = [root];
  doc.layers.forEach((layer, index) => {
    const { level, flags, name, type } = layer;
    const parent = stack[level];
    stack.length = level + 1;
    if (!parent || !(flags & 1) || (guides && guide(name))) return;
    const c = frame.cels.get(index), z = c?.readInt16LE(15) ?? 0;
    const children = type === 1 ? [] : null;
    if (children) stack.push(children);
    if (children || c) parent.push({ layer, c, children, order: index + z, z });
  });
  const draw = (items, out) => {
    items.sort((a, b) => a.order - b.order || a.z - b.z);
    for (const { layer, c, children } of items) {
      if (!children) paint(doc, frame, out, layer, c);
      else if (layer.opacity === 255) draw(children, out);
      else {
        const group = new Uint8Array(out.length);
        draw(children, group);
        for (let i = 0; i < out.length; i += 4)
          place(out, i, group[i], group[i + 1], group[i + 2], group[i + 3] * layer.opacity / 255);
      }
    }
  };
  draw(root, dst);
}

/** Read every visible layer of the drawing, even if the artist has locked it. */
export function readAse(bytes, { guides = true } = {}) {
  const doc = parse(bytes);
  const { w, h, layers, frames } = doc, stride = w * h * 4;
  const px = new Uint8Array(stride * frames.length);
  frames.forEach((frame, i) => flatten(doc, frame, px.subarray(i * stride, (i + 1) * stride), guides));
  const ms = frames.map(({ head }) => word(head, 8) || word(doc.header, 18));
  return { w, h, layers, frames: frames.length, ms, px, mark: markOf(doc) };
}

/** The same document with other times on its frames. Nothing else in it changes, not a byte. */
export function setTimes(bytes, ms) {
  parse(bytes); // throws for what is no document
  const out = Buffer.from(bytes);
  let at = 128;
  for (let f = 0; f < out.readUInt16LE(6); f++) {
    if (f < ms.length) out.writeUInt16LE(Math.round(ms[f]), at + 8);
    at += out.readUInt32LE(at);
  }
  return out;
}

// ---------------------------------------------------------------- updating the guides

/** Keep the old guide if a colour cannot be represented after a change of colour mode. */
function guidePixels(doc, frame, px) {
  if (doc.depth === 32) return px;
  const out = new Uint8Array(px.length * doc.depth / 32);
  const indices = new Map();
  if (doc.depth === 8) frame.palette.forEach((rgba, i) => {
    if (i !== doc.transparent && i < 256) indices.set(rgba.join(), i);
  });
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (doc.depth === 16) {
      if (a && (px[i] !== px[i + 1] || px[i] !== px[i + 2])) return null;
      out[i / 2] = px[i];
      out[i / 2 + 1] = a;
    } else {
      const index = a ? indices.get(px.subarray(i, i + 4).join()) : doc.transparent;
      if (index == null) return null;
      out[i / 4] = index;
    }
  }
  return out;
}

/** Replace only guide cels. Aseprite may have dropped a completely clear cel on save. */
export function renewAse(bytes, { under, over }) {
  const doc = parse(bytes), { w, h } = doc, stride = w * h * 4;
  doc.layers.forEach(({ name }, index) => {
    if (!guide(name)) return;
    const strip = name === UNDER ? under : over;
    if (!strip) return;
    check(strip.length > 0 && strip.length % stride === 0);
    doc.frames.forEach((frame, f) => {
      const at = Math.min(f * stride, strip.length - stride);
      const pixels = guidePixels(doc, frame, strip.subarray(at, at + stride));
      if (!pixels) return;
      const replacement = cel(index, name === UNDER ? -2 : 0, w, h, pixels);
      const old = frame.cels.get(index);
      if (old) frame.chunks[frame.chunks.indexOf(old)] = replacement;
      else frame.chunks.push(replacement);
    });
  });
  return pack(doc.header, doc.frames);
}
