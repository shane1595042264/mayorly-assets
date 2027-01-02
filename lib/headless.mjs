// A Chrome nobody sees, told what to do over its own debugging line, with nothing installed. Every frame
// of a page can be asked, one from another origin too. Needs the WebSocket Node has since 22.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { accessSync, constants, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export function chromePath() {
  const paths = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  for (const dir of process.env.PATH.split(delimiter)) {
    for (const name of ['google-chrome', 'chromium']) paths.push(join(dir, name));
  }
  return paths.find(p => { try { accessSync(p, constants.X_OK); return true; } catch { return false; } });
}

/** Opens `url` in a fresh profile. `frame(test)` waits for the frame whose address passes, `ask(frame, fn, ...args)` runs fn in it. */
export async function openPage(url, { width = 1360, height = 1500, flags = [] } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'art-desk-chrome-'));
  const child = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions',
    '--disable-background-networking', '--use-mock-keychain', '--password-store=basic', '--disable-dev-shm-usage', ...flags, 'about:blank'], { stdio: 'ignore' });
  const closed = once(child, 'close');
  // A test that is stopped halfway takes its Chrome along, and what that leaves behind goes with the next one.
  const gone = () => child.kill();
  process.once('exit', gone);
  for (const old of readdirSync(tmpdir()).filter(f => f.startsWith('art-desk-chrome-')).map(f => join(tmpdir(), f))) {
    try { if (Date.now() - statSync(old).mtimeMs > 3600_000) rmSync(old, { recursive: true, force: true }); } catch { /* somebody else's turn */ }
  }
  let call;
  async function close() {
    process.off('exit', gone);
    // Asked to go, it takes its helpers along. They may be writing for a moment yet.
    const asked = call?.('Browser.close').catch(() => {});
    await Promise.race([closed, sleep(asked ? 3000 : 0)]);
    child.kill();
    await closed;
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* the next one takes it */ }
  }
  try {
    let line;
    for (let i = 0; i < 400 && !line?.[1]; i++) {
      await sleep(50);
      try { line = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); } catch { /* starting */ }
    }
    if (!line?.[1]) throw new Error('Chrome did not start.');
    const ws = new WebSocket(`ws://127.0.0.1:${line[0]}${line[1]}`);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Chrome does not answer.')); });
    let serial = 0;
    const calls = new Map(), contexts = new Map(), routes = new Map();
    ws.onclose = () => { for (const c of calls.values()) c.no(new Error('Chrome has gone.')); };
    call = (method, params = {}, sessionId) => new Promise((ok, no) => {
      calls.set(++serial, { ok, no });
      ws.send(JSON.stringify({ id: serial, method, params, sessionId }));
    });
    const follow = session => Promise.all([
      call('Runtime.enable', {}, session),
      call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, session),
    ]).catch(() => { /* gone already */ });
    ws.onmessage = e => {
      const { id, method, params, result, error, sessionId } = JSON.parse(e.data);
      if (id) { const c = calls.get(id); calls.delete(id); return error ? c.no(new Error(error.message)) : c.ok(result); }
      if (method === 'Fetch.requestPaused') {
        const route = routes.get(sessionId);
        const reply = route ? { ...route.reply, requestId: params.requestId } : { requestId: params.requestId };
        if (route) route.hits++;
        void call(route ? 'Fetch.fulfillRequest' : 'Fetch.continueRequest', reply, sessionId)
          .catch(e => { if (route) route.error = e; });
      }
      const key = n => `${sessionId}:${n}`;
      if (method === 'Target.attachedToTarget') void follow(params.sessionId);
      if (method === 'Runtime.executionContextCreated' && params.context.auxData?.isDefault) contexts.set(key(params.context.id), { session: sessionId, id: params.context.id });
      if (method === 'Runtime.executionContextDestroyed') contexts.delete(key(params.executionContextId));
      if (method === 'Runtime.executionContextsCleared') for (const [k, c] of contexts) if (c.session === sessionId) contexts.delete(k);
      if (method === 'Target.detachedFromTarget') for (const [k, c] of contexts) if (c.session === params.sessionId) contexts.delete(k);
    };
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    await follow(sessionId);
    await call('Page.navigate', { url }, sessionId);

    async function ask({ session, id }, fn, ...args) {
      const r = await call('Runtime.evaluate', { contextId: id, awaitPromise: true, returnByValue: true, expression: `(${fn})(...${JSON.stringify(args)})` }, session);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    }
    async function frame(test, what, seconds = 30) {
      const until = Date.now() + seconds * 1000;
      for (let seen = []; ; await sleep(150)) {
        seen = [];
        for (const c of [...contexts.values()]) {
          const href = await ask(c, () => location.href).catch(() => null);
          if (href && test(href)) return c;
          if (href) seen.push(href);
        }
        if (Date.now() > until) throw new Error(`${what} did not come up. There: ${seen.join(', ') || 'nothing'}`);
      }
    }
    const shot = async () => Buffer.from((await call('Page.captureScreenshot', { format: 'png' }, sessionId)).data, 'base64');
    // Reply to a test request in this frame, without changing the server.
    async function intercept({ session }, urlPattern, reply) {
      if (routes.has(session)) throw new Error('This frame already has a test reply.');
      const route = { reply, hits: 0 };
      routes.set(session, route);
      await call('Network.setCacheDisabled', { cacheDisabled: true }, session);
      await call('Fetch.enable', { patterns: [{ urlPattern }] }, session);
      return async () => {
        await call('Fetch.disable', {}, session);
        routes.delete(session);
        if (route.error) throw route.error;
        return route.hits;
      };
    }
    return { ask, frame, shot, close, intercept };
  } catch (e) {
    await close();
    throw e;
  }
}
