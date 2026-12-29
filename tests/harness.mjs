// Drives a real browser over a private pipe, always with a throwaway profile,
// so it never touches your own Chrome windows or data.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HUE } from '../extension/theme.js';

const EXT = path.resolve(import.meta.dirname, '../extension');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

function findBrowser() {
  if (process.env.BROWSER) return process.env.BROWSER;
  return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
}

export async function site() {
  const server = createServer((req, res) => {
    const [name, colour] = decodeURIComponent(req.url.slice(1)).split('~');
    if (name.startsWith('slow')) return; // never answers
    if (name.startsWith('gate')) { res.writeHead(302, { location: `http://localhost:${server.address().port}/inside-${name}` }); return res.end(); } // forwards to another site
    if (name.startsWith('hop')) { res.writeHead(302, { location: `/landed-${name}` }); return res.end(); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (name === 'coep') res.setHeader('cross-origin-embedder-policy', 'require-corp');
    const letter = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${colour}"/><text x="16" y="23" font-size="20" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="white">${name[0]}</text></svg>`);
    res.end(`<title>${name || 'root'}</title>${colour ? `<link rel="icon" href="data:image/svg+xml,${letter}">` : ''}<body>page${name.startsWith('guard') ? '<script>onbeforeunload = e => { e.preventDefault(); return 1; }</script>' : ''}${name.startsWith('busy') ? '<script>onbeforeunload = () => { const t = Date.now(); while (Date.now() - t < 700); }</script>' : ''}`);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { url: name => `${base}/${name}`, close: () => { server.close(); server.closeAllConnections(); } };
}

export async function launch({ profile, args = [], prefs, headed } = {}) {
  const dir = profile || fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-test-'));
  // On a low battery Chrome halves its frame rate, which would spoil measurements.
  if (!profile) fs.writeFileSync(path.join(dir, 'Local State'), JSON.stringify({ performance_tuning: { battery_saver_mode: { state: 0 } } }));
  if (prefs) { fs.mkdirSync(path.join(dir, 'Default'), { recursive: true }); fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify(prefs)); }
  const child = spawn(findBrowser(), [...(headed ? [] : ['--headless=new']), '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--window-size=1300,900', '--use-mock-keychain', ...args],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , input, output] = child.stdio;
  let n = 0, buf = Buffer.alloc(0);
  const waiting = new Map(), listeners = new Map(), watching = new Set();
  output.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (let i; (i = buf.indexOf(0)) >= 0; buf = buf.subarray(i + 1)) {
      const m = JSON.parse(buf.subarray(0, i));
      if (m.method) for (const f of watching) f(m);
      if (m.method && listeners.has(m.method)) { listeners.get(m.method)(m.params); listeners.delete(m.method); }
      const w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); m.error ? w.no(new Error(`${w.method}: ${m.error.message}`)) : w.yes(m.result); }
    }
  });
  input.on('error', () => {});
  const send = (method, params = {}, sessionId) => new Promise((yes, no) => {
    waiting.set(++n, { yes, no, method });
    input.write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`);
  });
  const { product } = await send('Browser.getVersion');
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  const attach = async targetId => {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    // A page that has gone to sleep or away never answers.
    const cdp = (m, p) => { let timer; return Promise.race([send(m, p, sessionId), new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${m}: no answer`)), 15000); })]).finally(() => clearTimeout(timer)); };
    const run = async (fn, ...a) => {
      const r = await cdp('Runtime.evaluate', {
        expression: `(${fn})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return { cdp, run, sessionId };
  };
  const find = async test => until(async () => (await targets()).find(test), 'target');

  const b = { product, pid: child.pid, dir, send, targets, attach, find };
  b.watch = f => { watching.add(f); return () => watching.delete(f); }; // every event: {method, params, sessionId}
  b.event = method => new Promise(yes => listeners.set(method, yes)); // the next one of its kind
  b.start = async () => {
    // A plain extension page gives the tests chrome.* access and a user gesture.
    b.id = (await send('Extensions.loadUnpacked', { path: EXT })).id;
    const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${b.id}/manifest.json` });
    await sleep(300);
    b.ctl = await attach(targetId);
    b.ctlTarget = targetId;
    await until(() => b.ctl.run(() => !!globalThis.chrome?.sidePanel), 'extension page to load', 15000);
    return b;
  };
  b.openPanel = async () => {
    await b.ctl.run(async () => chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id }));
    const t = await find(x => x.url.endsWith('/panel.html'));
    b.panel = await attach(t.targetId);
    await until(() => b.panel.run(() => document.querySelectorAll('.page').length > 0), 'panel to render');
    await sleep(250);
    return b.panel;
  };
  b.close = async (keep = false) => {
    const gone = new Promise(r => child.once('exit', r));
    send('Browser.close').catch(() => {});
    await Promise.race([gone, sleep(4000)]);
    child.kill('SIGKILL');
    if (!keep) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  return b;
}

