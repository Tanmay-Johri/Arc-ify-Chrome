// Reloading the extension closes its own pages, the spare tab among them. Closing the last tab must still not close the window.
import assert from 'node:assert/strict';
import { launch, ui, sleep, until } from './harness.mjs';
export default async function (check) {
  await Promise.all([['Unspaced', 'reload', true], ['Work', 'reload', true], ['Work', 'reload', false], ['Unspaced', 'off and on', false]].map(async ([space, how, open]) => {
    const b = await launch();
    try {
      await b.start(); let u = ui(await b.openPanel());
      if (space !== 'Unspaced') { await u.click('#add'); await u.type(space); await u.enter(); await u.wait(s => s.space === space, space); }
      await check(`${space}: after ${how}${open ? ' and opening the sidebar' : ''}, closing the only tab keeps the window`, async () => {
        const { id } = await b.ctl.run(() => chrome.tabs.create({ url: 'chrome://extensions/' }));
        await b.ctl.run(async id => { const me = (await chrome.tabs.getCurrent()).id; for (const t of await chrome.tabs.query({})) if (![id, me].includes(t.id) && !/spare\.html$/.test(t.url)) await chrome.tabs.remove(t.id).catch(() => {}); }, id); // one may be closing already
        if (space !== 'Unspaced') await until(() => b.ctl.run(async id => (await chrome.tabs.get(id)).groupId !== -1, id), 'the tab to join the space');
        await sleep(600);
        const pages = async () => (await b.targets()).filter(t => t.type === 'page' && !/panel\.html$/.test(t.url));
        const page = (await pages()).find(t => /^chrome:\/\/extensions/.test(t.url)), x = await b.attach(page.targetId);
        // As on a computer where an unpacked extension is installed: without it Chrome turns the extension off instead.
        await x.run(() => new Promise(r => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)));
        if (how === 'reload') await x.run(id => { chrome.developerPrivate.reload(id, { failQuietly: true }); }, b.id);
        else await x.run(async id => { await chrome.management.setEnabled(id, false); await new Promise(r => setTimeout(r, 500)); await chrome.management.setEnabled(id, true); }, b.id);
        await sleep(how === 'reload' ? 1500 : 5000);
        const click = async () => { // the extension's button in the toolbar
          const { targetInfos } = await b.send('Target.getTargets', { filter: [{ type: 'tab' }] });
          await b.send('Extensions.triggerAction', { id: b.id, targetId: targetInfos.find(t => /^chrome:\/\/extensions/.test(t.url)).targetId });
          return b.attach((await b.find(t => t.url.endsWith('/panel.html'))).targetId);
        };
        if (open) { u = ui(await click()); await u.wait(s => s.tabs.some(t => /xtensions/.test(t)), 'the sidebar'); }
        await b.send('Target.closeTarget', { targetId: page.targetId });
        await sleep(900);
        assert.match((await pages()).map(t => t.url).join(), /^chrome-extension:\/\/\w+\/spare\.html(,|$)/, 'the window is gone');
        if (open) { const s = await u.wait(s => !s.tabs.length, 'the sidebar to empty'); assert.equal(s.space, space); }
      });
    } finally { await b.close(); }
  }));
}
