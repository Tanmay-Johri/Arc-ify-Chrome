// Everything goes back where it was, and stays with the right space, in every window.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); let b = await launch(); const profile = b.dir;
  try {
    await b.start(); let u = ui(await b.openPanel()); let { ctl, panel } = b;
    const bare = l => l.map(x => x.replace(/[-*]$/, '')).join();
    const mine = s => bare(s.tabs.filter(t => /^h\d/.test(t)));
    const make = async name => { await u.click('#add'); await u.type(name); await u.enter(); return u.wait(s => s.space === name && s.x === 0, name); };
    const go = async name => { await u.click(`.dot[aria-label="${name}"]`); return u.wait(s => s.space === name && s.x === 0, name); };
    const open = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); return u.wait(s => s.tabs.includes(`${n}*`), n); };
    const undo = async () => { await panel.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 }); await sleep(450); };
    const say = (type, a, win) => panel.run(async (type, a, win) => { const w = win || (await chrome.windows.getCurrent()).id; const r = await chrome.runtime.sendMessage({ type, windowId: w, ...a }); if (r.error) throw new Error(r.error); return r.value; }, type, a, win);
    for (const n of ['h1', 'h2', 'h3', 'h4']) await open(n);

    await check('a closed Unspaced tab comes back in its place', async () => {
      await u.shut('h2'); await u.wait(s => mine(s) === 'h4,h3,h1', 'closed'); await sleep(200); await undo(); await u.wait(s => mine(s) === 'h4,h3,h2,h1', 'in place'); await sleep(400); assert.equal(mine(await u.see()), 'h4,h3,h2,h1');
    });
    await make('W');
    await check('undoing Unspaced changes from another space leaves them in Unspaced', async () => {
      await go('Unspaced'); await u.shut('h1'); await sleep(300); await go('W'); await undo(); await sleep(500); let s = await u.see(); assert.equal(s.space, 'W'); assert.equal(mine(s), ''); s = await go('Unspaced'); assert.equal(mine(s), 'h4,h3,h2,h1');
    });
    await check('a Unspaced pin opened from another space opens in Unspaced', async () => {
      await say('addSite', { spaceId: 'home', url: web.url('bank'), title: 'Bank' }); await go('W'); await say('openPin', { spaceId: 'home', pinId: await ctl.run(async () => (await chrome.bookmarks.search({ title: 'Bank' }))[0].id) });
      await u.wait(s => s.space === 'Unspaced' && s.rows.join() === 'Bank*', 'on its pin'); await sleep(400); assert.equal((await u.see()).rows.join(), 'Bank*');
    });
    const W = await ctl.run(async () => (await chrome.storage.local.get('spaces')).spaces.find(s => s.name === 'W').id);
    const id = {};
    await check('undoing a reorder puts pins and favorites back exactly', async () => {
      await go('W'); for (const n of ['a', 'b', 'c', 'd']) id[n] = await say('addSite', { spaceId: W, url: web.url(n), title: n }); await u.wait(s => bare(s.rows) === 'a,b,c,d', 'pins');
      await u.drag(['.pins .row', 'c'], ['.pins .row', 'a'], 0.2); await u.wait(s => bare(s.rows) === 'c,a,b,d', 'up'); await undo(); await u.wait(s => bare(s.rows) === 'a,b,c,d', 'back');
      await u.drag(['.pins .row', 'a'], ['.pins .row', 'c'], 0.9); await u.wait(s => bare(s.rows) === 'b,c,a,d', 'down'); await undo(); await u.wait(s => bare(s.rows) === 'a,b,c,d', 'back again');
      for (const n of ['f1', 'f2', 'f3', 'f4']) id[n] = await say('addSite', { url: web.url(n), title: n }); await say('moveFavorite', { favId: id.f3, index: 0 }); await undo(); await u.wait(s => s.everywhere.join() === 'f1,f2,f3,f4', 'favorites');
      await assert.rejects(say('addSite', { url: web.url('f1'), title: 'again' }), /already a favorite/);
    });
    await check('nesting survives unpin, close and undo, in any order', async () => {
      await u.click('.pins .main', 'a'); await u.wait(s => s.rows.includes('a*'), 'a'); await say('openPin', { spaceId: W, pinId: id.a, another: true }); await u.wait(s => bare(s.rows) === 'a,>a,b,c,d', 'nested'); await sleep(500);
      await say('unpin', { spaceId: W, pinId: id.a }); await u.wait(s => bare(s.rows) === 'b,c,d', 'unpinned'); const kid = await ctl.run(async () => (await chrome.tabs.query({ active: false, currentWindow: true })).find(t => t.title === 'a').id);
      await say('close', { tabId: kid, spaceId: W }); await sleep(500); await undo(); await undo(); await u.wait(s => bare(s.rows) === 'a,>a,b,c,d', 'as before');
    });
    await check('a duplicate of a loose tab stays loose', async () => {
      await open('loose'); await u.click('.pins .row.kid .main'); await sleep(400); await u.menu('.tabs .row', 'loose', 'Duplicate'); await sleep(700); const s = await u.see(); assert.equal(s.tabs.filter(t => t.startsWith('loose')).length, 2); assert.equal(bare(s.rows), 'a,>a,b,c,d');
    });
    await check('moving or unpinning a site takes every window along', async () => {
      const w2 = await ctl.run(async () => (await chrome.windows.create({})).id); await sleep(600); await say('switch', { spaceId: W }, w2); id.a = await ctl.run(async () => (await chrome.bookmarks.search({ title: 'a' }))[0].id); await say('openPin', { spaceId: W, pinId: id.a }, w2); await sleep(500);
      await say('createSpace', { id: 'x', name: 'X' }); await say('sendPin', { pinId: id.a, spaceId: 'x', from: W }); await sleep(400);
      let far = (await say('state', {}, w2)).spaces.find(s => s.id === 'x'); assert.ok(far.open[id.a], 'open there too');
      await ctl.run(async ({ t, url }) => { await chrome.tabs.update(t, { url }); }, { t: far.open[id.a].id, url: web.url('further') }); await sleep(500); await say('unpin', { spaceId: 'x', pinId: id.a }, w2); await say('undo', { any: true }, w2); await sleep(300);
      far = (await say('state', {}, w2)).spaces.find(s => s.id === 'x'); assert.equal(Object.values(far.open)[0]?.title, 'further'); assert.ok(Object.values(far.open)[0].strayed); id.a = Object.keys(far.open)[0];
      await ctl.run(w => chrome.windows.remove(w), w2); await sleep(300);
    });
    await check('a folder moved into Sidebar Spaces becomes a space', async () => {
      await ctl.run(async () => { const [r] = await chrome.bookmarks.search({ title: 'Sidebar Spaces' }); const f = await chrome.bookmarks.create({ parentId: r.parentId, title: 'Recipes' }); await chrome.bookmarks.move(f.id, { parentId: r.id }); }); await u.wait(s => s.spaces.includes('Recipes'), 'space');
    });
    await check('Clear with nested tabs left does not flash a new tab', async () => {
      await go('X'); await sleep(300); await say('close', { tabId: Object.values((await say('state', {})).spaces.find(s => s.id === 'x').open)[0].id, spaceId: 'x' }); await sleep(400); await open('extra'); await u.mouse('mouseMoved', 100, 300);
      const flash = await panel.run(async () => { document.querySelector('.page:not([inert]) .clear').click(); let seen = 0; for (let i = 0; i < 20; i++) { await new Promise(requestAnimationFrame); seen += !!document.querySelector('.page:not([inert]) [data-key="t-1"]'); } return seen; }); assert.equal(flash, 0);
    });

    await go('X'); const before = bare((await u.see()).rows); await sleep(1200); await b.close(true); b = await launch({ profile, args: ['--restore-last-session'] }); await sleep(1500); await b.start(); await sleep(600); u = ui(await b.openPanel()); ({ ctl, panel } = b);
    await check('nesting made before an unpin and undo is still there after a restart', async () => { assert.match(before, />a/); await go('X'); await u.wait(s => bare(s.rows) === before, before); });
    if (process.env.SHOW_MISSES) console.log('re-aimed clicks:', u.missed || 0);
  } finally { await b.close(); fs.rmSync(profile, { recursive: true, force: true }); web.close(); }
}
