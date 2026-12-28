// Smoothness: frame times during swipes, and how fast clicks are reflected.
import { demo } from './demo.mjs';
import { sleep } from './harness.mjs';
const many = Number(process.argv[2] || 40);
const d = await demo();
try {
  await d.b.ctl.run(async (n, base) => {
    const w = (await chrome.windows.getCurrent()).id; const [g] = await chrome.tabGroups.query({ title: 'Work' });
    const ids = []; for (let i = 0; i < n; i++) ids.push((await chrome.tabs.create({ windowId: w, active: false, url: `${base}bulk-${i}` })).id);
    await chrome.tabs.group({ groupId: g.id, tabIds: ids });
  }, many, d.web.url(''));
  if (process.argv[3]) await d.panel.run(async texture => { // node tests/perf.mjs 40 brick
    const w = (await chrome.windows.getCurrent()).id; const { spaces } = await chrome.storage.local.get('spaces');
    for (const s of spaces.slice(1)) await chrome.runtime.sendMessage({ type: 'updateSpace', windowId: w, spaceId: s.id, theme: { colors: [{ h: 40, v: 0.7 }], depth: 0.5, look: 'light', texture, amount: 0.8 } });
  }, process.argv[3]);
  await sleep(3500);
  await d.panel.run(() => {
    window.frames = []; window.longs = []; let last = performance.now();
    const f = t => { frames.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f);
    new PerformanceObserver(l => longs.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ type: 'longtask' });
  });
  await d.panel.run(() => { frames.length = longs.length = 0; });
  await sleep(2700); // the same stretch of time doing nothing, for comparison
  const idle = await d.panel.run(() => { const n = frames.filter(x => x > 20).length; frames.length = longs.length = 0; return n; });
  for (const dir of [1, -1, -1, 1]) await d.u.swipe(dir);
  const r = await d.panel.run(() => ({ frames: frames.length, over20ms: frames.filter(x => x > 20).length, worst: Math.round(Math.max(...frames)), longTasks: longs }));
  const lat = [];
  for (const n of ['GitHub: pull request #1893 · Fix race in tab restore', 'Notion – Launch checklist', 'GitHub: pull request #1893 · Fix race in tab restore']) {
    lat.push(await d.panel.run(async name => {
      const row = [...document.querySelectorAll('.page:not([inert]) .tabs .row')].find(r => r.querySelector('.label').textContent === name);
      const t = performance.now(); row.querySelector('.main').click();
      while (!row.classList.contains('active')) { await new Promise(requestAnimationFrame); if (performance.now() - t > 3000) return -1; }
      return Math.round(performance.now() - t);
    }, n));
    await sleep(300);
  }
  const state = await d.panel.run(async () => { const w = (await chrome.windows.getCurrent()).id; const t = performance.now(); for (let i = 0; i < 10; i++) await chrome.runtime.sendMessage({ type: 'state', windowId: w }); return Math.round((performance.now() - t) / 10); });
  console.log(JSON.stringify({ tabs: many, idleOver20ms: idle, swipe: r, clickToHighlightMs: lat, stateMs: state }));
} finally { await d.close(); }
process.exit();
