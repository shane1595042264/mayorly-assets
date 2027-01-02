/**
 * desk.json: every slot's state (to draw, drawing, passing, done, and what its checks say), which
 * shanejli.com/art-desk reads from GitHub to show the desk on any computer, the desk running or not.
 * The pre-commit hook writes it from what is staged, as it does the README's table (scripts/made.mjs).
 *
 * Run: node scripts/desk-state.mjs            from the files here
 *      node scripts/desk-state.mjs --staged   from what is staged
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deskJson } from '../lib/deskstate.mjs';
import { fromStaged } from '../lib/staged.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const json = await (process.argv.includes('--staged') ? fromStaged(deskJson) : deskJson());
writeFileSync('desk.json', json);
const { slots, avatar } = JSON.parse(json);
const tickets = slots.filter((s) => s.ticket).length;
console.log(`desk.json: ${slots.length - tickets} app slots, ${avatar.slots.length} avatar slots, ${tickets} tickets`);
