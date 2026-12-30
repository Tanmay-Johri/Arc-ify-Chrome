// The sidebar that slides out at the edge, spare tabs, and tabs Chrome puts to sleep.
import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const u = ui(await b.openPanel()); const { ctl, panel } = b;
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const add = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); return u.wait(s => s.tabs.includes(`${n}*`), n); };
    const strip = () => ctl.run(async () => { const g = Object.fromEntries((await chrome.tabGroups.query({})).map(g => [g.id, g.title])); return (await chrome.tabs.query({ currentWindow: true })).map(t => `${g[t.groupId] || '-'}:${/spare\.html$/.test(t.url || t.pendingUrl) ? 'SPARE' : t.title || t.pendingUrl}${t.active ? '*' : ''}`); });
    const closeActive = () => ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.remove(t.id); }); // what Command-W does
    const spares = async g => (await strip()).filter(t => t === `${g}:SPARE`).length;

    await check('a space has a spare tab, first in its group and not in the sidebar', async () => {
      await make('Solo'); await add('one'); await until(async () => await spares('Solo') === 1, 'spare'); const s = await strip(); assert.equal(s.filter(t => t.startsWith('Solo:'))[0], 'Solo:SPARE');
      assert.ok(!(await u.see()).tabs.some(t => /spare/i.test(t)));
    });
    await check('closing the last tab again and again keeps the space, the group and the window', async () => {
      await u.wait(s => s.tabs.length === 1, 'only one'); for (let i = 0; i < 5; i++) { await closeActive(); await u.wait(s => s.space === 'Solo' && s.tabs.length === 0, `after closing ${i + 1}`); await sleep(60); }
      await sleep(900); const s = await strip(); assert.ok(await spares('Solo') <= 2); await until(async () => await spares('Solo') === 1, 'back to one', 6000); assert.ok(s.includes('Solo:SPARE*'), s.join());
    });
    await check('closing a tab goes to a neighbour, not to the spare', async () => {
      for (const n of ['a', 'b', 'c']) await add(n); await closeActive(); const s = await u.wait(x => !x.tabs.some(t => t.startsWith('c')), 'c closed'); assert.ok(s.tabs.some(t => /^[ab]\*$/.test(t)), s.tabs.join()); assert.equal(s.tabs.length, 2);
    });
    await check('deleting a space leaves no spare behind', async () => {
      await make('Gone'); await add('stays'); await until(async () => await spares('Gone') === 1, 'spare'); await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(s => !s.spaces.includes('Gone'), 'gone'); await sleep(900);
      assert.ok(await spares('-') <= 2, (await strip()).join()); assert.equal(await spares('Gone'), 0);
    });
    await check('a sleeping tab stays pinned and nested where it was', async () => {
      await u.click('.dot[aria-label=Solo]'); await u.wait(s => s.space === 'Solo' && s.x === 0, 'Solo'); await add('site'); await u.menu('.tabs .row', 'site', 'Pin to this space'); await u.wait(s => s.rows.join() === 'site*', 'pinned');
      await ctl.run(async url => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.update(t.id, { url }); }, web.url('deeper')); await sleep(500); await u.menu('.pins .row', 'site', 'Open another tab⌘ click'); await u.wait(s => s.rows.length === 2, 'nested'); await sleep(500);
      await u.click('.tabs .row .main'); await sleep(300); const n = await ctl.run(async () => { let n = 0; for (const t of await chrome.tabs.query({ active: false, currentWindow: true })) if (/\/(site|deeper)$/.test(t.url)) { await chrome.tabs.discard(t.id); n++; } return n; }); assert.equal(n, 2); await sleep(600);
      const s = await u.see(); assert.deepEqual(s.rows.map(r => r.replace(/[-*]$/, '')), ['site', '>site']); assert.ok(!s.tabs.some(t => /site|deeper/.test(t)), s.tabs.join());
    });

    const page = async n => b.attach((await b.find(t => t.type === 'page' && t.url === web.url(n))).targetId);
    const frame = () => b.targets().then(l => l.filter(t => t.url.includes('panel.html#')));
    const move = (p, x, y = 300) => p.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    let side; const edge = async (p, away = 0) => { const w = await p.run(() => innerWidth); return side === 'left' ? 1 + away : w - 2 - away; };
    await check('while the panel is open, touching the edge does nothing', async () => {
      side = await ctl.run(async () => (await chrome.sidePanel.getLayout()).side); await add('read'); const p = await page('read'); await move(p, 400); await move(p, await edge(p)); await sleep(500); assert.equal((await frame()).length, 0);
    });
    await panel.run(async () => { chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id }); }).catch(() => {}); await sleep(600);
    let peek;
    await check('with it hidden, touching the edge slides out a narrow, working sidebar', async () => {
      const p = await page('read'); await move(p, 400); await sleep(50); await move(p, await edge(p)); const t = await until(async () => (await frame())[0], 'the frame'); peek = await b.attach(t.targetId); await until(() => peek.run(() => document.querySelectorAll('.page').length > 0), 'it to draw');
      const w = await peek.run(() => innerWidth); assert.ok(w >= 200 && w <= 300, `${w}px wide`); assert.equal((await ui(peek).see()).space, 'Solo');
    });
    await check('in it too, nothing is decided while the fingers are down', async () => {
      const at = () => peek.run(() => { const v = document.querySelector('#viewport'), at = -document.querySelector('#track').getBoundingClientRect().left / v.clientWidth; return Math.round(at * 1000) / 1000; }); const tab = () => ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id); await sleep(500); const home = await at(), was = await tab(); const f = ui(peek).fingers(40);
      await f.down(); await f.move(-100, 400); await sleep(500); const first = await at(); assert.ok(home - first > .05 && home - first < .45, `${home} to ${first}`); /* the first few pixels only start it */ for (const [px, share] of [[-70, .27], [-40, .42], [150, -.15]]) { await f.move(px, 500); await sleep(800); assert.ok(Math.abs(first - await at() - share) < .08, `${share}: ${first - await at()}`); assert.equal(await tab(), was); } await f.up(); await sleep(700); assert.equal(await at(), home); assert.equal(await tab(), was);
    });
    await check('switching to an empty space in it shows the blank page, and it stays out', async () => {
      const v = async () => { for (const t of await frame()) { const f = await b.attach(t.targetId); if (await Promise.race([f.run(() => !document.hidden && document.querySelectorAll('.row').length > 0), sleep(1000)])) return ui(f); } };
      const to = id => ctl.run(async id => { const w = await chrome.windows.getCurrent(); const r = await chrome.runtime.sendMessage({ type: 'switch', windowId: w.id, spaceId: id }); if (r.error) throw new Error(r.error); }, id);
      const blank = async () => { for (const t of (await b.targets()).filter(t => t.url.endsWith('spare.html'))) { const p = await b.attach(t.targetId); if (await Promise.race([p.run(() => !document.hidden), sleep(1000)])) return p; } };
      const outOnBlank = async () => { const p = await blank(); return p && p.run(() => [document.elementFromPoint(100, 300), document.elementFromPoint(innerWidth - 100, 300)].some(x => x.tagName === 'DIV' && x.id !== 'look')); }; // the frame shares its page here, so it is not listed as one
      const where = () => ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return [t.url.split('/').pop(), t.groupId > 0 && (await chrome.tabGroups.get(t.groupId)).title]; });
      const solo = await ctl.run(async () => (await chrome.storage.local.get('spaces')).spaces.find(s => s.name === 'Solo').id);
      await ctl.run(async () => { const w = await chrome.windows.getCurrent(); await chrome.runtime.sendMessage({ type: 'createSpace', windowId: w.id, id: 'bare', name: 'Bare' }); }); assert.deepEqual(await where(), ['spare.html', 'Bare']); await until(outOnBlank, 'out on the blank page');
      await to(solo); await until(v, 'still out on a page'); await sleep(700);
      await ctl.run(async () => { const [g] = await chrome.tabGroups.query({ title: 'Bare' }); const t = await chrome.tabs.create({ url: 'chrome://newtab/', active: false }); await chrome.tabs.group({ groupId: g.id, tabIds: [t.id] }); }); await sleep(400); // only an unused new tab in it
      const w = await until(v, 'the sidebar'); await w.click('.dot[aria-label=Bare]').catch(() => {}); await until(async () => (await where()).join() === 'spare.html,Bare', 'the blank page and not the new tab'); await until(outOnBlank, 'still out on the blank page');
      const p = await blank(); assert.equal(await p.run(() => document.body.innerText.trim()), ''); assert.match(await p.run(() => document.querySelector('#look .seen').style.background), /gradient/);
      await to(solo); await ctl.run(async url => { const t = (await chrome.tabs.query({ currentWindow: true })).find(t => t.url === url); await chrome.tabs.update(t.id, { active: true }); }, web.url('read')); await sleep(500);
    });
    await check('it goes when the pointer moves away, and comes back', async () => {
      const p = await page('read'); await sleep(300); await move(p, await edge(p, 500)); await sleep(700); const shown = () => p.run(() => { const h = [...document.documentElement.children].at(-1); return document.elementFromPoint(...[20, innerWidth - 20].map(x => x)[0] === 20 ? [100, 300] : [innerWidth - 100, 300]) === h || document.elementFromPoint(innerWidth - 100, 300) === h; });
      assert.equal(await shown(), false); await move(p, await edge(p)); await until(shown, 'back');
    });
    await check('picking a tab in it keeps it out on the new page', async () => {
      const onShow = async () => { for (const t of await frame()) { const f = await b.attach(t.targetId); if (await Promise.race([f.run(() => !document.hidden && document.querySelectorAll('.row').length > 0), sleep(1000)])) return f; } };
      const v = ui(await until(onShow, 'the one on screen')); await v.click('.tabs .row .main', 'a'); await until(async () => (await ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].title)) === 'a', 'a'); const p = await page('a');
      await until(() => p.run(() => [document.elementFromPoint(100, 300), document.elementFromPoint(innerWidth - 100, 300)].includes([...document.documentElement.children].at(-1))), 'out on the new page', 3000);
    });
    await check('it works on an empty space too, and stays away from sites that forbid frames', async () => {
      const at = await ctl.run(async () => { const [now] = await chrome.tabs.query({ active: true, currentWindow: true }); const t = (await chrome.tabs.query({ currentWindow: true })).find(t => t.groupId === now.groupId && t.url.endsWith('spare.html')); await chrome.tabs.update(t.id, { active: true }); return now.id; }); await sleep(600);
      let sp; for (const t of (await b.targets()).filter(t => t.url.endsWith('spare.html'))) { const p = await b.attach(t.targetId); if (await Promise.race([p.run(() => !document.hidden), sleep(1000)])) sp = p; }
      await move(sp, 500); await sleep(400); await move(sp, await edge(sp)); await until(() => sp.run(() => [document.elementFromPoint(100, 300), document.elementFromPoint(innerWidth - 100, 300)].includes([...document.documentElement.children].at(-1))), 'out'); await move(sp, await edge(sp, 500)); await sleep(500); await ctl.run(id => chrome.tabs.update(id, { active: true }), at);
      await ctl.run(url => chrome.tabs.create({ url }), web.url('coep')); await sleep(700); const p = await page('coep'); await move(p, 500); await sleep(50); await move(p, await edge(p)); await sleep(2300); assert.equal(await p.run(() => [...document.documentElement.children].at(-1).tagName), 'BODY'); await ctl.run(id => chrome.tabs.update(id, { active: true }), at); await sleep(300);
    });
    await check('opening on hover can be turned off', async () => {
      const p = await page('a'); await move(p, 500); await sleep(600); await ctl.run(() => chrome.storage.local.set({ hover: false })); await sleep(200); const n = async () => { let k = 0; for (const t of await frame()) { const f = await b.attach(t.targetId); if (await Promise.race([f.run(() => !document.hidden), sleep(800)])) k++; } return k; };
      const out = () => p.run(() => [document.elementFromPoint(100, 300), document.elementFromPoint(innerWidth - 100, 300)].some(x => x === [...document.documentElement.children].at(-1) && x.tagName === 'DIV')); await sleep(800); assert.equal(await out(), false); await move(p, await edge(p)); await sleep(600); assert.equal(await out(), false);
      await ctl.run(() => chrome.storage.local.set({ hover: true })); await move(p, 500); await sleep(900); await move(p, await edge(p)); await until(out, 'back on'); await move(p, 500); await sleep(500);
    });
    await check('a sidebar that was slow to load once still comes the next time, after full screen too', async () => {
      await ctl.run(url => chrome.tabs.create({ url }), web.url('film')); await sleep(600); const p = await page('film');
      const out = () => p.run(() => [document.elementFromPoint(100, 300), document.elementFromPoint(innerWidth - 100, 300)].some(x => x === [...document.documentElement.children].at(-1) && x.tagName === 'DIV'));
      await p.run(() => document.body.requestFullscreen()); await sleep(600); await move(p, 500); await move(p, await edge(p)); await sleep(500); assert.equal(await out(), false, 'stays away in full screen'); await p.run(() => document.exitFullscreen()); await sleep(600);
      await p.cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }); // hold the frame back, as a busy computer would
      const stop = b.watch(m => { if (m.method === 'Target.attachedToTarget' && m.params.waitingForDebugger) setTimeout(() => b.send('Runtime.runIfWaitingForDebugger', {}, m.params.sessionId).catch(() => {}), 2200); });
      await move(p, 500); await sleep(50); await move(p, await edge(p)); await sleep(3200); stop(); await p.cdp('Target.setAutoAttach', { autoAttach: false, waitForDebuggerOnStart: false, flatten: true });
      await move(p, 600); await sleep(900); assert.equal(await out(), false); await move(p, await edge(p)); await until(out, 'back'); await move(p, 600); await sleep(500); await ctl.run(async url => { const [t] = await chrome.tabs.query({ url }); await chrome.tabs.remove(t.id); }, web.url('film')); await sleep(300);
    });
    await check('a web page cannot open the sidebar by itself, nor ask it for anything', async () => {
      const p = await page('a'); const r = await p.run(async id => { const f = document.createElement('iframe'); f.src = `chrome-extension://${id}/panel.html`; document.body.append(f); await new Promise(r => setTimeout(r, 900)); return typeof chrome === 'undefined' || !chrome.runtime?.sendMessage; }, b.id); assert.ok(r);
      for (const t of (await b.targets()).filter(t => t.type === 'iframe' && t.url.endsWith('/panel.html'))) { const f = await b.attach(t.targetId); assert.equal(await f.run(() => !!document.querySelector('.page')), false); }
    });
  } finally { await b.close(); web.close(); }
}
