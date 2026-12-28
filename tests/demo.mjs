// Fills a throwaway browser with believable content, for screenshots and measuring.
import { launch, site, ui, sleep } from './harness.mjs';

const C = { G: '#1f2328', L: '#5e6ad2', F: '#e5484d', N: '#37352f', M: '#ea4335', Y: '#ff6600', R: '#0ea5a4', S: '#611f69', T: '#2563eb', D: '#16a34a' };
export async function demo({ dark = false } = {}) {
  const web = await site(); const b = await launch(); await b.start();
  const page = n => web.url(encodeURIComponent(`${n}~${C[n[0]] || '#7c3aed'}`));
  await b.ctl.run(async (p) => {
    const bar = (await chrome.bookmarks.getChildren('0')).find(n => n.folderType === 'bookmarks-bar').id;
    const add = (parentId, title, url) => chrome.bookmarks.create({ parentId, title, url });
    await add(bar, 'Mail', p[0]); await add(bar, 'Calendar', p[1]);
    const f = await add(bar, 'Reading'); await add(f.id, 'Refactoring UI', p[2]); await add(f.id, 'Designing for motion and why easing curves matter', p[3]);
  }, ['Mail', 'Calendar', 'Refactoring UI', 'Motion'].map(page));
  const panel = await b.openPanel();
  await panel.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  const u = ui(panel);
  const open = async names => { for (const n of names) { await b.ctl.run(url => chrome.tabs.create({ url }), page(n)); await sleep(130); } };
  await open(['Hacker News', 'Your trip to Lisbon']);
  const make = async (name, colour) => { await u.click('#add'); await u.type(name); await u.color(colour.toLowerCase()); await u.enter(); await u.wait(s => s.space === name && s.x === 0, name); };
  await make('Work', 'Blue');
  await open(['Linear – Sprint 42', 'GitHub: pull request #1893 · Fix race in tab restore', 'Figma – Sidebar v3', 'Notion – Launch checklist']);
  await u.menu('.tabs .row', 'Linear – Sprint 42', 'Pin to this space');
  await u.menu('.tabs .row', 'Figma – Sidebar v3', 'Pin to this space');
  await make('Reading', 'Orange'); await open(['Long read: the quiet craft of interface sound']);
  await make('Empty', 'Green');
  await u.click('.dot[aria-label=Work]'); await u.wait(s => s.space === 'Work' && s.x === 0, 'Work'); await u.mouse('mouseMoved', 5, 700); await sleep(500);
  return { b, web, panel, u, page, open, close: async () => { await b.close(); web.close(); } };
}
