// Only the running desk has an event stream, local files and actions. A published
// page gets commit ids from its parent and reads immutable snapshots by id.
const remote = globalThis.location?.pathname.includes('/art-desk/page/');
const RAW = 'https://raw.githubusercontent.com/shane1595042264/mayorly-assets';
// Who may talk to this page: from GitHub, the site that serves it; from a desk, the website, and what
// that desk was started with (DESK_ORIGINS, which it writes into the page).
const origins = new Set(remote ? [location.origin] : ['https://shanejli.com', 'https://www.shanejli.com',
  ...(globalThis.document?.querySelector('meta[name="art-desk-sites"]')?.content.split(' ') ?? [])]);
export const embedded = typeof window !== 'undefined' && window.parent !== window;

// A sandbox has no storage. Keep its tab preferences for this page's lifetime.
const memory = new Map();
export const store = {
  get(k) {
    try { if (!remote) return localStorage.getItem(k); } catch { /* private window */ }
    return memory.get(k) ?? null;
  },
  set(k, v) {
    try { if (!remote) return localStorage.setItem(k, v); } catch { /* private window */ }
    memory.set(k, v);
  },
};

function send(type, fields) {
  if (embedded) window.parent.postMessage({ artDesk: 1, type, ...fields }, '*');
}
export const picked = (place, id) => send('picked', { place, id });
export const start = () => send('start');
export const stop = () => send('stop');

export const petUrl = pet => remote ? null : `./codex/${pet}.webp`;
export const stockUrl = icon => remote ? null : `./stock/${icon}.svg`;

export function action(verb, id) {
  if (remote) {
    if (verb !== 'sync') send('start', { verb, id });
    return;
  }
  const path = verb === 'sync' ? 'sync' : `${verb}/${encodeURIComponent(id)}`;
  return post(path);
}

const post = path => fetch(`./api/${path}`, { method: 'POST', headers: { 'X-Art-Desk': '1' } });

// The versions of a drawing are only ever on the computer they were made on.
export const keep = (id, which, key) => post(`keep/${encodeURIComponent(id)}/${which}/${key}`);
export const bringBack = (id, name) => post(`back/${encodeURIComponent(id)}/${name}`);
/** Said and read: the old tabs are saved and closed, so the one file is made. */
export const openFirst = id => post(`first/${encodeURIComponent(id)}`);
export const update = () => post('update');
export const setTimes = id => post(`times/${encodeURIComponent(id)}`);
export const versionUrl = (id, which, key) => `./version/${encodeURIComponent(id)}/${which}.png?v=${key}`;

// A slot without times of its own plays at its class's speed.
function prepare(slots) {
  for (const s of slots) {
    if (s.framed) s.framed = { ...s.framed, ms: s.framed.ms ?? Array(s.frames).fill(1000 / s.framed.fps) };
  }
  return slots;
}

export function fromDesk(data) {
  const local = slots => prepare(slots.map(s => ({
    ...s, modified: s.mtime, art: s.mtime ? `./art/${s.id}.png?v=${s.mtime}` : null,
    sketchUrl: s.sketch ? `./sketch/${s.id}.png` : null,
  })));
  const font = data.font && { ...data.font, url: `./font.ttf?v=${data.font.at}` };
  return { ...data, font, slots: local(data.slots), avatar: { ...data.avatar, slots: local(data.avatar.slots) } };
}

export function fromGitHub(heads, main, wip) {
  const ids = new Set(wip?.wip);
  function merge(slots, drafts) {
    const byId = new Map(drafts?.map(s => [s.id, s]));
    return prepare(slots.map(original => {
      const draft = original.phase !== 'done' && ids.has(original.id) && byId.get(original.id);
      const s = draft || original;
      const sha = draft ? heads.wip.sha : heads.main.sha;
      const drawn = s.drawn ?? s.phase !== 'todo';
      const art = drawn ? `${RAW}/${sha}/art/${s.id}@1x.png` : null;
      // Old published snapshots can predate the single-file workflow. Only
      // the actual server can tell us to use the numbered PNG instructions.
      const framed = s.framed && !s.section && !s.framed.file
        ? { ...s.framed, file: `work/${s.id}/${s.id}.aseprite` } : s.framed;
      return { ...s, framed, art, wip: !!draft, sketchUrl: null, sketchNote: null, inApp: null, modified: 0, saved: null };
    }));
  }
  return {
    products: main.products ?? {},
    slots: merge(main.slots, wip?.slots),
    avatar: { slots: merge(main.avatar.slots, wip?.avatar?.slots) },
    petHint: 'The example shows once the desk runs on your computer.',
  };
}

