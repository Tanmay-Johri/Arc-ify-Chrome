import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, site, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  const web = await site(); let b = await launch(); const profile = b.dir;
  try {
    await b.start();
    // Someone installing with groups they already had.
    await b.ctl.run(async (x, y) => {
      const t = await chrome.tabs.create({ url: x, active: false }); const g = await chrome.tabs.group({ tabIds: [t.id] }); await chrome.tabGroups.update(g, { title: 'Existing', color: 'orange' });
      await chrome.tabs.create({ url: y, active: false });
    }, web.url('old'), web.url('loose'));
    let u = ui(await b.openPanel());
    await check('existing tab groups become spaces and loose tabs stay put', async () => {
      const s = await u.see(); assert.deepEqual(s.spaces, ['Unspaced', 'Existing']); assert.ok(s.tabs.includes('loose'));
    });
    await u.click('#add'); await u.type('Work'); await u.enter(); await u.wait(s => s.space === 'Work', 'Work');
    await until(() => b.panel.run(() => !document.querySelector('[data-key="t-1"]')), 'the real new tab');
    for (const n of ['w1', 'w2']) { await b.ctl.run(url => chrome.tabs.create({ url }), web.url(n)); await u.wait(s => s.tabs.includes(`${n}*`), n); }
    await u.menu('.tabs .row', 'w1', 'Pin to this space'); await u.wait(s => s.pins.length === 1, 'pin');
    await u.click('#add'); await u.type('Quiet'); await u.enter(); await u.wait(s => s.space === 'Quiet', 'Quiet');
    await u.click('.dot[aria-label=Work]'); await u.wait(s => s.space === 'Work', 'Work');
    await check('two windows keep their own place', async () => {
      const id = await b.ctl.run(async url => (await chrome.windows.create({ url })).id, web.url('second'));
      await sleep(600); assert.equal((await u.see()).space, 'Work'); assert.ok(!(await u.see()).tabs.some(t => t.startsWith('second')));
      await b.ctl.run(w => chrome.windows.remove(w), id); await sleep(300); assert.equal((await u.see()).space, 'Work');
    });
    await sleep(1500); await b.close(true);
    b = await launch({ profile, args: ['--restore-last-session'] }); await sleep(1500); await b.start();
    await sleep(500);
    u = ui(await b.openPanel());
    const groups = () => b.ctl.run(async () => (await chrome.tabGroups.query({})).map(g => g.title).sort());
    await check('after a restart, all spaces, colours and pins are back with no duplicates', async () => {
      const s = await u.see(); assert.deepEqual(s.spaces, ['Unspaced', 'Existing', 'Work', 'Quiet']);
      const g = await groups(); assert.deepEqual(g.filter(x => x !== 'Quiet'), ['Existing', 'Work']);
      await u.click('.dot[aria-label=Work]'); const w = await u.wait(x => x.space === 'Work' && x.pins.length === 1, 'Work');
      assert.ok(w.tabs.some(t => t.startsWith('w2')), JSON.stringify(w)); assert.ok(w.pins[0].startsWith('w1')); assert.ok(!w.tabs.some(t => t.startsWith('w1')), 'pin rematched');
    });
    await check('a space whose tabs were all closed is still there', async () => {
      await u.click('.dot[aria-label=Quiet]'); await u.wait(s => s.space === 'Quiet' && s.tabs.length === 0, 'Quiet');
    });
  } finally { await b.close(); fs.rmSync(profile, { recursive: true, force: true }); web.close(); }
}
