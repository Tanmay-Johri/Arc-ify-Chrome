// A page fills the screen: the sidebar goes, and afterwards everything is as it was.
import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const u = ui(await b.openPanel()); const { ctl } = b;
    const open = async n => { await ctl.run(url => chrome.tabs.create({ url }), web.url(n)); const p = await b.attach((await b.find(t => t.type === 'page' && t.url === web.url(n))).targetId); await until(() => p.run(() => document.readyState === 'complete'), n); return p; };
    await u.click('#add'); await u.type('Films'); await u.enter(); await u.wait(s => s.space === 'Films' && s.x === 0, 'Films');
    const film = await open('film'); await u.wait(s => s.tabs.includes('film*'), 'the film in the list');
    // A player with a button, as on any video site.
    await film.run(() => { const n = document.createElement('button'); n.id = 'full'; n.style.cssText = 'position:fixed;left:200px;top:200px;width:100px;height:60px'; n.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); document.body.append(n); });
    const click = async (p, x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.cdp('Input.dispatchMouseEvent', { type, x, y, ...(type !== 'mouseMoved' && { button: 'left', clickCount: 1 }) }); };
    const press = async () => { await film.cdp('Page.bringToFront'); /* these clicks do not move Chrome's own focus, as real ones do */ await click(film, 250, 230); }, wide = p => p.run(() => innerWidth), full = p => p.run(() => !!document.fullscreenElement);
    const escape = () => film.cdp('Runtime.evaluate', { expression: 'document.exitFullscreen()', awaitPromise: true, userGesture: false }); // leaves without anything Chrome counts as a click
    const docked = () => ctl.run(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length > 0);
    const stand = () => b.targets().then(l => l.find(t => /panel\.html#.*\|stay$/.test(t.url)));
    const side = () => ctl.run(async () => (await chrome.sidePanel.getLayout()).side);
    const small = await wide(film), dock = 1300 - small;
    const enter = async () => { await until(async () => !await stand(), 'the last stand-in to be gone', 8000); await press(); await until(() => full(film), 'full screen'); await until(async () => !await docked(), 'the sidebar to go'); assert.ok(await wide(film) > small + 200 || await wide(film) >= 800, 'the video has the room'); };

    await check('full screen puts the docked sidebar away, and leaving with the button brings it back', async () => {
      await enter(); await sleep(400); await press(); await until(async () => !await full(film), 'to leave'); await until(async () => await docked() && await wide(film) === small, 'docked again, as wide as before'); assert.equal(await stand(), undefined);
    });
    await check('the keys still go to the video, until you click in the sidebar', async () => {
      await film.run(() => { window.keys = []; for (const t of ['keydown', 'keyup']) document.addEventListener(t, e => keys.push(`${t} ${e.key} ${e.keyCode}`)); });
      const panel = await b.attach((await b.find(t => t.url.endsWith('/panel.html'))).targetId), v = ui(panel); await v.wait(s => s.space === 'Films', 'the list'); await sleep(200);
      await v.press('k', 'KeyK', 75); await until(() => film.run(() => keys.length === 2), 'the key'); assert.deepEqual(await film.run(() => keys.splice(0)), ['keydown k 75', 'keyup k 75']);
      await v.click('.name'); await v.press('Escape', 'Escape', 27); await v.press('k', 'KeyK', 75); await sleep(200); assert.deepEqual(await film.run(() => keys), []);
    });
    await check('leaving with Escape shows a stand-in at the same place at once, and a click docks the real one', async () => {
      await enter(); await sleep(5400); /* Chrome remembers a click for five seconds */ const t = Date.now(); await escape(); const at = await until(stand, 'the stand-in'); const took = Date.now() - t; assert.ok(took < 700, `${took} ms`); assert.equal(await docked(), false);
      const s = await b.attach(at.targetId); await until(() => s.run(() => document.querySelectorAll('.page').length > 0), 'it to draw'); assert.ok(Math.abs(await s.run(() => innerWidth) - dock) < 30, `${await s.run(() => innerWidth)} wide, docked ${dock}`); assert.equal((await ui(s).see()).space, 'Films');
      const box = await film.run(x => { const n = document.elementFromPoint(x, 400); return n && [n.tagName, getComputedStyle(n).position]; }, await side() === 'left' ? 20 : 1280); assert.deepEqual(box, ['DIV', 'fixed']); // it stays without the pointer on it
      await film.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 500 }); await sleep(900); assert.ok(await stand(), 'gone too soon');
      await film.run(() => { const n = document.createElement('input'); n.style.cssText = 'position:fixed;left:560px;top:560px;width:80px;height:40px'; document.body.append(n); }); await click(film, 600, 580); await sleep(600); assert.equal(await docked(), false, 'not while typing');
      await click(film, 600, 500); await until(async () => await docked() && await wide(film) === small, 'docked again'); await until(() => film.run(x => document.elementFromPoint(x, 400)?.tagName !== 'DIV', small - 20), 'the stand-in to go');
    });
    await check('a click in the stand-in does its work and docks the real one', async () => {
      const other = await open('other'); await u.wait(s => s.tabs.includes('other*'), 'other').catch(() => {}); await ctl.run(async url => { const [t] = await chrome.tabs.query({ url }); await chrome.tabs.update(t.id, { active: true }); }, web.url('film')); await sleep(400);
      await enter(); await sleep(5400); await escape(); const s = await b.attach((await until(stand, 'the stand-in')).targetId); await ui(s).wait(x => x.tabs.length === 2, 'its tabs'); await sleep(300); await ui(s).click('.tabs .row .main', 'other').catch(() => {});
      await until(async () => (await ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url)).endsWith('/other'), 'the other tab'); await until(async () => await docked() && await wide(other) === small, 'docked again');
      await ctl.run(async url => { const [t] = await chrome.tabs.query({ url }); await chrome.tabs.update(t.id, { active: true }); }, web.url('film')); await sleep(400);
    });
    await check('going to another tab from full screen keeps a sidebar', async () => {
      await enter(); await sleep(5400); await ctl.cdp('Runtime.evaluate', { expression: `chrome.tabs.query({ url: '${web.url('other')}' }).then(([t]) => chrome.tabs.update(t.id, { active: true }))`, awaitPromise: true, userGesture: false });
      const other = await b.attach((await b.find(t => t.type === 'page' && t.url === web.url('other'))).targetId); await until(async () => await stand() && await other.run(() => !document.hidden), 'the stand-in there'); await click(other, 600, 500); await until(async () => await docked() && await wide(other) === small, 'docked again');
      await ctl.run(async url => { const [t] = await chrome.tabs.query({ url }); await chrome.tabs.update(t.id, { active: true }); }, web.url('film')); await sleep(400);
    });
    await check('a sidebar that was hidden stays hidden, and still comes on hover', async () => {
      await ctl.run(async () => chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id })); await until(async () => !await docked() && !await stand(), 'closed', 8000); await sleep(300);
      await press(); await until(() => full(film), 'full screen'); await sleep(500); await press(); await until(async () => !await full(film), 'to leave'); await sleep(800); assert.equal(await docked(), false); assert.equal(await stand(), undefined);
      const w = await wide(film), x = await side() === 'left' ? 1 : w - 2; await film.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 400 }); await film.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 400 }); await until(async () => (await b.targets()).some(t => /panel\.html#/.test(t.url)), 'it on hover');
    });
  } finally { await b.close(); web.close(); }
}
