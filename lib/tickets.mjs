// Drawings asked for by any product. The app's and the avatar's own are in slots/, each with a canvas out
// of classes.json; the app copies what it finds there. Anything else is a ticket, tickets/<id>.json, with
// its canvas written in it (npm run ticket makes one). Its picture is art/<id>@1x.png like every other,
// and since no file in slots/ has its name, the Mayorly app never takes it.
//
// This repository is public and git keeps everything: a ticket holds what the drawing needs and no more.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Who a drawing can be for. Only what is public already: a product is added here the day it is
 * announced, never before. The tomato is no product of its own but a character, public as Mayorly's pet.
 */
export const PRODUCTS = [
  { id: 'mayorly', name: 'Mayorly' },
  { id: 'site', name: 'shanejli.com' },
  { id: 'vlog', name: 'The vlog' },
  { id: 'brand', name: 'The brand' },
  { id: 'avatar', name: 'The streaming avatar' },
  { id: 'tomato', name: 'The tomato' },
];
/** Who can ask: a unit, never a person or a chat. */
export const UNITS = [
  { id: 'hq', name: 'HQ' }, { id: 'art-desk', name: 'Art Desk' }, { id: 'mayorly', name: 'Mayorly' },
  { id: 'site', name: 'shanejli.com' }, { id: 'vlog', name: 'The vlog' }, { id: 'stream', name: 'The stream' },
];
/** What opens a drawing. A name out of this list, never a path or a command: those stay in code. */
export const TOOLS = ['aseprite'];
/** One picture, or its frames stacked top to bottom, in the palette of this repository. */
export const FORMATS = ['png'];
export const LIMITS = { side: [8, 320], frames: 12, ms: [20, 10_000], colors: [2, 48], need: 140, shows: 80, done: 200 };

const FIELDS = ['id', 'product', 'need', 'size', 'colors', 'format', 'frames', 'tool', 'asked', 'done', 'status'];
const whole = (n, [least, most]) => Number.isInteger(n) && n >= least && n <= most;