const reads = new Map();
function read(sha) {
  if (!reads.has(sha)) {
    const request = fetch(`${RAW}/${sha}/desk.json`, { credentials: 'omit' }).then(async res => {
      if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
      const data = await res.json();
      if (!Array.isArray(data.slots) || !Array.isArray(data.avatar?.slots)) throw new Error('Missing slots.');
      return data;
    });
    reads.set(sha, request);
    request.catch(() => reads.delete(sha));
  }
  return reads.get(sha);
}

function snapshots(update, mark) {
  let latest, shown;
  return async message => {
    latest = message;
    const { heads, error } = message;
    if (!heads) return mark(null, error || 'Could not read the desk from GitHub.');
    const key = [heads.main.sha, heads.wip?.sha].join();
    if (key !== shown) {
      let data;
      try {
        const [main, wip] = await Promise.all([read(heads.main.sha), heads.wip && read(heads.wip.sha)]);
        if (latest !== message) return;
        data = fromGitHub(heads, main, wip);
      } catch {
        if (latest === message) mark(null, 'Could not read the desk from GitHub.');
        return;
      }
      shown = key;
      update(data);
    }
    mark(Math.max(Date.parse(heads.main.date), heads.wip ? Date.parse(heads.wip.date) : 0), error || heads.stale);
  };
}

function stream(update, live) {
  live('connecting');
  const events = new EventSource('./events');
  let gone, again = false;
  events.onopen = () => { clearTimeout(gone); gone = null; again = false; live('live'); };
  events.onmessage = e => update(fromDesk(JSON.parse(e.data)));
  // It said that it starts again: sending what is unsent, closing the app and opening it take a while.
  events.addEventListener('restarting', () => { again = true; live('starting again'); });
  events.onerror = () => {
    if (gone) return;
    live(again ? 'starting again' : 'reconnecting');
    gone = setTimeout(() => { live('stopped'); send('gone'); }, again ? 90_000 : 5000);
  };
}

const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const head = h => record(h) && typeof h.sha === 'string' && /^[a-f0-9]{40}$/i.test(h.sha)
  && typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(h.date) && Number.isFinite(Date.parse(h.date));
const validId = id => typeof id === 'string' && /^[\w-]+(?:\.[\w-]+)*$/.test(id);
const optionalText = s => s === undefined || typeof s === 'string';

export function connect({ update, live, setup, mark, starting, select }) {
  const refresh = snapshots(update, mark);
  if (remote) setup();
  else stream(update, live);
  if (!embedded) return;
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !origins.has(e.origin)) return;
    const m = e.data;
    if (!record(m) || m.artDesk !== 1) return;
    const { type, place, id, verb, heads, state, computer, seconds } = m;
    const fields = (...names) => Object.keys(m).every(k => k === 'artDesk' || k === 'type' || names.includes(k));
    if (type === 'pick' && fields('place', 'id') && ['app', 'avatar'].includes(place) && validId(id)) select(place, id);
    if (!remote) {
      if (type === 'act' && fields('verb', 'id') && ['start', 'done', 'reopen'].includes(verb) && validId(id)) select(null, id, verb);
      return;
    }
    if (type === 'heads' && fields('heads', 'error') && optionalText(m.error) && (heads === null ||
        (record(heads) && head(heads.main) && (heads.wip === null || head(heads.wip)) && typeof heads.stale === 'boolean'))) {
      void refresh(m);
    }
    if (type === 'starting' && fields('state', 'computer', 'note', 'seconds')
        && ['idle', 'starting', 'blocked', 'failed'].includes(state)
        && ['mac', 'windows', 'other'].includes(computer) && optionalText(m.note)
        && (seconds === undefined || (Number.isFinite(seconds) && seconds >= 0))) starting(m);
  });
  send('ready', { mode: remote ? 'github' : 'desk' });
}
