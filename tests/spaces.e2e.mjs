import assert from 'node:assert/strict';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); const b = await launch();
  try {
    await b.start(); const u = ui(await b.openPanel());
    const { ctl } = b;
    const native = () => ctl.run(async () => {
      const g = await chrome.tabGroups.query({}); const t = await chrome.tabs.query({});
      return { groups: g.map(x => `${x.title}:${x.color}:${x.collapsed ? 'folded' : 'open'}`).sort(), active: t.find(x => x.active)?.url, n: t.filter(x => !/spare\.html$/.test(x.url || x.pendingUrl)).length };
    });
    const make = async (name, colour) => {
      await u.click('#add'); await u.type(name); if (colour) await u.color(colour.toLowerCase()); await u.enter();
      return u.wait(s => s.space === name && s.tabs.length === 0 && s.x === 0, `space ${name}`);
    };
    const visit = async name => { await u.visit(web.url(name)); return u.wait(s => s.tabs.includes(`${name}*`), name); };

    await check('create a space: opens a new tab in its own coloured group', async () => {
      await make('Work', 'Blue'); const n = await until(async () => { const x = await native(); return x.groups[0]?.startsWith('Work') && x; }, 'Chrome to name the group');
      assert.deepEqual(n.groups, ['Work:blue:open']); assert.match(n.active, /spare\.html$/);
    });
    await check('an address opened in the Chrome bar loads in the current tab', () => visit('work-one'));
    await check('new tab button stays in the space', async () => {
      await u.click('.row.new .main'); await u.wait(s => s.tabs.length === 2, '2 tabs'); await visit('work-two');
      assert.equal((await native()).groups.length, 1);
    });
    await check('a tab opened by Chrome itself (Cmd+T) joins the current space', async () => {
      await ctl.run(url => chrome.tabs.create({ url }), web.url('cmd-t'));
      await u.wait(s => s.space === 'Work' && s.tabs.includes('cmd-t*'), 'cmd-t in Work');
    });
    await make('Play', 'Green'); await visit('play-one');
    await check('swipe right-to-left and back: slides, restores last tab, folds others', async () => {
      await u.swipe(-1); let s = await u.wait(x => x.space === 'Work' && x.x === 0, 'Work');
      assert.ok(s.tabs.includes('cmd-t*')); await until(async () => (await native()).groups.join() === 'Play:green:folded,Work:blue:open', 'folded'); let n = await native(); assert.equal(n.active, web.url('cmd-t'));
      await u.swipe(1); s = await u.wait(x => x.space === 'Play' && x.x === 0, 'Play'); assert.ok(s.tabs.includes('play-one*'));
    });
    await check('as long as the fingers are down, however slowly they move or rest, nothing is decided', async () => {
      const where = () => b.panel.run(() => { const v = document.querySelector('#viewport'), at = -document.querySelector('#track').getBoundingClientRect().left / v.clientWidth; return [Math.round(at * 1000) / 1000, [...document.querySelectorAll('.page')].findIndex(p => !p.inert)]; }); const active = () => ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
      const [home] = await where(), tab = await active(); const f = u.fingers(); await f.down();
      for (const [px, share] of [[-90, .25], [-126, .6], [-72, .75], [108, .5], [-108, .75], [230, .16]]) { await f.move(px, 500); await sleep(700); const [at, on] = await where(); assert.ok(Math.abs(home - at - share) < .06, `asked ${share}, is ${home - at}`); assert.equal(on, Math.round(home)); assert.equal(await active(), tab); }
      await f.up(); await sleep(700); assert.deepEqual(await where(), [home, Math.round(home)]); assert.equal(await active(), tab); // let go near the start: back
      await f.down(); await f.move(-230, 900); await sleep(1200); assert.equal(await active(), tab); await f.up(); await sleep(800); assert.deepEqual(await where(), [home - 1, home - 1]); assert.notEqual(await active(), tab); await u.swipe(1); assert.deepEqual(await where(), [home, home]);
    });
    await check('once the fingers lift, the tab changes at once', async () => {
      await ctl.run(() => { window.changedAt = 0; chrome.tabs.onActivated.addListener(() => { window.changedAt = Date.now(); }); }); const times = [];
      for (const dir of [-1, 1, -1, 1]) { const f = u.fingers(dir > 0 ? 320 : 40); await f.down(); await ctl.run(() => { window.changedAt = 0; }); await f.move(dir * 240, 350); assert.equal(await ctl.run(() => window.changedAt), 0, 'before they lifted'); const t = Date.now(); await f.up(); await sleep(700); times.push(await ctl.run(() => window.changedAt) - t); }
      assert.ok(times.every(t => t > 0) && times.sort((a, b) => a - b)[1] < 150, times.join());
    });
    await check('swiping past the last space goes nowhere', async () => { await u.swipe(1); const s = await u.see(); assert.equal(s.space, 'Play'); assert.equal(s.x, 0); });
    await check('an empty space lists nothing, and New Tab there opens Google\'s page every time', async () => {
      await make('Bare', 'Red'); const active = () => ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return [t.pendingUrl || t.url, t.groupId > 0 ? (await chrome.tabGroups.get(t.groupId)).title : '']; });
      for (let i = 0; i < 4; i++) { const s = await u.see(); assert.deepEqual([s.tabs, s.pins], [[], []]); assert.match((await active())[0], /spare\.html$/); await u.click('.row.new .main'); await until(async () => { const [url, g] = await active(); return /newtab|new-tab-page/.test(url) && g === 'Bare'; }, `Google's page, time ${i + 1}`); await u.wait(x => x.tabs.length === 1 && x.tabs[0].endsWith('*'), 'listed'); await sleep(i % 2 ? 700 : 60); await ctl.run(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.remove(t.id); }); await u.wait(x => x.space === 'Bare' && x.tabs.length === 0, 'empty again'); await until(async () => /spare\.html$/.test((await active())[0]), 'blank page'); }
      await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(s => !s.spaces.includes('Bare'), 'gone'); await u.click('.dot[aria-label=Play]'); await u.wait(s => s.space === 'Play' && s.x === 0, 'Play'); await sleep(400);
    });
    await check('one swipe is one space, however far and fast', async () => {
      await make('Far', 'Green'); const order = (await u.see()).spaces;
      for (const dir of [-1, 1, -1, 1]) { const from = order.indexOf((await u.see()).space), f = u.fingers(dir > 0 ? 340 : 20); await f.down(); await f.move(dir * 1100, 120); await f.up(); await sleep(620); const s = await u.see(); assert.equal(order.indexOf(s.space), from + dir); assert.equal(s.x, 0); }
    });
    await check('between two empty spaces the blank page changes along with the fingers, and the switch waits for the end', async () => {
      await make('Near', 'Orange'); const active = () => ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
      const onScreen = async () => { for (const t of (await b.targets()).filter(t => t.url.endsWith('spare.html'))) { const p = await b.attach(t.targetId); if (await Promise.race([p.run(() => !document.hidden), sleep(700)])) return p; } };
      const blank = await until(onScreen, 'the blank page'), was = await active(), looks = (p, sel) => p.run(s => [...document.querySelectorAll(s)].map(n => Math.round((+n.style.opacity || 0) * 100)), sel); await sleep(300);
      const f = u.fingers(20); await f.down();
      for (const px of [-90, -80, 60]) { await f.move(px, 250); await sleep(150); const [side, page] = [await looks(b.panel, '#looks > div'), await looks(blank, '#look > div')]; assert.deepEqual(page, side); assert.ok(side.some(o => o > 5 && o < 95), side.join()); }
      await f.move(-120, 200); assert.equal(await active(), was); await f.up(); await u.wait(s => s.space === 'Far' && s.x === 0, 'Far'); await until(async () => await active() !== was, 'its own blank page'); const next = await until(onScreen, 'the next blank page'); await until(async () => (await looks(next, '#look > div')).join() === (await looks(b.panel, '#looks > div')).join(), 'it to look the same');
      for (const n of ['Near', 'Far']) { await u.click(`.dot[aria-label=${n}]`); await u.wait(s => s.space === n && s.x === 0, n); await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(s => !s.spaces.includes(n), 'gone'); await sleep(400); }
      await u.click('.dot[aria-label=Play]'); await u.wait(s => s.space === 'Play' && s.x === 0, 'Play'); await sleep(400);
    });
    await check('two quick swipes land two spaces over', async () => {
      await u.swipe(-1); await u.swipe(-1); await u.wait(s => s.space === 'Unspaced' && s.x === 0, 'Unspaced');
    });
    await check('clicking a dot jumps to that space', async () => { await u.click('.dot[aria-label=Play]'); await u.wait(s => s.space === 'Play' && s.x === 0, 'Play'); });
    await check('an empty space shows an empty tab, and loads nothing for it', async () => {
      await make('Empty', 'Pink'); const n0 = (await native()).n;
      await u.swipe(-1); await u.wait(s => s.space === 'Play', 'Play');
      assert.equal((await native()).n, n0); assert.equal(await ctl.run(async () => (await chrome.tabs.query({ active: false })).filter(t => /newtab|new-tab-page/.test(t.url) && t.groupId !== -1).length), 0);
      await u.swipe(1); const s = await u.wait(x => x.space === 'Empty' && x.tabs.length === 0, 'Empty again');
      assert.ok(s.spaces.includes('Empty'));
      await u.swipe(-1); await u.wait(x => x.space === 'Play', 'Play');
    });
    await check('closing the last tab keeps you in the space', async () => {
      await u.shut('play-one'); const s = await u.wait(x => x.tabs.length === 0, 'nothing listed');
      assert.equal(s.space, 'Play'); await visit('play-two');
    });
    await check('closing one of several tabs stays in the space', async () => {
      await u.click('.dot[aria-label=Work]'); await u.wait(s => s.space === 'Work', 'Work');
      await u.shut('cmd-t'); const s = await u.wait(x => x.tabs.length === 2, '2 left'); await sleep(300);
      assert.equal((await u.see()).space, 'Work'); assert.ok(s.tabs.some(t => t.endsWith('*')) || (await u.see()).tabs.some(t => t.endsWith('*')));
    });
    await check('clicking a tab activates it', async () => { await u.click('.tabs .row .main', 'work-one'); await u.wait(s => s.tabs.includes('work-one*'), 'work-one active'); });
    await check('rename and recolour a space updates Chrome', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await u.type('Office'); await u.color('red'); await u.enter();
      await u.wait(s => s.space === 'Office', 'renamed'); assert.ok((await native()).groups.includes('Office:red:open'));
    });
    await check('renaming the group in Chrome updates the sidebar', async () => {
      await ctl.run(async () => { const [g] = await chrome.tabGroups.query({ title: 'Office' }); await chrome.tabGroups.update(g.id, { title: 'Desk' }); });
      await u.wait(s => s.space === 'Desk' && !s.spaces.includes('Office'), 'Desk');
    });
    await check('a group made in Chrome appears, and goes when closed', async () => {
      await ctl.run(async url => { const t = await chrome.tabs.create({ url, active: false }); const g = await chrome.tabs.group({ tabIds: [t.id] }); await chrome.tabGroups.update(g, { title: 'Temp' }); }, web.url('temp'));
      await u.wait(s => s.spaces.includes('Temp'), 'Temp'); 
      await ctl.run(async () => { const [g] = await chrome.tabGroups.query({ title: 'Temp' }); await chrome.tabs.remove((await chrome.tabs.query({ groupId: g.id })).map(t => t.id)); });
      await u.wait(s => !s.spaces.includes('Temp'), 'Temp gone');
    });
    await check('move a tab to another space', async () => {
      await u.menu('.tabs .row', 'work-two', 'Move to Play'); await u.wait(s => !s.tabs.some(t => t.startsWith('work-two')), 'moved');
      await u.click('.dot[aria-label=Play]'); await u.wait(s => s.space === 'Play' && s.x === 0 && s.tabs.some(t => t.startsWith('work-two')), 'arrived');
    });
    await check('Unspaced is always first, plain black and fixed, also for someone who had it as Home', async () => {
      const at = (await u.see()).space;
      await ctl.run(async () => { const { spaces } = await chrome.storage.local.get('spaces'); const [h, ...rest] = spaces; await chrome.storage.local.set({ spaces: [...rest, { ...h, name: 'Home', color: 'purple' }] }); });
      await u.wait(s => s.spaces[0] === 'Unspaced' && !s.spaces.includes('Home'), 'converted'); await u.click('.dot[aria-label=Unspaced]'); await u.wait(s => s.space === 'Unspaced' && s.x === 0, 'there'); await sleep(450);
      assert.match(await b.panel.run(() => document.querySelector('#looks [data-key=home]').style.background), /oklch\(0 0 0\).*oklch\(0 0 0\).*oklch\(0 0 0\)/);
      await u.click('.title .more'); const items = await b.panel.run(() => [...document.querySelectorAll('#menu button')].map(x => x.textContent)); assert.ok(!items.some(x => /Edit name|Delete|Move left|Move right/.test(x)), items.join()); await u.press('Escape', 'Escape', 27);
      await u.click(`.dot[aria-label="${at}"]`); await u.wait(s => s.space === at && s.x === 0, at);
    });
    await check('settings from the toolbar icon: the side, with what to change, and the shortcuts', async () => {
      const say = item => b.panel.run(async item => chrome.runtime.sendMessage({ type: 'settings', item, windowId: (await chrome.windows.getCurrent()).id }), item);
      for (const id of ['side', 'keys']) await ctl.run(id => new Promise((yes, no) => chrome.contextMenus.update(id, {}, () => (chrome.runtime.lastError ? no(new Error(chrome.runtime.lastError.message)) : yes()))), id); // they exist
      const opened = re => until(() => ctl.run(async re => (await chrome.tabs.query({})).find(t => new RegExp(re).test(t.pendingUrl || t.url))?.id, re), re);
      await say('side'); const a = await opened('^chrome://settings'); assert.match((await u.see()).toast, /set “Chrome panels” to (Left|Right)/); await say('keys'); const k = await opened('^chrome://extensions/shortcuts'); await ctl.run(ids => chrome.tabs.remove(ids), [a, k]); await sleep(500);
    });
    await check('opening on hover can be switched from the menu of a space', async () => {
      const on = () => ctl.run(async () => (await chrome.storage.local.get('hover')).hover); const pick = async state => { await u.click('.title .more'); await u.click('#menu button', `Open on hover at the edge${state}`); };
      await pick('On'); await until(async () => await on() === false, 'off'); await pick('Off'); await until(async () => await on() === true, 'on again');
    });
    await check('a space has an icon that suits its name, or the one you choose', async () => {
      const at = (await u.see()).space, art = name => b.panel.run(n => document.querySelector(`.dot[aria-label="${n}"] use`).getAttribute('href'), name); assert.equal(await art('Unspaced'), '#i-s-tabs');
      await u.click('#add'); await u.type('Travel'); await u.enter(); await u.wait(s => s.space === 'Travel' && s.x === 0, 'Travel'); assert.equal(await art('Travel'), '#i-s-plane');
      await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await u.click('#look .pick'); await u.click('#look .icons [value=rocket]'); await u.click('#look .primary'); await until(async () => await art('Travel') === '#i-s-rocket', 'rocket');
      await b.panel.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 }); await until(async () => await art('Travel') === '#i-s-plane', 'undone');
      await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(s => !s.spaces.includes('Travel'), 'gone'); await u.click(`.dot[aria-label="${at}"]`); await u.wait(s => s.space === at && s.x === 0, at); await sleep(300);
    });
    await check('move a space left', async () => {
      await u.click('.title .more'); await u.click('#menu button', 'Move left'); await u.wait(s => s.spaces.join() === 'Unspaced,Play,Desk,Empty' && s.space === 'Play' && s.x === 0, 'order');
    });
    await check('delete a space: its tabs survive in Unspaced', async () => {
      const n = (await native()).n; await u.click('.title .more'); await u.click('#menu button', 'Delete space');
      const s = await u.wait(x => x.space === 'Unspaced' && !x.spaces.includes('Play'), 'deleted'); assert.equal((await native()).n, n);
      assert.ok(s.tabs.some(t => t.startsWith('play-two')) && s.tabs.some(t => t.startsWith('work-two')));
    });
    await check('undo brings a deleted space back with its tabs and place', async () => {
      await u.click('#toast button'); const s = await u.wait(x => x.space === 'Play' && x.x === 0, 'Play back');
      assert.equal(s.spaces.join(), 'Unspaced,Play,Desk,Empty'); assert.ok(s.tabs.some(t => t.startsWith('play-two')) && s.tabs.some(t => t.startsWith('work-two')));
      await u.click('.title .more'); await u.click('#menu button', 'Delete space'); await u.wait(x => x.space === 'Unspaced', 'gone again');
    });
    await check('jumping to a far space slides one page, straight there', async () => {
      await make('Far', 'Cyan'); await make('Further', 'Grey'); await sleep(500);
      for (const to of ['Unspaced', 'Further']) {
        const xs = await b.panel.run(async to => {
          const track = document.querySelector('#track'), w = track.clientWidth, out = [];
          document.querySelector(`.dot[aria-label=${to}]`).click();
          for (let i = 0; i < 36; i++) { await new Promise(requestAnimationFrame); const p = [...track.children].find(p => p.getAttribute('aria-label') === to); out.push(p.getBoundingClientRect().x / w); }
          return out;
        }, to);
        const far = xs.map(Math.abs); assert.ok(far[0] <= 1.01 && far.every((v, i) => !i || v <= far[i - 1] + 0.01) && far.at(-1) < 0.001, xs.map(v => v.toFixed(2)).join());
      }
    });
    await check('rapid switching settles on the last choice', async () => {
      await b.panel.run(() => { for (const t of ['Desk', 'Empty', 'Unspaced', 'Desk']) document.querySelector(`.dot[aria-label=${t}]`).click(); });
      await sleep(1200); const s = await u.see(); assert.equal(s.space, 'Desk'); assert.equal((await native()).groups.find(g => g.includes('open')), 'Desk:red:open');
    });
    await check('hide button closes the sidebar, and it reopens where you were', async () => {
      await b.panel.run(async () => { chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id }); }).catch(() => {}); await until(async () => !(await b.targets()).some(t => t.url.endsWith('/panel.html')), 'closed');
      const v = ui(await b.openPanel()); assert.equal((await v.see()).space, 'Desk');
    });
  } finally { await b.close(); web.close(); }
}
