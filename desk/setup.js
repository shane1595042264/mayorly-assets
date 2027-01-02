// The website starts the desk. The page only shows its progress and the one-time setup.
import { start, stop } from './source.js';

const $ = id => document.getElementById(id);
const mac = {
  shell: 'Terminal',
  line: 'cd ~/Documents && { [ -d mayorly-assets ] || git clone https://github.com/shane1595042264/mayorly-assets.git; } && cd mayorly-assets && npm run app',
  steps: `<li><b>Needs three things first</b>Node.js, git signed in to GitHub, and Apple's command line tools (<code>xcode-select --install</code>).</li>
    <li><b>Finds the repo</b>mayorly-assets in your Documents, or a fresh clone there.</li>
    <li><b>Makes the app</b>Art Desk, in Applications. Open it from Spotlight for the desk in a window of its own.</li>
    <li><b>Wires up Start</b>The mayorly-art:// link this page opens, which starts the desk with no window.</li>`,
};
const windows = {
  shell: 'PowerShell',
  line: 'irm https://shanejli.com/art-desk/install.ps1 | iex',
  steps: `<li><b>Gets what is missing</b>Git and Node.js, through winget, which asks before it installs.</li>
    <li><b>Finds the repo</b>A clone of mayorly-assets anywhere on the computer, or a fresh one in Documents\\Mayorly.</li>
    <li><b>Signs git in once</b>So the desk can send your drawings to GitHub with nobody typing a git command.</li>
    <li><b>Wires up Start</b>The mayorly-art:// link this page opens, and an Art desk shortcut in Start and on the desktop.</li>`,
};

let instructions;
function showSetup(computer) {
  const next = computer === 'mac' ? mac : windows;
  if (instructions === next) return;
  instructions = next;
  $('setup-intro').textContent = (next === mac ? 'Once per Mac, in Terminal.' : 'Once per Windows computer, in PowerShell.')
    + ' After that, Start on this page opens the desk here, and what you draw reaches GitHub (and this page) on its own.';
  $('command').textContent = next.line;
  $('steps').innerHTML = next.steps;
}

function progress({ state, computer, seconds, note }) {
  if (note) return note;
  if (state === 'blocked') return 'Chrome is blocking this page from reaching this computer. Click the icon left of the address, allow Local network access, and press Start again.';
  if (state === 'failed') return 'No desk answered on this computer. Set it up once with the line below.';
  if (computer === 'mac') return 'Starting the desk on this Mac. If your browser asks to open Art Desk, choose Open, and allow this page to reach this computer.'
    + (seconds > 10 ? ' Nothing happening? Open Art Desk from Spotlight. It is the same desk. If it is not there, run the line at the bottom once.' : '');
  if (computer === 'windows') return 'Starting the desk on this computer. If Chrome asks to open Mayorly Art Desk, choose Open (tick Always allow), and Allow it to reach this computer. A first start may take a minute while it fetches the repo.'
    + (seconds > 10 ? ' Nothing happening? This computer is not set up yet. Run the line at the bottom once.' : '');
  return 'Waiting for a desk on this computer. The desk runs on a Mac or a Windows computer, with Aseprite. Open this page there and press Start.';
}

export function starting(message) {
  const { computer, state } = message;
  showSetup(computer);
  $('start').disabled = state === 'starting';
  $('start').textContent = state === 'starting' ? 'Starting' : 'Start';
  $('banner').hidden = state === 'idle';
  $('note').textContent = state === 'idle' ? '' : progress(message);
  $('setup').classList.toggle('hot', state === 'failed');
  if (state === 'failed') $('setup').scrollIntoView({ block: 'center' });
}

function ago(time) {
  const s = (Date.now() - time) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

let lastRead;
export function mark(time, error) {
  if (time != null) lastRead = time;
  const source = $('source');
  source.classList.toggle('bad', !!error);
  source.textContent = error ? lastRead != null ? 'Could not refresh, showing the last read from GitHub' : error
    : `From GitHub, updated ${ago(lastRead)}`;
}

export function setup(toast) {
  $('published').hidden = $('setup').hidden = false;
  showSetup('other');
  $('start').addEventListener('click', start);
  $('stop').addEventListener('click', stop);
  $('copy').addEventListener('click', async () => {
    // Clipboard access may be denied to a sandbox. Leave the line selected in that case.
    window.getSelection().selectAllChildren($('command'));
    try {
      if (!document.execCommand('copy')) await navigator.clipboard.writeText(instructions.line);
      toast(`Copied. Paste it into ${instructions.shell} and press Enter.`);
    } catch {
      toast('Select the line and copy it.', true);
    }
  });
}
