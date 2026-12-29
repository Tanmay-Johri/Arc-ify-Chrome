import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const { ctl } = b;
    await ctl.run(async (x, y, z) => {
      const bar = (await chrome.bookmarks.getChildren('0')).find(n => n.folderType === 'bookmarks-bar').id;
      await chrome.bookmarks.create({ parentId: bar, title: 'Mail', url: x });
      const f = await chrome.bookmarks.create({ parentId: bar, title: 'Docs' });
      await chrome.bookmarks.create({ parentId: f.id, title: 'Spec', url: y });
      await chrome.bookmarks.create({ parentId: f.id, title: 'Plan', url: z });
      await chrome.bookmarks.create({ parentId: bar, title: 'Script', url: 'javascript:void(0)' });
    }, web.url('mail'), web.url('spec'), web.url('plan'));
    const u = ui(await b.openPanel());
    const marks = title => ctl.run(async t => (await chrome.bookmarks.search({ title: t })).length, title);

    await check('Unspaced shows the bookmarks bar, folders closed, no scripts', async () => assert.deepEqual((await u.see()).pins, ['Mail', 'Docs']));
    await check('clicking a pin opens it once, then switches to it', async () => {
      await u.click('.pins .main', 'Mail'); await u.wait(s => s.pins.includes('Mail*'), 'open');
      const n = await ctl.run(async () => (await chrome.tabs.query({})).filter(t => !/spare\.html$|newtab|new-tab-page/.test(t.url || t.pendingUrl)).length);
      await u.click('.tabs .row .main'); await u.wait(s => !s.pins.includes('Mail*'), 'left'); await u.click('.pins .main', 'Mail'); await u.wait(s => s.pins.includes('Mail*'), 'back');
      assert.equal(await ctl.run(async () => (await chrome.tabs.query({})).filter(t => !/spare\.html$|newtab|new-tab-page/.test(t.url || t.pendingUrl)).length), n);
    });
    await check('a pin keeps its tab after browsing elsewhere', async () => {
      await u.visit(web.url('elsewhere')); await sleep(500);
      const s = await u.see(); assert.ok(s.pins.includes('Mail*')); assert.ok(!s.tabs.some(t => t.startsWith('elsewhere')));
    });
    await check('folders open and close, and keep open tabs visible', async () => {
      await u.click('.pins .main', 'Docs'); await u.wait(s => s.pins.length === 4, 'opened'); await u.click('.pins .main', 'Spec'); await u.wait(s => s.pins.includes('Spec*'), 'spec');
      await u.click('.pins .main', 'Docs'); const s = await u.wait(x => x.pins.length === 3, 'closed'); assert.deepEqual(s.pins, ['Mail', 'Docs', 'Spec*']);
    });
    await check('opening a folder moves the tabs straight to their new place', async () => {
      await sleep(400);
      const y = await b.panel.run(async () => {
        const page = document.querySelector('.page:not([inert])'); const row = page.querySelector('.tabs .row'); const out = [row.getBoundingClientRect().y];
        [...page.querySelectorAll('.folder .main')][0].click(); for (let i = 0; i < 24; i++) { await new Promise(requestAnimationFrame); out.push(row.getBoundingClientRect().y); } return out;
      });
      const [lo, hi] = [Math.min(y[0], y.at(-1)), Math.max(y[0], y.at(-1))]; assert.ok(hi - lo > 20 && y.every(v => v >= lo - 1 && v <= hi + 1), y.map(Math.round).join());
      await u.click('.pins .main', 'Docs'); await sleep(300);
    });
    await check('closing a pinned tab keeps the pin', async () => {
      await u.shut('Spec'); await u.wait(s => s.pins.join().replace('*', '') === 'Mail,Docs', 'closed'); assert.equal(await marks('Spec'), 1);
    });
    await u.click('#add'); await u.type('Work'); await u.enter(); await u.wait(s => s.space === 'Work', 'Work');
    await check('a space makes no bookmark folder until you pin', async () => assert.equal(await marks('Sidebar Spaces'), 0));
    const open = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); await u.wait(s => s.tabs.includes(`${n}*`), n); };
    await open('alpha'); await open('beta'); await open('gamma');
    await check('pin from the menu creates a real bookmark', async () => {
      await u.menu('.tabs .row', 'alpha', 'Pin to this space'); await u.wait(s => s.pins.join() === 'alpha', 'pinned');
      assert.equal(await marks('Sidebar Spaces'), 1); assert.equal(await marks('alpha'), 1);
    });
    await check('drag a tab above another reorders Chrome too', async () => {
      assert.deepEqual((await u.see()).tabs.map(x => x.replace('*', '')).slice(0, 2), ['gamma', 'beta']); // newest first
      await u.drag(['.tabs .row', 'beta'], ['.tabs .row', 'gamma'], 0.2);
      await u.wait(s => { const t = s.tabs.map(x => x.replace('*', '')); return t.indexOf('beta') < t.indexOf('gamma'); }, 'reordered');
      const o = await ctl.run(async () => (await chrome.tabs.query({})).filter(t => t.groupId !== -1).map(t => t.title)); assert.ok(o.indexOf('beta') < o.indexOf('gamma'), o.join());
    });
    await check('drag a tab onto the pins', async () => { await u.drag(['.tabs .row', 'beta'], ['.pins .row', 'alpha'], 0.8); await u.wait(s => s.pins.join() === 'alpha,beta', 'dropped'); });
    await check('drag a pin to reorder', async () => { await u.drag(['.pins .row', 'beta'], ['.pins .row', 'alpha'], 0.2); await u.wait(s => s.pins.join() === 'beta,alpha', 'reordered'); });
    await check('make a folder and drag a pin inside', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'New folder…'); await u.type('Stuff'); await u.enter(); await u.wait(s => s.pins[0] === 'Stuff', 'folder');
      await u.drag(['.pins .row', 'alpha'], ['.pins .row', 'Stuff'], 0.5);
      await until(() => ctl.run(async () => { const [f] = await chrome.bookmarks.search({ title: 'Stuff' }); return (await chrome.bookmarks.getChildren(f.id)).length === 1; }), 'inside');
    });
    await check('removing a folder keeps its items', async () => {
      await u.menu('.pins .row', 'Stuff', 'Remove folder, keep items'); await u.wait(s => s.pins.map(p => p.replace('*', '')).join() === 'alpha,beta', 'dissolved');
    });
    await check('unpin removes the bookmark, undo brings it back', async () => {
      await u.menu('.pins .row', 'beta', 'Unpin'); await u.wait(s => s.pins.length === 1 && s.toast === 'Unpinned “beta”', 'unpinned'); assert.equal(await marks('beta'), 0);
      await u.click('#toast button'); await u.wait(s => s.pins.length === 2, 'restored'); assert.equal(await marks('beta'), 1);
    });
    await check('drag a tab onto a dot moves it there', async () => {
      await open('delta'); await open('eps'); await u.drag(['.tabs .row', 'delta'], ['.dot[aria-label=Unspaced]']); await u.wait(s => !s.tabs.some(t => t.startsWith('delta')), 'left');
      await u.click('.dot[aria-label=Unspaced]'); await u.wait(s => s.space === 'Unspaced' && s.tabs.some(t => t.startsWith('delta')), 'in Unspaced');
    });
    await check('add to favorites, then take it out again', async () => {
      await u.menu('.tabs .row', 'delta', 'Add to favorites'); await u.wait(s => s.everywhere.join() === 'delta', 'tile');
      await u.click('.dot[aria-label=Work]'); await u.wait(s => s.space === 'Work' && s.everywhere.length === 1, 'still there');
      await u.menu('.tile', 'delta', 'Remove from favorites'); await u.wait(s => !s.everywhere.length && s.tabs.some(t => t.startsWith('delta')), 'moved to Work');
    });
    await check('use an existing bookmark folder for a space', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'Show a bookmark folder…'); await sleep(200);
      await b.panel.run(() => [...document.querySelectorAll('#menu button')].find(x => x.querySelector('span').textContent === 'Docs').click());
      await u.wait(s => s.pins.join() === 'Spec,Plan', 'linked');
    });
    await check('page titles cannot inject markup', async () => {
      await ctl.run(url => chrome.tabs.create({ url }), web.url(encodeURIComponent('&lt;img src=x onerror=1&gt;')));
      await u.wait(s => s.tabs.some(t => t.startsWith('<img src=x')), 'shown as text');
    });
    await u.click('#add'); await u.type('Drops'); await u.enter(); await u.wait(s => s.space === 'Drops', 'Drops');
    const names = s => s.pins.map(x => x.replace('*', '')).join();
    await check('with nothing pinned, a tab dropped on "Add a website" is pinned', async () => {
      await open('one'); await open('two'); await open('three'); await open('four');
      await u.drag(['.tabs .row', 'one'], ['.row.hint'], 0.5); await u.wait(s => names(s) === 'one' && !s.tabs.some(t => t.startsWith('one')), 'pinned');
    });
    await check('dropped on the space\'s name it goes first, on the line last', async () => {
      await u.drag(['.tabs .row', 'two'], ['.title'], 0.5); await u.wait(s => names(s) === 'two,one', 'first');
      await u.drag(['.tabs .row', 'three'], ['.split'], 0.6); await u.wait(s => names(s) === 'two,one,three', 'last');
      await u.drag(['.pins .row', 'three'], ['.title'], 0.5); await u.wait(s => names(s) === 'three,two,one', 'a pin moves up too');
    });
    await check('the gap between two pinned rows takes a drop', async () => {
      await u.drag(['.tabs .row', 'four'], ['.pins .row', 'three'], 1.07); await u.wait(s => /^three,(four,two|two),?/.test(names(s)) && names(s).split(',').length === 4, 'in the gap');
      assert.equal(names(await u.see()), 'three,four,two,one');
    });
    await check('on a drag there is no dead spot from the name to the line', async () => {
      await open('five'); const a = await u.box('.tabs .row', 'five'), top = (await u.box('.title')).top, line = await u.box('.split'), dead = [];
      await u.mouse('mouseMoved', a.x, a.y); await u.mouse('mousePressed', a.x, a.y, { button: 'left', clickCount: 1 }); await u.mouse('mouseMoved', a.x + 6, a.y + 6, { button: 'left', buttons: 1 }); await sleep(150);
      for (let y = Math.ceil(top) + 1; y < line.top + line.h - 1; y += 2) {
        for (let i = 0; i < 2; i++) { await u.mouse('mouseMoved', a.x, y, { button: 'left', buttons: 1 }); await sleep(20); } // the mark follows one move behind
        if (!await b.panel.run(() => !!document.querySelector('.page:not([inert]) :is(.before, .after, .into)'))) dead.push(y);
      }
      await u.mouse('mouseMoved', a.x, a.y, { button: 'left', buttons: 1 }); await sleep(60); await u.mouse('mouseReleased', a.x, a.y, { button: 'left', clickCount: 1 }); await sleep(300);
      assert.deepEqual(dead, []);
    });
    await check('favorites show only themselves, sharing the row, and one can go back to an empty space', async () => {
      const row = () => b.panel.run(() => { const t = [...document.querySelectorAll('#tiles > *')]; return [t.length, new Set(t.map(x => Math.round(x.getBoundingClientRect().y))).size, Math.round(document.querySelector('#tiles').getBoundingClientRect().right - t.at(-1).getBoundingClientRect().right), document.querySelector('#nofav').getClientRects().length]; });
      for (const [i, n] of ['one', 'two', 'three'].entries()) {
        await u.menu('.pins .row', n, 'Move to favorites'); await u.wait(s => s.everywhere.length === i + 1, n); await sleep(250); assert.deepEqual(await row(), [i + 1, 1, 0, 0]);
      }
      await u.click('#add'); await u.type('Bare'); await u.enter(); await u.wait(s => s.space === 'Bare', 'Bare');
      await u.drag(['.tile', 'one'], ['.row.hint'], 0.5); await u.wait(s => names(s) === 'one' && s.everywhere.length === 2, 'moved');
    });
  } finally { await b.close(); web.close(); }
}
