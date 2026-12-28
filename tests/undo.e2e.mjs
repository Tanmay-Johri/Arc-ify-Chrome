// Losing something, or getting stuck, is the worst thing this can do.
import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const u = ui(await b.openPanel()); const { ctl, panel } = b;
    const plain = s => s.tabs.map(t => t.replace('*', ''));
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const go = async name => { await u.click(`.dot[aria-label="${name}"]`); return u.wait(s => s.space === name && s.x === 0, name); };
    const add = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); return u.wait(s => plain(s).includes(n), n); };
    /** Touch a page so Chrome will let it ask "Leave site?", and answer when it does. */
    const guard = async name => {
      await add(name); const t = await b.find(x => x.url === web.url(name)); const page = await b.attach(t.targetId); await page.cdp('Page.enable');
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 50, y: 50, button: 'left', clickCount: 1 }); await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 50, y: 50, button: 'left', clickCount: 1 });
      return accept => until(() => page.cdp('Page.handleJavaScriptDialog', { accept }).then(() => true), 'dialog');
    };
    const undoKey = async () => { await panel.run(() => { document.activeElement.blur(); dispatchEvent(new KeyboardEvent('keydown')); }).catch(() => {}); await panel.run(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }))); await sleep(300); };

    await make('Work'); await add('w1');
    await check('× on an unsaved page, then Stay: the page comes back and nothing hangs', async () => {
      const answer = await guard('guard-a'); await u.shut('guard-a'); await answer(false);
      await u.wait(s => plain(s).includes('guard-a'), 'still listed', 7000); await add('w2');
    });
    await check('Clear with an unsaved page, then Stay: others close and can be undone', async () => {
      const answer = await guard('guard-b'); await u.click('.clear'); await sleep(100); await answer(false).catch(() => {});
      await u.wait(s => /^Closed \d tab/.test(s.toast), 'message', 7000); await u.wait(s => plain(s).includes('guard-b') && !plain(s).includes('w1'), 'guard stays');
      await u.click('#toast button'); await u.wait(s => plain(s).includes('w1') && plain(s).includes('w2'), 'back', 7000);
    });
    await check('Clear counts and restores pages that are still loading', async () => {
      await make('Load'); await ctl.run(url => chrome.tabs.create({ url, active: false }), web.url('slow-1')); await add('quick'); await u.wait(s => s.tabs.length === 2, 'both');
      await u.click('.clear'); await u.wait(s => s.toast === 'Closed 2 tabs', 'both counted'); await u.click('#toast button'); const s = await u.wait(x => x.tabs.length === 2 && x.tabs.some(t => t === 'quick*'), 'both back, same one in front', 7000); assert.equal(s.space, 'Load');
    });
    await check('Clear in a space made by Chrome can be undone from elsewhere', async () => {
      await ctl.run(async (x, y) => { const a = await chrome.tabs.create({ url: x }); const b = await chrome.tabs.create({ url: y, active: false }); const g = await chrome.tabs.group({ tabIds: [a.id, b.id] }); await chrome.tabGroups.update(g, { title: 'Trip' }); }, web.url('t1'), web.url('t2'));
      await u.wait(s => s.space === 'Trip' && s.tabs.length === 2, 'Trip'); await u.click('.clear'); await u.wait(s => s.toast === 'Closed 2 tabs', 'cleared'); await go('Work'); await u.click('#toast button');
      await u.wait(s => s.space === 'Trip' && plain(s).includes('t1') && plain(s).includes('t2'), 'both back', 7000);
    });
    await check('closing a tab can be undone with Cmd+Z, history and all', async () => {
      await go('Work'); await add('zero'); await u.visit(web.url('first')); await u.wait(s => s.tabs.includes('first*'), 'first'); await u.visit(web.url('second')); await u.wait(s => s.tabs.includes('second*'), 'second');
      await u.shut('second'); await u.wait(s => !plain(s).includes('second'), 'closed'); await undoKey(); await u.wait(s => s.tabs.includes('second*') && s.space === 'Work', 'back', 7000);
      await ctl.run(async () => chrome.tabs.goBack((await chrome.tabs.query({ active: true, currentWindow: true }))[0].id)); await u.wait(s => s.tabs.includes('first*'), 'history kept');
    });
    await check('another message does not swallow an undo, and undos stack', async () => {
      await add('p1'); await u.menu('.tabs .row', 'p1', 'Pin to this space'); await u.wait(s => s.pins.length === 1, '1'); await add('p2'); await u.menu('.tabs .row', 'p2', 'Pin to this space'); await u.wait(s => s.pins.length === 2, '2');
      await u.menu('.pins .row', 'p1', 'Unpin'); await u.wait(s => s.pins.length === 1, 'one'); await u.menu('.pins .row', 'p2', 'Unpin'); await u.wait(s => s.pins.length === 0, 'none');
      await u.menu('.tabs .row', 'p2', 'Copy link'); await sleep(2700); await u.wait(s => s.toast === 'Unpinned “p2”', 'undo is back'); await u.click('#toast button'); await u.wait(s => s.pins.length === 1 && s.toast === 'Unpinned “p1”', 'next undo offered'); await u.click('#toast button'); await u.wait(s => s.pins.length === 2, 'both');
    });
    await check('moving a tab says where it went and can be undone', async () => {
      await u.menu('.tabs .row', 'first', 'Move to Load'); await u.wait(s => s.space === 'Work' && !plain(s).includes('first') && s.toast === 'Moved “first” to Load', 'moved, and still in Work');
      await u.click('#toast button'); await u.wait(s => s.space === 'Work' && plain(s).includes('first'), 'back in Work');
    });
    await check('delete, reuse the name, then undo: separate pins', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(s => s.space === 'Unspaced', 'deleted'); const s = await make('Work'); assert.deepEqual(s.pins, []);
      await u.click('#toast button'); await u.wait(x => x.space === 'Work 2' && x.pins.length === 2, 'Work 2'); await go('Work'); assert.deepEqual((await u.see()).pins, []);
    });
    await check('a pin that redirects does not look moved, one that wandered does', async () => {
      await ctl.run(async url => { const f = (await chrome.bookmarks.search({ title: 'Work 2' })).concat(await chrome.bookmarks.search({ title: 'Work' })).find(n => !n.url); await chrome.bookmarks.create({ parentId: f.id, title: 'Hop', url }); }, web.url('hop-x'));
      const at = (await u.see()).spaces.find(n => n === 'Work 2'); await go(at); await u.click('.pins .main', 'Hop'); await u.wait(s => s.pins.includes('Hop*'), 'open'); await sleep(500);
      const strayed = () => panel.run(() => document.querySelectorAll('.page:not([inert]) .strayed').length); assert.equal(await strayed(), 0);
      await u.visit(web.url('away')); await until(async () => await strayed() === 1, 'marked'); await u.click('.strayed img'); await until(async () => await strayed() === 0, 'home again');
    });
    await check('the current tab is in view when the sidebar opens', async () => {
      await make('Tall'); await ctl.run(async base => { for (let i = 0; i < 30; i++) await chrome.tabs.create({ url: `${base}row${i}`, active: false }); }, web.url('')); await u.wait(s => s.tabs.filter(t => /^row/.test(t)).length === 30, '30', 9000);
      const seen = p => p.run(() => { const r = document.querySelector('.page:not([inert]) .tabs .row.active'); const a = r.getBoundingClientRect(), c = r.parentNode.getBoundingClientRect(); return a.top >= c.top - 1 && a.bottom <= c.bottom + 1; });
      await ctl.run(async () => chrome.tabs.update((await chrome.tabs.query({ title: 'row20' }))[0].id, { active: true })); await sleep(700); assert.ok(await seen(panel), 'after switching');
      await go('Unspaced'); await ctl.run(async () => chrome.tabs.update((await chrome.tabs.query({ title: 'row28' }))[0].id, { active: true })); await u.wait(s => s.space === 'Tall' && s.tabs.includes('row28*') && s.x === 0, 'gone to'); await sleep(300); assert.ok(await seen(panel), 'after finding');
      for (const n of ['row28', 'row0', 'row29', 'row14']) {
        await ctl.run(async n => chrome.tabs.update((await chrome.tabs.query({ title: n }))[0].id, { active: true }), n); await sleep(500);
        await ctl.run(async () => chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id })); await sleep(400); const again = await b.openPanel(); await sleep(250); assert.ok(await seen(again), `after reopening on ${n}`);
      }
    });
  } finally { await b.close(); web.close(); }
}
