// Takes the pictures in docs/images: the real extension, in a throwaway browser, with made-up sites.
//   node tools/screenshots.mjs
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep, ui, until } from '../tests/harness.mjs';

const OUT = path.resolve(import.meta.dirname, '../docs/images');
fs.mkdirSync(OUT, { recursive: true });

const COLOR = {
  Mail: '#e5484d', Calendar: '#2563eb', Music: '#db2777', Notes: '#eab308', Chat: '#16a34a', Photos: '#7c3aed',
  'Recipe box': '#ea580c', 'Print library': '#0d9488', Moodboard: '#be185d', Roadmap: '#4f46e5', Code: '#1f2937', Docs: '#0284c7', Designs: '#9333ea',
};
const color = n => COLOR[n] || `hsl(${[...n].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7) % 360 + 360} 55% 45%)`;
const art = (a, b) => `linear-gradient(135deg, hsl(${a} 60% 78%), hsl(${b} 55% 62%))`;
const web = createServer((req, res) => {
  const name = decodeURIComponent(req.url.slice(1));
  const icon = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${color(name)}"/><text x="16" y="23" font-size="20" font-family="system-ui" font-weight="700" text-anchor="middle" fill="white">${name[0]}</text></svg>`);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>${name}</title><link rel="icon" href="data:image/svg+xml,${icon}"><style>
    body { margin: 0; font: 15px/1.5 system-ui; background: #fbfaf8; color: #24211e } header { display: flex; gap: 26px; align-items: center; padding: 22px 44px; color: #77706a }
    b { color: #24211e; font-size: 19px; margin-right: auto } h1 { font: 600 40px/1.15 ui-serif, Georgia, serif; margin: 22px 44px 26px; max-width: 13em; letter-spacing: -.01em }
    main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 0 44px } i { display: block; height: 178px; border-radius: 14px; margin-bottom: 10px } p { margin: 0 0 8px } small { color: #8b847d; display: block }
  </style><header><b>${name}</b><span>Browse</span><span>Saved</span><span>About</span></header><h1>Things worth making this winter</h1>
  <main>${[['Paper lantern', 24, 50], ['Desk organizer', 200, 170], ['Folding stool', 330, 20], ['Plant shelf', 130, 95], ['Reading lamp', 45, 350], ['Tea tray', 260, 210]].map(([t, a, b]) => `<div><i style="background:${art(a, b)}"></i><p>${t}<small>A weekend project</small></p></div>`).join('')}</main>`);
});
await new Promise(r => web.listen(0, '127.0.0.1', r));
const url = n => `http://127.0.0.1:${web.address().port}/${encodeURIComponent(n)}`;

const b = await launch({ args: ['--window-size=1300,800', '--force-device-scale-factor=2'] });
try {
  await b.start();
  // The sidebar on the left, as most people will want it.
  const settings = await b.send('Target.createTarget', { url: 'chrome://settings/appearance' }); await sleep(1500);
  await (await b.attach(settings.targetId)).run(() => new Promise(r => chrome.settingsPrivate.setPref('side_panel.is_right_aligned', false, '', r)));
  await b.send('Target.closeTarget', { targetId: settings.targetId });

  const u = ui(await b.openPanel()), { panel } = b, ctl = panel;
  await b.send('Target.createTarget', { url: url('Weather this week') }); await sleep(500);
  await b.send('Target.closeTarget', { targetId: b.ctlTarget }); // the tests' own tab
  const say = (type, a) => ctl.run(async (type, a) => {
    const r = await chrome.runtime.sendMessage({ type, windowId: (await chrome.windows.getCurrent()).id, ...a });
    if (r.error) throw new Error(r.error); return r.value;
  }, type, a);
  const light = on => panel.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'light' : 'dark' }] });
  const save = (name, data) => fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  const grab = async (p = panel) => (await p.cdp('Page.captureScreenshot', { format: 'png' })).data;
  const current = async () => {
    const at = await ctl.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url);
    return b.attach((await b.find(t => t.type === 'page' && t.url === at)).targetId);
  };
  const link = async name => { // open a link from the page on screen, in a new tab
    await (await current()).run(href => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; document.body.append(a); a.click(); }, url(name)); await sleep(700);
  };
  const open = async name => { await ctl.run(url => chrome.tabs.create({ url }), url(name)); await sleep(500); };
  const go = async name => { await u.click(`.dot[aria-label="${name}"]`); await sleep(1100); await u.mouse('mouseMoved', 5, 690); await sleep(250); };

  await light(true);
  for (const n of ['Mail', 'Calendar', 'Music', 'Notes', 'Chat', 'Photos']) await say('addSite', { url: url(n), title: n });
  const space = async (id, name, colors, texture, icon, more = {}) => { await say('createSpace', { id, name, theme: { colors: colors.map(([h, v]) => ({ h, v })), depth: .55, look: 'light', texture, amount: .5, ...more }, icon }); await sleep(500); };
  for (const n of ['Photos', 'Chat', 'Notes', 'Music', 'Calendar', 'Mail']) { await u.click('.tile', n); await sleep(250); }
  await say('switch', { spaceId: 'home' }); await open('Flight to Lisbon');
  await space('work', 'Work', [[265, .8], [230, .8]], 'brushed', 'briefcase', { look: 'dark' });
  for (const n of ['Roadmap', 'Code', 'Designs', 'Docs']) await say('addSite', { spaceId: 'work', url: url(n), title: n });
  await u.click('.pins .main', 'Code'); await sleep(700); await link('Fix the login page'); await open('Release checklist');
  await space('garden', 'Garden', [[140, .8], [110, .8]], 'grass', 'leaf');
  for (const n of ['Seed calendar', 'Plant care']) await say('addSite', { spaceId: 'garden', url: url(n), title: n });
  await u.click('.pins .main', 'Plant care'); await sleep(600); await open('When to prune roses');
  await space('make', 'Making things', [[30, .9], [345, .8], [290, .7]], 'paper', 'palette');
  for (const n of ['Print library', 'Moodboard', 'Recipe box']) await say('addSite', { spaceId: 'make', url: url(n), title: n });
  await u.click('.pins .main', 'Print library'); await sleep(700); await link('Low-poly fox'); await link('Cable clip, version 2');
  await open('Best settings for matte filament'); await u.click('.tile', 'Mail'); await sleep(600); await go('Making things');
  await u.click('.pins .main', 'Print library'); await sleep(900); await u.mouse('mouseMoved', 5, 690); await sleep(300);

  // Side by side, on a plain sheet. Put together at the end, in a tab of its own.
  const sheets = [], sheet = (...a) => sheets.push(a);
  const draw = async (name, css, body, width) => {
    const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' }); const p = await b.attach(targetId);
    await p.run((css, body) => { document.head.innerHTML = `<style>body{margin:0}#s{display:inline-flex;padding:36px 40px 44px;background:#ebe8e3}img{display:block}${css}</style>`; document.body.innerHTML = `<div id="s">${body}</div>`; return Promise.all([...document.images].map(i => i.decode())); }, css, body);
    const clip = await p.run(() => { const r = document.querySelector('#s').getBoundingClientRect(); return { x: 0, y: 0, width: r.width, height: r.height }; });
    save(name, (await p.cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...clip, scale: width / clip.width / 2 } })).data);
    await b.send('Target.closeTarget', { targetId });
  };
  const img = (data, h) => `<img height="${h}" src="data:image/png;base64,${data}">`;
  const H = await panel.run(() => innerHeight), shadow = 'box-shadow:0 1px 2px #0002,0 14px 40px #0003;';
  sheet('sidebar', `#w{display:flex;border-radius:14px;overflow:hidden;${shadow}}`, `<div id="w">${img(await grab(), H)}${img(await grab(await current()), H)}</div>`, 2200);

  const all = [];
  for (const n of ['Unspaced', 'Work', 'Garden', 'Making things']) { await go(n); all.push(await grab()); }
  sheet('spaces', `#s{gap:22px}img{border-radius:14px;${shadow}}`, all.map(d => img(d, H)).join(''), 2200);

  await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await sleep(500); const look = await grab();
  await u.click('#look .pick'); await sleep(400); const icons = await grab(); await u.click('#look [value=cancel]'); await sleep(300);
  sheet('look', `#s{gap:22px}img{border-radius:14px;${shadow}}`, [look, icons].map(d => img(d, H)).join(''), 1300);

  // The hover sidebar, over the page.
  const p = await current(), move = x => p.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 300 });
  await panel.run(async () => { chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id }); }).catch(() => {}); await sleep(900);
  await move(600); await sleep(300); await move(1);
  const frame = await b.attach((await b.find(t => t.url.includes('panel.html#'))).targetId);
  await until(() => frame.run(() => document.querySelectorAll('.page').length > 0), 'the hover sidebar'); await move(90); await sleep(1200);
  sheet('hover', `img{border-radius:14px;${shadow}}`, img(await grab(p), 640), 2200);

  // Where to click to install.
  const { targetId } = await b.send('Target.createTarget', { url: 'chrome://extensions' }); const x = await b.attach(targetId); await sleep(1500);
  await x.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await x.run(() => new Promise(r => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r))); await sleep(900);
  sheet('install', `div div{border-radius:14px;overflow:hidden;height:372px;${shadow}}`, `<div>${img(await grab(x), 640)}</div>`, 2000);
  for (const s of sheets) await draw(...s);
} finally { await b.close(); web.close(); web.closeAllConnections(); }
