/** What is staged, written out on its own (art, slots, tickets, classes, palette), and read from there. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

/** Runs `read` in a folder that holds what the index holds: git's own, or the one GIT_INDEX_FILE names. */
export async function fromStaged(read) {
  const root = process.cwd(), dir = `.desk/staged-${process.pid}`;
  mkdirSync(`${dir}/art`, { recursive: true });
  try {
    const files = execFileSync('git', ['ls-files', '-z', '--', 'art', 'slots', 'tickets', 'classes.json', 'palette'], { encoding: 'utf8', maxBuffer: 1e8 });
    execFileSync('git', ['checkout-index', '-f', '-z', '--stdin', `--prefix=${dir}/`], { input: files });
    process.chdir(dir);
    return await read();
  } finally {
    process.chdir(root);
    rmSync(dir, { recursive: true, force: true });
  }
}