/** What does not belong in a public file. A net, not a licence: whoever writes the line answers for it. */
function tooMuch(text) {
  if (/(^|[\s"'(])(~|\.{1,2})?\/[\w.-]+\/|[a-z]:\\|\/Users\b/i.test(text)) return 'a path on a computer';
  if (/https?:|www\.|\b[\w-]+\.(com|app|org|net|io)\b/i.test(text)) return 'an address';
  if (/\S+@\S+\.\S+|(^|\s)@\w/.test(text)) return 'a person\'s address or name';
  if (/[$€£¥]\s?\d|\d\s?[$€£¥]|\b\d+([.,]\d+)?\s?(dollars?|usd|eur|euros?|cents?)\b/i.test(text)) return 'a price';
  if (/["“”«»]/.test(text)) return 'a quotation';
  if (/\b(launch|release|announce)(s|es|d|ed|ing|ment)?\b|\b(app|play) store\b|\bon (steam|etsy|itch)\b/i.test(text)) return 'a plan, a launch or a store';
  if (/\b20\d\d\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/i.test(text)) return 'a date';
  return null;
}

/** Everything wrong with a ticket, each in a line that says what to do. Nothing for a good one. */
export function problems(t) {
  const out = [];
  const say = (bad, why) => { if (bad) out.push(why); };
  const line = (field, text, most) => {
    if (typeof text !== 'string' || !text.trim()) return out.push(`${field} is missing`);
    if (/[\r\n]/.test(text) || text !== text.trim()) out.push(`${field} has to be one line`);
    if (text.length > most) out.push(`${field} has ${text.length} letters, ${most} at most`);
    const why = tooMuch(text);
    if (why) out.push(`${field} holds ${why}. This file is public for good: say only what to draw`);
  };
  if (!t || typeof t !== 'object' || Array.isArray(t)) return ['it is no ticket'];
  for (const key of Object.keys(t)) say(!FIELDS.includes(key), `"${key}" is no field of a ticket`);
  const product = PRODUCTS.find(p => p.id === t.product);
  say(!t.product, `product is missing: one of ${PRODUCTS.map(p => p.id).join(', ')}`);
  say(t.product && !product, `"${t.product}" is not a product on the list: ${PRODUCTS.map(p => p.id).join(', ')}`);
  say(typeof t.id !== 'string' || !/^[a-z]+(\.[a-z0-9]+(-[a-z0-9]+)*)+$/.test(t.id) || t.id.length > 48, 'id is small letters, numbers and dots, its product first: tomato.hands');
  say(product && typeof t.id === 'string' && !t.id.startsWith(`${product.id}.`), `id begins with its product: ${product?.id}.`);
  line('need', t.need, LIMITS.need);
  line('done', t.done, LIMITS.done);
  say(!Array.isArray(t.size) || t.size.length !== 2 || !t.size.every(n => whole(n, LIMITS.side)), `size is width and height of one frame, ${LIMITS.side.join(' to ')} each`);
  say(!whole(t.colors, LIMITS.colors), `colors is ${LIMITS.colors.join(' to ')}`);
  say(!FORMATS.includes(t.format), `format is one of ${FORMATS.join(', ')}`);
  say(!TOOLS.includes(t.tool), `tool is one of ${TOOLS.join(', ')}`);
  say(!UNITS.some(u => u.id === t.asked?.by), `who asked is missing or not a unit: one of ${UNITS.map(u => u.id).join(', ')}`);
  say(!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t.asked?.on ?? ''), 'the day it was asked for is missing');
  say(!['open', 'done'].includes(t.status), 'status is open or done');
  if (t.frames !== undefined) {
    if (!Array.isArray(t.frames) || t.frames.length < 2 || t.frames.length > LIMITS.frames) out.push(`frames are 2 to ${LIMITS.frames}, or none for one picture`);
    else t.frames.forEach((f, i) => {
      line(`frame ${i + 1}`, f?.shows, LIMITS.shows);
      say(!whole(f?.ms, LIMITS.ms), `frame ${i + 1} lasts ${LIMITS.ms.join(' to ')} ms`);
    });
  }
  return out;
}

/** A ticket as the desk takes a slot: what each frame is for, its times, and a canvas of its own. */
export function asSlot(t) {
  const n = t.frames?.length ?? 1;
  return {
    id: t.id, product: t.product, ticket: true, class: null, need: t.need, brief: t.need, use: '', done: t.done, asked: t.asked, tool: t.tool,
    status: t.status, blocks: 'later', poses: t.frames?.map(f => f.shows), ms: t.frames?.map(f => f.ms),
    canvas: { w: t.size[0], h: t.size[1], frames: n, ...(n > 1 ? { strip: true } : {}), colors: t.colors, sparse: true },
  };
}

const json = file => JSON.parse(readFileSync(file, 'utf8'));
export const ticketFile = id => `tickets/${id}.json`;
/** Every ticket there is. One that is no good is passed over, and scripts/tickets-test.mjs fails for it. */
export function readTickets(dir = '.') {
  const folder = join(dir, 'tickets');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter(f => f.endsWith('.json')).sort().flatMap(f => {
    try { const t = json(join(folder, f)); return problems(t).length || `${t.id}.json` !== f ? [] : [asSlot(t)]; } catch { return []; }
  });
}

/** Whose drawing it is. The app's and the avatar's go by where they always were; a ticket says it. */
export const productOf = slot => slot.product ?? (slot.section === 'avatar' ? 'avatar' : 'mayorly');
export const classOf = (slot, classes) => slot.canvas ?? classes[slot.class];

/** A drawing by its id, wherever it is written down: { slot, cls, classes, source } or null. */
export function findSlot(id, dir = '.') {
  if (!/^[\w.-]+$/.test(id)) return null;
  const { classes } = json(join(dir, 'classes.json'));
  const source = join(dir, 'slots', `${id}.json`);
  if (existsSync(source)) {
    const slot = json(source);
    return { slot, cls: classes[slot.class], classes, source };
  }
  const slot = readTickets(dir).find(s => s.id === id);
  return slot ? { slot, cls: slot.canvas, classes, source: join(dir, ticketFile(id)) } : null;
}

/** Changes what is written down about a drawing, and nothing else in its file. */
export function changeSlot({ source }, change) {
  const raw = json(source);
  change(raw);
  writeFileSync(source, JSON.stringify(raw, null, 2) + '\n');
}
