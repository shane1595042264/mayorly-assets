/**
 * Regenerate the status table in README.md from the files here. The pre-commit hook does it from what is
 * staged (scripts/made.mjs), so nobody has to remember this.
 * Run: node scripts/readme-status.mjs [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { statusTable, withTable } from '../lib/readme.mjs';

const { text, done, all, todayLeft } = await statusTable();
const src = readFileSync('README.md', 'utf8'), next = withTable(src, text);
if (next === null) { console.error('README is missing the STATUS markers'); process.exit(1); }

if (process.argv.includes('--check')) {
  if (next !== src) { console.error('README status table is stale. Run: tf status'); process.exit(1); }
  console.log('README status table is current');
} else {
  writeFileSync('README.md', next);
  console.log(`README updated: ${done}/${all} drawn, ${todayLeft} of today's to draw`);
}
