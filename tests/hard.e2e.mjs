// Regressions for bugs the testers found, plus the awkward corners.
import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const u = ui(await b.openPanel()); const { ctl, panel } = b;
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const go = async name => { await u.click(`.dot[aria-label="${name}"]`); return u.wait(s => s.space === name && s.x === 0, name); };
    const add = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); return u.wait(s => s.tabs.includes(`${n}*`), n); };
    const count = () => ctl.run(async () => (await chrome.tabs.query({})).filter(t => !/spare\.html$/.test(t.url || t.pendingUrl)).length);
    const newTabs = () => ctl.run(async () => (await chrome.tabs.query({})).filter(t => /newtab|new-tab-page/.test(t.url)).length);
    const base = await newTabs();

    await check('the first tab of a new space can be used and closed without leaving', async () => {
      await make('Trips'); await u.visit(web.url('lisbon')); await u.wait(s => s.tabs.join() === 'lisbon*', 'lisbon');
      await u.shut('lisbon'); await u.wait(s => s.tabs.length === 0, 'nothing listed'); await sleep(400); assert.equal((await u.see()).space, 'Trips');
    });
    await check('unused new tabs never pile up', async () => {
      await add('porto'); await u.wait(s => s.tabs.join() === 'porto*', 'only porto');
      for (const n of ['A', 'B', 'C']) { await make(n); await u.click('.row.new .main'); await sleep(120); }
      await go('Trips'); await until(async () => await newTabs() <= base, 'no more new tabs than at the start');
    });
    await check('pinning a page that is still loading saves its address', async () => {
      const slow = await site(); // a server that never answers
      const url = slow.url('slow').replace(/:\d+/, ':9'); slow.close();
      const id = await ctl.run(async u => (await chrome.tabs.create({ url: u, active: false })).id, url); await sleep(20);
      await panel.run(async (tabId, url) => { const windowId = (await chrome.windows.getCurrent()).id; const s = (await chrome.runtime.sendMessage({ type: 'state', windowId })).value; await chrome.runtime.sendMessage({ type: 'pin', windowId, tabId, spaceId: s.current }); }, id, url);
      const marks = await ctl.run(async () => { const out = []; const walk = n => { if (!n.children) out.push(n.url); else if (n.title === '' && n.id !== '0') out.push('EMPTY FOLDER'); (n.children || []).forEach(walk); }; walk((await chrome.bookmarks.getTree())[0]); return out; });
      assert.deepEqual(marks.map(m => m), [url]); await ctl.run(id => chrome.tabs.remove(id), id);
    });
    await check('undoing an unpin works even if its folder has gone', async () => {
      await u.menu('.pins .row', undefined, 'Unpin'); await u.wait(s => s.pins.length === 0, 'unpinned');
      await ctl.run(async () => { const [f] = await chrome.bookmarks.search({ title: 'Sidebar Spaces' }); await chrome.bookmarks.removeTree(f.id); });
      await u.click('#toast button'); await u.wait(s => s.pins.length === 1, 'back');
    });
    await check('a long pin name can be edited', async () => {
      await ctl.run(async () => { const f = (await chrome.bookmarks.search({ title: 'Trips' })).find(n => !n.url); const [c] = await chrome.bookmarks.getChildren(f.id); await chrome.bookmarks.update(c.id, { title: 'x'.repeat(95) }); });
      await u.wait(s => s.pins[0]?.length === 95, 'long'); await u.menu('.pins .row', undefined, 'Rename…'); await u.press('End', 'End', 35); await u.press('Backspace', 'Backspace', 8); await u.enter(); await u.wait(s => s.pins[0].length === 94, 'saved');
    });
    await check('renaming in Chrome, then reusing the old name, does not share pins', async () => {
      await ctl.run(async () => { const [g] = await chrome.tabGroups.query({ title: 'Trips' }); await chrome.tabGroups.update(g.id, { title: 'Travel' }); });
      await u.wait(s => s.space === 'Travel', 'Travel'); const s = await make('Trips'); assert.deepEqual(s.pins, []); await go('Travel'); assert.equal((await u.see()).pins.length, 1);
    });
    await check('grouping the active tab in Chrome takes the sidebar along', async () => {
      await ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true }); const g = await chrome.tabs.group({ tabIds: [t.id] }); await chrome.tabGroups.update(g, { title: 'Native' }); });
      await u.wait(s => s.space === 'Native' && s.tabs.includes('porto*') && s.x === 0, 'Native');
      await ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true }); await chrome.tabs.ungroup(t.id); }); await u.wait(s => s.space === 'Unspaced' && s.tabs.includes('porto*'), 'Unspaced');
    });
    await check('switching to another tab as the current one closes is respected', async () => {
      await go('A'); const home = await ctl.run(async () => (await chrome.tabs.query({})).find(t => t.title === 'porto').id);
      await ctl.run(async id => { const [t] = await chrome.tabs.query({ active: true }); chrome.tabs.update(id, { active: true }); chrome.tabs.remove(t.id); }, home);
      await sleep(600); const s = await u.see(); assert.equal(s.space, 'Unspaced'); assert.ok(s.tabs.includes('porto*'));
    });
    await check('popups are left alone by the shortcuts and by filing', async () => {
      await go('A'); const n = await count();
      const w = await ctl.run(async url => (await chrome.windows.create({ url, type: 'popup' })).id, web.url('pop')); await sleep(500);
      const t = await ctl.run(async w => (await chrome.tabs.query({ windowId: w })).map(t => [t.title, t.groupId]), w); assert.deepEqual(t, [['pop', -1]]);
      await ctl.run(w => chrome.windows.remove(w), w); await sleep(200); assert.equal(await count(), n); assert.equal((await u.see()).space, 'A');
    });
    await check('moving a group to another window does not leave a copy behind', async () => {
      await go('Travel'); const from = await add('movable'); await sleep(500);
      const w = await ctl.run(async () => { const w = await chrome.windows.create({}); const [g] = await chrome.tabGroups.query({ title: 'Travel' }); await chrome.tabGroups.move(g.id, { windowId: w.id, index: -1 }); return w.id; });
      const look = () => ctl.run(async () => { const g = Object.fromEntries((await chrome.tabGroups.query({})).map(g => [g.id, g.title])); return (await chrome.windows.getAll({ populate: true })).map(w => w.tabs.map(t => `${g[t.groupId] || '-'}:${/spare/.test(t.url || t.pendingUrl) ? 'SPARE' : t.title.slice(0, 8)}${t.active ? '*' : ''}`).join(' ')).join('\n'); }); const now = await look();
      await sleep(700); assert.equal(await ctl.run(async () => (await chrome.tabGroups.query({ title: 'Travel' })).length), 1, `${now}\n--\n${await look()}`);
      await ctl.run(w => chrome.windows.remove(w), w); await sleep(300); assert.ok((await u.see()).spaces.includes('Travel'));
    });
    await check('stopping the background worker loses nothing', async () => {
      await go('B'); await add('before');
      const t = (await b.targets()).find(t => t.type === 'service_worker' && t.url.includes(b.id)); await b.send('Target.closeTarget', { targetId: t.targetId }); await sleep(200);
      await go('A'); await go('B'); assert.ok((await u.see()).tabs.includes('before*')); await add('after');
    });
    await go('B');
    await check('clear closes loose tabs, and undo reopens them', async () => {
      await u.click('.clear'); await u.wait(s => s.space === 'B' && s.tabs.length === 0 && s.toast === 'Closed 2 tabs', 'cleared');
      await u.click('#toast button'); await u.wait(s => s.tabs.filter(t => /before|after/.test(t)).length === 2, 'reopened');
    });
    await check('closing several tabs in the same spot closes them in order', async () => {
      await make('Long'); await ctl.run(async base => { for (let i = 0; i < 24; i++) await chrome.tabs.create({ url: `${base}n${i}`, active: false }); }, web.url('')); await u.wait(s => s.tabs.filter(t => /^n\d/.test(t)).length === 24, '24 tabs', 8000);
      await panel.run(() => { const t = document.querySelector('.page:not([inert]) .tabs'); t.scrollTop = t.scrollHeight; }); await sleep(200);
      const at = await u.box('.tabs .row:nth-last-child(4)'); await u.mouse('mouseMoved', at.x, at.y); const x = await u.box('.tabs .row:hover .x'); const names = (await u.see()).tabs;
      for (let i = 0; i < 3; i++) { await u.mouse('mousePressed', x.x, x.y, { button: 'left', clickCount: 1 }); await u.mouse('mouseReleased', x.x, x.y, { button: 'left', clickCount: 1 }); await sleep(110); }
      await sleep(400);
      assert.deepEqual((await u.see()).tabs, [...names.slice(0, -4), names.at(-1)]);
    });
    await check('keyboard: arrows move, Enter opens, Delete closes and keeps focus', async () => {
      await panel.run(() => { document.querySelector('.page:not([inert]) .tabs .row .main').focus(); }); const first = (await u.see()).tabs;
      await u.press('ArrowDown', 'ArrowDown', 40); await u.press('Delete', 'Delete', 46); await sleep(300);
      const after = await u.see(); assert.equal(after.tabs.length, first.length - 1); assert.ok(await panel.run(() => !!document.activeElement.closest('.row')));
    });
    await check('no focus ring is left on + after making a space, and every row of a closing folder fades', async () => {
      await make('Ring'); assert.equal(await panel.run(() => document.querySelectorAll(':focus-visible').length), 0);
      await ctl.run(async () => { const bar = (await chrome.bookmarks.getChildren('0')).find(n => n.folderType === 'bookmarks-bar').id; const f = await chrome.bookmarks.create({ parentId: bar, title: 'Trio' }); for (const t of ['x1', 'x2', 'x3']) await chrome.bookmarks.create({ parentId: f.id, title: t, url: `https://${t}.test/` }); });
      await go('Unspaced'); await u.click('.pins .main', 'Trio'); await u.wait(s => s.pins.includes('x3'), 'open'); await sleep(300);
      assert.equal(await panel.run(() => { [...document.querySelectorAll('.page:not([inert]) .folder .main')].find(b => b.textContent.includes('Trio')).click(); return document.querySelectorAll('.row.ghost').length; }), 3);
    });
    await check('a click still counts when the list moves while the button is down', async () => {
      await make('Moving'); for (const n of ['m1', 'm2', 'm3']) { await add(n); await sleep(200); }
      for (const [sel, text, done] of [['.tabs .row .main', 'm1', s => s.tabs.includes('m1*')], ['.clear', undefined, s => /^Closed 4 tabs/.test(s.toast)]]) {
        await sleep(300); const p = await u.box(sel, text); await u.mouse('mouseMoved', p.x, p.y); await sleep(150); await u.mouse('mousePressed', p.x, p.y, { button: 'left', clickCount: 1 });
        if (text) await ctl.run(url => chrome.tabs.create({ url }), web.url('pushes-down')); else await panel.run(() => { document.querySelector('.page:not([inert]) .pins').style.minHeight = '90px'; });
        await sleep(300); await u.mouse('mouseReleased', p.x, p.y, { button: 'left', clickCount: 1 }); await u.wait(done, `click on ${text || sel}`, 2500);
      }
    });
    await check('nothing keeps running once things are quiet', async () => {
      await sleep(2500); await panel.run(() => { window.n = 0; const f = chrome.runtime.sendMessage; chrome.runtime.sendMessage = (...a) => { window.n++; return f.apply(chrome.runtime, a); }; }); await sleep(2500); assert.equal(await panel.run(() => window.n), 0);
    });
  } finally { await b.close(); web.close(); }
}