export async function until(fn, what, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    let last;
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what} (last: ${last})`);
    await sleep(50);
  }
}

/** Page-side helpers for the panel, run through real input events. */
export function ui(panel) {
  const key = (type, k, code, vk) => panel.cdp('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, ...(k === 'Enter' && type === 'keyDown' && { text: '\r' }) });
  const u = {
    /** Where something is, once it has stopped moving. */
    async box(sel, text) {
      for (let prev = await u.spot(sel, text); ;) {
        await sleep(40);
        const next = await u.spot(sel, text);
        if (next.x === prev.x && next.y === prev.y) return next;
        prev = next;
      }
    },
    spot: (sel, text) => until(() => panel.run((s, t) => {
      const n = [...document.querySelectorAll(s)].filter(x => !x.closest('[inert], [hidden]') && x.getClientRects().length)
        .find(x => !t || (x.querySelector('.label') || x).textContent.trim() === t);
      if (!n) return null;
      const b = n.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height, top: b.y, left: b.x };
    }, sel, text), `${sel} ${text || ''}`),
    mouse: (type, x, y, more = {}) => panel.cdp('Input.dispatchMouseEvent', { type, x, y, ...more }),
    async click(sel, text, button = 'left') {
      let b;
      for (let i = 0; i < 5; i++) { // aim again if it slid away, as a person would
        b = await u.box(sel, text);
        await u.mouse('mouseMoved', b.x, b.y);
        if (await panel.run((s, x, y) => !!document.elementFromPoint(x, y)?.closest(s), sel, b.x, b.y)) break;
        u.missed = (u.missed || 0) + 1;
      }
      await u.mouse('mousePressed', b.x, b.y, { button, clickCount: 1 });
      await u.mouse('mouseReleased', b.x, b.y, { button, clickCount: 1 });
      await sleep(120);
    },
    async shut(text) {
      for (let i = 0; i < 5; i++) { // be sure the pointer is on this row and not one that slid under it
        const row = await u.box('.row', text);
        await u.mouse('mouseMoved', row.x, row.y);
        await sleep(60);
        if (await panel.run(t => document.querySelector('.row:hover .label')?.textContent.trim() === t, text)) break;
      }
      await u.click('.row:hover .x');
    },
    async menu(sel, text, item) { await u.click(sel, text, 'right'); await u.click('#menu button', item); },
    async type(text) { await panel.cdp('Input.insertText', { text }); },
    async press(k, code, vk) { await key('keyDown', k, code, vk); await key('keyUp', k, code, vk); await sleep(80); },
    /** Choose a color in the look editor. */
    async color(name) {
      const f = await u.box('.field');
      const x = f.left + (f.w * HUE[name]) / 360, y = f.top + f.h * 0.4;
      await u.mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
      await u.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
      await sleep(60);
    },
    /** Go to an address in the current tab, as Chrome's own address bar does. */
    async visit(url) {
      await until(() => panel.run(() => !document.querySelector('[data-key="t-1"]')), 'the tab to exist');
      await panel.run(async url => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.update(t.id, { url }); }, url);
    },
    /** Press Enter, and wait for a tab that is on its way to exist. */
    async enter() {
      await u.press('Enter', 'Enter', 13);
      await until(() => panel.run(() => !document.querySelector('[data-key="t-1"]')), 'the tab to exist').catch(() => {});
      await panel.run(async () => { await chrome.runtime.sendMessage({ type: 'state', windowId: (await chrome.windows.getCurrent()).id }); }).catch(() => {}); // it works through a queue, so this answers when the rest is done
    },
    /** Fingers on the panel: put them down, move them sideways, rest, lift. Chrome scrolls as it does for a trackpad. */
    fingers(x = 180, y = 420) {
      const at = type => panel.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      return {
        down: () => at('touchStart'), up: () => at('touchEnd'),
        /** Positive goes towards the next space. */
        async move(px, ms = 160) { const n = Math.max(2, Math.round(ms / 16)), from = x; for (let i = 1; i <= n; i++) { x = from - px * i / n; await at('touchMove'); await sleep(16); } },
      };
    },
    /** One ordinary swipe. */
    async swipe(dir) { const f = u.fingers(); await f.down(); await f.move(dir * 230, 130); await f.up(); await sleep(620); },
    async drag(from, to, yPart = 0.5) {
      await panel.cdp('Input.setInterceptDrags', { enabled: false });
      const [a, b] = [await u.box(...from), null];
      await u.mouse('mouseMoved', a.x, a.y);
      await u.mouse('mousePressed', a.x, a.y, { button: 'left', clickCount: 1 });
      await u.mouse('mouseMoved', a.x + 6, a.y + 6, { button: 'left', buttons: 1 });
      await sleep(150);
      const c = b || await u.box(...to);
      for (let i = 0; i < 3; i++) { await u.mouse('mouseMoved', c.x, c.top + c.h * yPart + i - 1, { button: 'left', buttons: 1 }); await sleep(50); }
      await u.mouse('mouseReleased', c.x, c.top + c.h * yPart, { button: 'left', clickCount: 1 });
      await sleep(400);
    },
    /** What a person would see in the current space. */
    see: () => panel.run(() => {
      const page = [...document.querySelectorAll('.page')].find(p => !p.inert);
      const names = s => [...page.querySelectorAll(s)].map(r => `${r.querySelector('.label').textContent}${r.classList.contains('active') ? '*' : ''}`);
      const box = page.getBoundingClientRect();
      return {
        space: page.querySelector('.name').textContent, pins: names('.pins .row:not(.ghost)'), tabs: names('.tabs .row:not(.ghost)'),
        spaces: [...document.querySelectorAll('.dot')].map(d => d.getAttribute('aria-label')), everywhere: [...document.querySelectorAll('.tile')].map(t => t.textContent),
        tiles: [...document.querySelectorAll('.tile')].map(t => `${t.textContent}${t.classList.contains('active') ? '*' : t.classList.contains('asleep') ? '-' : ''}`),
        rows: [...page.querySelectorAll('.pins .row:not(.ghost)')].map(r => `${r.classList.contains('kid') ? '>' : ''}${r.querySelector('.label').textContent}${r.classList.contains('active') ? '*' : r.classList.contains('asleep') ? '-' : ''}`),
        x: Math.round(box.x), toast: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast span').textContent,
      };
    }),
    async shot(file) {
      const { data } = await panel.cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
  };
  u.wait = (test, what, ms) => until(async () => { const s = await u.see(); return test(s) ? s : (() => { throw new Error(JSON.stringify(s)); })(); }, what, ms);
  return u;
}
