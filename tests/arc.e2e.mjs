// Spaces as places: favorites in every space, saved sites that need not be open,
// tabs nested under the site they came from, and looks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); let b = await launch(); const profile = b.dir;
  try {
    await b.start(); let u = ui(await b.openPanel()); let { ctl, panel } = b;
    const other = n => web.url(n).replace('127.0.0.1', 'localhost'); // the same server as a different site
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const go = async name => { await u.click(`.dot[aria-label="${name}"]`); return u.wait(s => s.space === name && s.x === 0, name); };
    const count = () => ctl.run(async () => (await chrome.tabs.query({})).filter(t => !/spare\.html$/.test(t.url || t.pendingUrl)).length);
    const add = async (where, url, name) => {
      await u.click(where); await u.press('a', 'KeyA', 65); await panel.run(() => { const i = document.querySelector('#sheet input'); i.value = ''; i.focus(); });
      await u.type(url); await panel.run(() => { const i = document.querySelectorAll('#sheet input')[1]; i.value = ''; i.focus(); }); await u.type(name); await u.enter();
    };
    /** Open a link from the page on screen, the way a click on it would. */
    const link = async (url, how = '_blank') => {
      const id = await ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url);
      const t = await b.find(x => x.type === 'page' && x.url === id); const p = await b.attach(t.targetId);
      await p.run((u, h) => { const a = document.createElement('a'); a.href = u; a.target = h; a.rel = 'noopener'; document.body.append(a); a.click(); }, url, how); await sleep(500);
    };

    await check('a website can be saved to a space without opening it', async () => {
      await make('Creative'); const n = await count();
      await add('.page:not([inert]) .hint .main', web.url('maker'), 'MakerWorld'); await u.wait(s => s.rows.join() === 'MakerWorld-', 'saved, closed'); assert.equal(await count(), n);
    });
    await check('one click opens it, the next only goes there', async () => {
      await u.click('.pins .main', 'MakerWorld'); await u.wait(s => s.rows.join() === 'MakerWorld*', 'open'); await sleep(300); const n = await count();
      await u.click('.new .main'); await u.wait(s => s.rows.join() === 'MakerWorld', 'left'); await u.click('.pins .main', 'MakerWorld'); await u.wait(s => s.rows.join() === 'MakerWorld*', 'back'); await until(async () => await count() <= n, 'the unused new tab to close');
    });
    await check('a link to the same site nests under it', async () => {
      await link(web.url('model-1')); await u.wait(s => s.rows.join() === 'MakerWorld,>model-1*', 'nested');
      await link(web.url('model-2')); await u.wait(s => s.rows.join() === 'MakerWorld,>model-1,>model-2*', 'nested from nested');
    });
    await check('a link to another site goes below the line', async () => {
      await link(other('printer')); const s = await u.wait(x => x.tabs.includes('printer*'), 'below'); assert.equal(s.rows.join(), 'MakerWorld,>model-1,>model-2'); assert.equal(s.tabs[0], 'printer*');
    });
    await check('a tab you open yourself goes below the line, even on the same site', async () => {
      await ctl.run(url => chrome.tabs.create({ url }), web.url('typed')); const s = await u.wait(x => x.tabs.includes('typed*'), 'typed'); assert.equal(s.rows.length, 3);
    });
    await check('Clear leaves nested tabs alone', async () => {
      await u.mouse('mouseMoved', 100, 300); await u.click('.clear'); await u.wait(s => s.tabs.every(t => !/typed|printer/.test(t)), 'cleared'); assert.equal((await u.see()).rows.length, 3);
    });
    await check('nested tabs can be tucked away, except the one on screen', async () => {
      await u.click('.pins .main', 'model-1'); await u.wait(s => s.rows.includes('>model-1*'), 'on model-1');
      await u.click('.count'); await u.wait(s => s.rows.join() === 'MakerWorld,>model-1*', 'tucked'); assert.equal(await panel.run(() => document.querySelector('.page:not([inert]) .count').textContent), '2');
      await u.click('.count'); await u.wait(s => s.rows.length === 3, 'shown');
    });
    await check('closing the site keeps it, closed, with its nested tabs', async () => {
      await u.shut('MakerWorld'); await u.wait(s => s.rows.map(r => r.replace('*', '')).join() === 'MakerWorld-,>model-1,>model-2', 'closed');
    });
    await check('closing a nested tab can be undone, back in place', async () => {
      await u.shut('model-2'); await u.wait(s => s.rows.length === 2, 'closed'); await panel.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
      await u.wait(s => s.rows.length === 3 && s.rows.some(r => r.startsWith('>model-2')), 'back');
    });
    await check('Command-click opens one more, nested', async () => {
      const p = await u.box('.pins .main', 'MakerWorld'); for (const t of ['mousePressed', 'mouseReleased']) await u.mouse(t, p.x, p.y, { button: 'left', clickCount: 1, modifiers: 4 });
      await u.wait(s => s.rows.filter(r => r.startsWith('>')).length === 3, 'one more'); await u.shut('maker'); await u.wait(s => s.rows.length === 3, 'closed');
    });
    await check('a nested tab can move below the line, and back by undo', async () => {
      await u.menu('.pins .row', 'model-2', 'Move below the line'); await u.wait(s => s.rows.length === 2 && s.tabs.some(t => t.startsWith('model-2')), 'moved');
      await panel.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 }); await u.wait(s => s.rows.length === 3, 'back');
    });
    await check('moving a site to another space takes its nested tabs along', async () => {
      await make('Prints'); await go('Creative'); await u.menu('.pins .row', 'MakerWorld', 'Move to Prints');
      await go('Prints'); await u.wait(s => s.rows.length === 3, 'all there'); await u.menu('.pins .row', 'MakerWorld', 'Move to Creative'); await go('Creative'); await u.wait(s => s.rows.length === 3, 'and back');
    });

    await check('favorites stay in every space, open or not', async () => {
      await add('#nofav', web.url('mail'), 'Mail'); await panel.run(() => 0); await u.wait(s => s.tiles.join() === 'Mail-', 'saved'); await go('Unspaced'); assert.equal((await u.see()).tiles.join(), 'Mail-');
      await u.click('.tile', 'Mail'); await u.wait(s => s.tiles.join() === 'Mail*' && s.space === 'Unspaced', 'open in Unspaced'); await sleep(400);
      const n = await count(); await go('Prints'); assert.equal((await u.see()).tiles.join(), 'Mail'); await u.click('.tile', 'Mail'); await u.wait(s => s.tiles.join() === 'Mail*' && s.space === 'Prints', 'still in Prints'); assert.ok(await count() <= n + 1);
    });
    await check('closing a favorite keeps its icon and leaves you in the space', async () => {
      await u.menu('.tile', 'Mail', 'Close tab'); const s = await u.wait(x => x.tiles.join() === 'Mail-', 'closed'); assert.equal(s.space, 'Prints'); await sleep(400);
      const t = await ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]); assert.equal(t.pinned, false); assert.notEqual(t.groupId, -1);
    });
    await check('links from a favorite open in the current space', async () => {
      await u.click('.tile', 'Mail'); await u.wait(s => s.tiles.join() === 'Mail*', 'open'); await sleep(300); await link(web.url('letter')); const s = await u.wait(x => x.tabs.includes('letter*'), 'below the line'); assert.equal(s.space, 'Prints');
    });
    await check('a tab dragged to the icons becomes a favorite, and out again', async () => {
      await u.drag(['.tabs .row', 'letter'], ['.tile', 'Mail'], 0.5); await u.wait(s => s.everywhere.length === 2 && !s.tabs.some(t => t.startsWith('letter')), 'favorite');
      await u.drag(['.tile', 'letter'], ['.row.new', undefined], 0.5); await u.wait(s => s.everywhere.join() === 'Mail' && s.tabs.some(t => t.startsWith('letter')), 'out');
    });
    await check('a favorite dragged above the line belongs to that space only', async () => {
      await add('.page:not([inert]) .hint .main', web.url('slicer'), 'Slicer'); await u.wait(s => s.rows.join() === 'Slicer-', 'Slicer');
      await u.drag(['.tile', 'Mail'], ['.pins .row', 'Slicer'], 0.9); await u.wait(s => !s.everywhere.length && s.rows.map(r => r.replace(/[-*]$/, '')).join() === 'Slicer,Mail', 'moved');
      await u.click('#toast button'); await u.wait(s => s.everywhere.join() === 'Mail' && s.rows.length === 1, 'undone');
    });
    await check('a bad address is refused with a reason', async () => {
      await add('.page:not([inert]) .title .site', 'not a site', 'x'); assert.equal(await panel.run(() => document.querySelector('.oops').hidden), false); await u.click('#sheet [value=cancel]'); await sleep(250);
    });

    await check('a favorite whose tab went to another site keeps its icon, and a click brings it back', async () => {
      await u.click('.tile', 'Mail'); await u.wait(s => s.tiles.join() === 'Mail*', 'Mail'); await sleep(300); await ctl.run(url => chrome.tabs.create({ url }), other('video'));
      await u.wait(s => s.tabs.includes('video*') && s.tiles.join() === 'Mail', 'opened below'); await u.click('.tile', 'Mail'); await u.wait(s => s.tiles.join() === 'Mail*', 'Mail again');
      await ctl.run(async url => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.update(t.id, { url }); }, other('wandered')); await sleep(700);
      assert.ok(await panel.run(() => !document.querySelector('.tile img').src.includes('localhost'))); await u.click('.tile', 'Mail');
      await until(() => ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url.endsWith('/mail')), 'home again');
    });
    await check('dropping a tab on a site nests it; a folder tucks away all but the tab on screen', async () => {
      await go('Prints'); await u.drag(['.tabs .row', 'video'], ['.pins .row', 'Slicer'], 0.5); await u.wait(s => s.rows.map(r => r.replace('*', '')).join() === 'Slicer-,>video', 'nested');
      await u.click('.title .more'); await u.click('#menu button', 'New folder…'); await u.type('Tools'); await u.enter(); await u.wait(s => s.pins[0] === 'Tools', 'folder'); await u.drag(['.pins .row', 'Slicer'], ['.pins .row', 'Tools'], 0.5); await sleep(300);
      await u.click('.new .main'); await sleep(400); if ((await u.see()).pins.length === 1) { await u.click('.pins .main', 'Tools'); await u.wait(s => s.pins.length === 3, 'open'); }
      await u.click('.pins .main', 'Tools'); await u.wait(s => s.pins.join() === 'Tools', 'tucked'); assert.equal(await panel.run(() => document.querySelector('.page:not([inert]) .folder .count').textContent), '1');
      await u.click('.pins .main', 'Tools'); await u.wait(s => s.pins.length === 3, 'open'); await u.click('.pins .main', 'video'); await u.wait(s => s.pins.includes('video*'), 'video'); await u.click('.pins .main', 'Tools'); await u.wait(s => s.pins.join() === 'Tools,Slicer,video*', 'on screen stays');
    });

    await check('a saved address that forwards elsewhere is at home where it lands', async () => {
      await go('Creative'); await add('.page:not([inert]) .title .site', web.url('gate'), 'Gate'); await u.click('.pins .main', 'Gate'); await u.wait(s => s.rows.includes('Gate*'), 'open'); await sleep(700);
      const src = () => ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return [t.id, t.url]; }); const [id] = await src(); const p = await b.attach((await b.find(t => t.url.endsWith('/inside-gate'))).targetId); await p.run(() => { window.draft = 1; });
      await u.click('.pins .main', 'Gate'); await sleep(600); assert.equal(await p.run(() => window.draft), 1, 'not reloaded');
      await link(other('inside-more')); await u.wait(s => s.rows.includes('>inside-more*'), 'nested'); await u.click('.pins .main', 'Gate'); await sleep(200); await u.visit(other('inside-two')); await sleep(600); const [now, url] = await src(); assert.equal(now, id); assert.ok(url.endsWith('inside-two'));
      await u.shut('Gate'); await u.menu('.pins .row', 'Gate', 'Unpin'); await sleep(300); await u.shut('inside-more'); await sleep(300);
    });
    await check('the count on a closed folder opens it', async () => {
      await go('Prints'); assert.equal((await u.see()).pins[0], 'Tools'); await u.click('.new .main'); await sleep(400); await u.wait(s => s.pins.length === 1, 'closed'); await u.click('.folder .count'); await u.wait(s => s.pins.length > 1, 'opened');
    });

    const bg = () => panel.run(() => [...document.querySelectorAll('#looks div')].sort((a, b) => (b.style.zIndex || 0) - (a.style.zIndex || 0) || b.style.opacity - a.style.opacity)[0].style.background);
    await check('any color, several colors and a texture, shown while you choose and undone on cancel', async () => {
      await go('Creative'); await sleep(400); const was = await bg();
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await u.color('green'); assert.notEqual(await bg(), was);
      await u.click('#look [value=cancel]'); await sleep(500); assert.equal(await bg(), was);
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await u.color('red'); await u.click('#look .more'); await u.click('#look .textures .brick');
      assert.equal(await panel.run(() => document.querySelectorAll('.spot').length), 2); await u.click('#look .primary'); await sleep(500); assert.notEqual(await bg(), was);
      const g = await ctl.run(async () => (await chrome.tabGroups.query({ title: 'Creative' }))[0].color); assert.equal(g, 'red');
      assert.ok(await panel.run(() => [...document.querySelectorAll('#looks .seen')].some(d => Number(d.style.opacity) > 0 && d.firstChild.style.background.includes('brick.webp'))));
    });
    await check('a dark space keeps light text, whatever the computer uses', async () => {
      await panel.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await u.click('#look [name=look][value=dark] + span'); await u.click('#look .primary'); await sleep(500);
      const c = () => panel.run(() => getComputedStyle(document.querySelector('.page:not([inert]) .label')).color); const dark = await c(); await go('Prints'); await sleep(300); assert.notEqual(await c(), dark); await go('Creative');
    });
    await check('your own picture as a texture', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…');
      await panel.run(async () => { const c = new OffscreenCanvas(1600, 900); c.getContext('2d').fillRect(0, 0, 800, 900); const f = new File([await c.convertToBlob()], 'a.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); const i = document.querySelector('#look [type=file]'); i.files = d.files; i.dispatchEvent(new Event('change')); });
      await until(() => panel.run(() => document.querySelector('.textures .picture').getAttribute('aria-checked') === 'true'), 'picture'); await u.click('#look .primary'); await sleep(400);
      assert.ok(await panel.run(() => [...document.querySelectorAll('#looks .seen')].some(d => Number(d.style.opacity) > 0 && d.firstChild.style.background.includes('data:image/webp'))));
    });

    await u.click('.pins .main', 'MakerWorld'); await sleep(500); const before = await u.see(); const looks = await ctl.run(async () => (await chrome.storage.local.get('spaces')).spaces.map(s => s.theme));
    await sleep(1200); await b.close(true); b = await launch({ profile, args: ['--restore-last-session'] }); await sleep(1500); await b.start(); await sleep(600); u = ui(await b.openPanel()); ({ ctl, panel } = b);
    await check('after a restart, favorites, nesting and looks are as they were', async () => {
      await go('Creative'); const s = await u.wait(x => x.rows.length === before.rows.length, 'nested'); assert.deepEqual(s.rows.map(r => r.replace(/[-*]$/, '')).sort(), before.rows.map(r => r.replace(/[-*]$/, '')).sort()); assert.deepEqual(s.everywhere, ['Mail']);
      assert.deepEqual(await ctl.run(async () => (await chrome.storage.local.get('spaces')).spaces.map(s => s.theme)), looks);
    });
    await check('a folder that arrives in Sidebar Spaces, as sync would bring it, becomes a space', async () => {
      await ctl.run(async url => { const [r] = await chrome.bookmarks.search({ title: 'Sidebar Spaces' }); const f = await chrome.bookmarks.create({ parentId: r.id, title: 'From my laptop' }); await chrome.bookmarks.create({ parentId: f.id, title: 'Synced', url }); }, web.url('synced'));
      await u.wait(s => s.spaces.includes('From my laptop') && !s.spaces.includes('Favorites'), 'space'); await go('From my laptop'); await u.wait(s => s.rows.join() === 'Synced-', 'its site');
      await ctl.run(async () => { const [f] = await chrome.bookmarks.search({ title: 'From my laptop' }); await chrome.bookmarks.update(f.id, { title: 'Laptop' }); }); await u.wait(s => s.space === 'Laptop', 'renamed with its folder');
    });
  } finally { await b.close(); fs.rmSync(profile, { recursive: true, force: true }); web.close(); }
}
