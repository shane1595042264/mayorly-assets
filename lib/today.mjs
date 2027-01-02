// The drawings to do first, out of a file somebody keeps on this computer. Where it is, is a setting of
// this computer (.desk/settings.json, never committed; node scripts/today.mjs <path>). What it says is
// read for this desk's own page and goes nowhere else: desk.json, a commit and the branch of work in
// progress are made without it. Its reasons (`why`) are not even read.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MOST = 3;
const SETTINGS = join('.desk', 'settings.json');

export function settings() {
  try { return JSON.parse(readFileSync(SETTINGS, 'utf8')) ?? {}; } catch { return {}; }
}
/** Where today's list is, or null on a computer that has none. */
export const todayFile = () => process.env.ART_DESK_TODAY || settings().today || null;

const line = v => typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, 300) : null;
const USUAL = 'so this is the usual order';

/** { slots: [{ id, number, skill, tip, check }], problem } with at most three, and only drawings in `known`. */
export function readToday(file, known) {
  if (!file) return null;
  if (!existsSync(file)) return { slots: [], problem: `Today's list is not where it was, ${USUAL}.` };
  let list;
  try { list = JSON.parse(readFileSync(file, 'utf8')).today; } catch { /* half written, or no JSON */ }
  if (!Array.isArray(list) || !list.every(x => typeof x?.slot === 'string')) return { slots: [], problem: `Today's list could not be read, ${USUAL}.` };
  // One named twice is the first of the two, and what this desk does not have takes nobody's place.
  const ids = list.filter((x, i) => list.findIndex(y => y.slot === x.slot) === i);
  const slots = ids.filter(x => known.has(x.slot)).slice(0, MOST).map(({ slot, lesson }) => ({
    id: slot, number: Number.isInteger(lesson?.number) ? lesson.number : null, skill: line(lesson?.skill), tip: line(lesson?.tip), check: line(lesson?.check),
  }));
  const missing = ids.filter(x => !known.has(x.slot)).map(x => line(x.slot) ?? 'nothing'), named = missing.slice(0, MOST);
  const names = named.length < 2 ? named.join('') : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
  return { slots, problem: missing.length ? `Today's list names ${names}${missing.length > named.length ? ` and ${missing.length - named.length} more` : ''}, which this desk does not have${slots.length ? '' : `, ${USUAL}`}.` : null };
}
