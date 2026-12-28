// Undo in awkward orders, across closing, moving and hiding the sidebar.
import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); let u = ui(await b.openPanel()); const { ctl } = b;
    const plain = l => l.map(t => t.replace('*', ''));
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const go = async name => { await u.click(`.dot[aria-label="${name}"]`); return u.wait(s => s.space === name && s.x === 0, name); };
    const add = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); return u.wait(s => plain(s.tabs)[0] === n, n); };
    const touch = async n => { const page = await b.attach((await b.find(x => x.url === web.url(n))).targetId); for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: 50, y: 50, button: 'left', clickCount: 1 }); };
    const cmdZ = async () => { await b.panel.run(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }))); await sleep(450); };

    await make('Work'); for (const n of ['w5', 'w4', 'w3', 'w2', 'w1']) await add(n);
    await check('closed tabs return to their old places, in any order', async () => {
      for (const n of ['w2', 'w4', 'w3']) { await u.shut(n); await u.wait(s => !plain(s.tabs).includes(n), n); await sleep(750); }
      for (let i = 0; i < 3; i++) await cmdZ(); await u.wait(s => plain(s.tabs).join() === 'w1,w2,w3,w4,w5', 'original order');
    });
    await check('a page that is slow to close is still counted and can be undone', async () => {
      await add('busy-1'); await touch('busy-1'); await add('busy-2'); await touch('busy-2'); await u.click('.clear'); await u.wait(s => s.toast === 'Closed 7 tabs', 'all seven', 9000);
      await u.click('#toast button'); await u.wait(s => plain(s.tabs).filter(t => /^(w|busy)/.test(t)).join() === 'busy-2,busy-1,w1,w2,w3,w4,w5', 'all back, in order', 9000);
    });
    await check('closing a tile can be undone', async () => {
      await u.menu('.tabs .row', 'w5', 'Add to favorites'); await u.wait(s => s.everywhere.join() === 'w5', 'tile'); await u.menu('.tile', 'w5', 'Close tab'); await u.wait(s => s.tiles.join() === 'w5-', 'closed, icon stays'); await sleep(200); await cmdZ(); await u.wait(s => /^w5\*?$/.test(s.tiles.join()), 'open again');
    });
    await check('move, close, then undo twice really undoes both', async () => {
      await u.menu('.tabs .row', 'w4', 'Move to Unspaced'); await u.wait(s => !plain(s.tabs).includes('w4'), 'moved'); await go('Unspaced'); await u.shut('w4'); await u.wait(s => !plain(s.tabs).includes('w4'), 'closed'); await sleep(200);
      await cmdZ(); await u.wait(s => s.space === 'Unspaced' && plain(s.tabs).includes('w4'), 'reopened'); await cmdZ(); await go('Work'); await u.wait(s => plain(s.tabs).join() === 'busy-2,busy-1,w1,w2,w3,w4', 'back in its old place');
    });
    await check('an undo that is no longer possible says so', async () => {
      await u.menu('.tabs .row', 'w4', 'Move to Unspaced'); await u.wait(s => s.space === 'Unspaced' && plain(s.tabs).includes('w4'), 'moved, and we went along'); await ctl.run(async () => chrome.tabs.remove((await chrome.tabs.query({ title: 'w4' }))[0].id)); await sleep(300); await cmdZ();
      await u.wait(s => s.toast === 'That tab is no longer open.', 'honest message'); await go('Work');
    });
    await check('double-clicking Undo undoes one thing', async () => {
      for (const n of ['w1', 'w2']) { await u.menu('.tabs .row', n, 'Pin to this space'); await u.wait(s => plain(s.pins).includes(n), n); }
      await u.menu('.pins .row', 'w1', 'Unpin'); await u.wait(s => s.pins.length === 1, 'one'); await u.menu('.pins .row', 'w2', 'Unpin'); await u.wait(s => s.pins.length === 0, 'none');
      const at = await u.box('#toast button'); for (let i = 1; i <= 2; i++) { await u.mouse('mousePressed', at.x, at.y, { button: 'left', clickCount: i }); await u.mouse('mouseReleased', at.x, at.y, { button: 'left', clickCount: i }); await sleep(120); }
      await sleep(400); assert.deepEqual(plain((await u.see()).pins), ['w2']); await u.click('#toast button'); await u.wait(s => s.pins.length === 2, 'the other one too');
    });
    await check('double-clicking × on a pin closes it and leaves it closed', async () => {
      await u.click('.pins .main', 'w1'); await u.wait(s => s.pins.includes('w1*'), 'open'); const r = await u.box('.pins .row', 'w1'); await u.mouse('mouseMoved', r.x, r.y); const x = await u.box('.row:hover .x');
      for (let i = 1; i <= 2; i++) { await u.mouse('mousePressed', x.x, x.y, { button: 'left', clickCount: i }); await u.mouse('mouseReleased', x.x, x.y, { button: 'left', clickCount: i }); await sleep(130); }
      await sleep(500); assert.equal(await ctl.run(async () => (await chrome.tabs.query({ title: 'w1' })).length), 0); assert.ok(plain((await u.see()).pins).includes('w1'));
    });
    await check('hiding the sidebar keeps the undo', async () => {
      await u.menu('.pins .row', 'w1', 'Unpin'); await u.wait(s => s.pins.length === 1, 'unpinned'); await u.click('#hide').catch(() => {}); await sleep(400); u = ui(await b.openPanel());
      await u.wait(s => s.toast === 'Unpinned “w1”', 'offer still there'); await cmdZ(); await u.wait(s => s.pins.length === 2, 'back');
    });
    await check('unpin inside a folder, remove the folder, undo both', async () => {
      const inDocs = () => ctl.run(async () => { const [f] = (await chrome.bookmarks.search({ title: 'Docs' })); return f ? (await chrome.bookmarks.getChildren(f.id)).map(c => c.title) : null; });
      await u.click('.title .more'); await u.click('#menu button', 'New folder…'); await u.type('Docs'); await u.enter(); await u.wait(s => s.pins.includes('Docs'), 'Docs');
      await ctl.run(async () => { const [f] = await chrome.bookmarks.search({ title: 'Docs' }); for (const t of ['w1', 'w2']) { const m = (await chrome.bookmarks.search({ title: t }))[0]; await chrome.bookmarks.move(m.id, { parentId: f.id }); } });
      await u.click('.pins .main', 'Docs'); await u.wait(s => s.pins.length === 3, 'open'); await u.menu('.pins .row', 'w1', 'Unpin'); await u.wait(s => s.pins.length === 2, 'out'); await u.menu('.pins .row', 'Docs', 'Remove folder, keep items'); await u.wait(s => s.pins.length === 1, 'gone');
      await cmdZ(); await cmdZ(); assert.deepEqual(await inDocs(), ['w1', 'w2']);
    });
    await check('Cmd+Z always undoes the last thing: pinning, new folders, moving and making spaces', async () => {
      const tab = plain((await u.see()).tabs)[0]; await u.menu('.tabs .row', tab, 'Pin to this space'); await u.wait(s => plain(s.pins).includes(tab), 'pinned'); await cmdZ(); await u.wait(s => !plain(s.pins).includes(tab) && plain(s.tabs).includes(tab), 'loose again');
      await u.click('.title .more'); await u.click('#menu button', 'New folder…'); await u.type('Oops'); await u.enter(); await u.wait(s => s.pins.includes('Oops'), 'folder'); await cmdZ(); await u.wait(s => !s.pins.includes('Oops'), 'no folder');
      const { space: at, spaces } = await u.see(); const n = spaces.join(); await u.click('#add'); await u.type('Side'); await u.enter(); await u.wait(s => s.space === 'Side' && s.x === 0, 'Side');
      const order = (await u.see()).spaces.join(); await u.click('.title .more'); await u.click('#menu button', 'Move left'); await u.wait(s => s.spaces.join() !== order, 'moved'); await cmdZ(); await u.wait(s => s.spaces.join() === order, 'order back');
      await cmdZ(); await u.wait(s => s.space === at && !s.spaces.includes('Side') && s.x === 0, 'space gone');
      const old = plain((await u.see()).pins)[0]; await u.menu('.pins .row', old, 'Rename…'); await u.type('Uno'); await u.enter(); await u.wait(s => plain(s.pins).includes('Uno'), 'renamed'); await cmdZ(); await u.wait(s => plain(s.pins)[0] === old, 'old name');
      const was = (await u.see()).tabs.join(); await make('Mistake'); await cmdZ(); await u.wait(s => s.spaces.join() === n && s.space === 'Work' && s.tabs.join() === was, 'space gone, back where we were');
    });
    await check('Cmd+Z never takes apart a space that is in use, nor reaches into another window', async () => {
      await make('Busy'); await add('b1'); await cmdZ(); let s = await u.wait(x => /is in use/.test(x.toast), 'refused'); assert.ok(s.spaces.includes('Busy') && plain(s.tabs).includes('b1'));
      const w = await ctl.run(async url => { const w = await chrome.windows.create({ url }); return { id: w.id, tab: w.tabs[0].id }; }, web.url('far')); await sleep(500);
      await b.panel.run(async w => { await chrome.runtime.sendMessage({ type: 'addFavorite', windowId: w.id, tabId: w.tab }); }, w); await cmdZ();
      assert.equal(await ctl.run(async w => (await chrome.tabs.get(w.tab)).pinned, w), true); await ctl.run(w => chrome.windows.remove(w.id), w); await go('Work');
    });
    await check('a name you give a pin is kept when its page finishes loading', async () => {
      const id = await ctl.run(async url => (await chrome.tabs.create({ url, active: false })).id, web.url('slow-pin')); await u.wait(s => s.tabs.some(t => t.includes('slow-pin')), 'row');
      await b.panel.run(async tabId => { const windowId = (await chrome.windows.getCurrent()).id; const s = (await chrome.runtime.sendMessage({ type: 'state', windowId })).value; await chrome.runtime.sendMessage({ type: 'pin', windowId, tabId, spaceId: s.current }); }, id);
      await ctl.run(async (id, url) => { const m = (await chrome.bookmarks.search('slow-pin'))[0]; await chrome.bookmarks.update(m.id, { title: 'My report' }); await chrome.tabs.update(id, { url }); }, id, web.url('other')); await sleep(700);
      assert.equal((await ctl.run(async () => (await chrome.bookmarks.search('slow-pin')).map(m => m.title))).join(), 'My report');
    });
  } finally { await b.close(); web.close(); }
}
