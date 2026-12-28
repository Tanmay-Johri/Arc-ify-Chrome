// Takes the pictures in docs/images: the real extension, in a throwaway browser, with made-up sites.
// The window frame around them is drawn, since Chrome's own cannot be captured in the background.
//   node tools/screenshots.mjs            take and compose
//   node tools/screenshots.mjs <folder>   keep the raw captures there, and reuse them next time
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep, ui, until } from '../tests/harness.mjs';
import { ICONS } from '../extension/icons.js';

const OUT = path.resolve(import.meta.dirname, '../docs/images'), KEEP = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

// ---- Made-up sites ----
// name: [icon, two colors]
const SITES = {
  Mail: ['mail', '#5ac8fa', '#0a6cff'], Calendar: ['calendar', '#ff7a6b', '#e8304a'], Music: ['music', '#ff6a9a', '#e0245e'],
  Notes: ['book', '#ffd84d', '#f5a300'], Chat: ['chat', '#6be37c', '#14a83b'], Photos: ['camera', '#c49bff', '#7a3ff2'],
  'Field Journal': ['globe', '#ff9e7a', '#d9486e'], Stays: ['house', '#7ad7c8', '#149286'], Trails: ['flag', '#9ddc6c', '#3d9a32'],
  'Seven days in the fjords': ['globe', '#ff9e7a', '#d9486e'], 'Where to see the lights': ['globe', '#ff9e7a', '#d9486e'],
  'Ferry timetable': ['calendar', '#74b9ff', '#2f6fe0'], 'What to pack for the cold': ['check', '#ffc067', '#f07f13'],
  Roadmap: ['chart', '#8ea2ff', '#4a55e0'], Code: ['code', '#7d8794', '#2b3138'], Designs: ['palette', '#ff9bd2', '#c43bb0'], Docs: ['book', '#79c8ff', '#1f7fe0'],
  'Fix the login page': ['code', '#7d8794', '#2b3138'], 'Launch checklist': ['check', '#7ce0a3', '#1ca05a'], 'Team lunch on Friday': ['fork', '#ffb45e', '#ee6a1c'],
  Recipes: ['fork', '#ffb45e', '#ee6a1c'], 'Shopping list': ['cart', '#7ce0a3', '#1ca05a'], 'Coffee notes': ['cup', '#d0a07a', '#84502c'], 'Slow tomato sauce': ['fork', '#ff8a70', '#dc3b2a'], 'How to feed a sourdough starter': ['flask', '#f3cf8e', '#c58a2a'],
  Portfolio: ['palette', '#ffa8c9', '#d8447e'], Fonts: ['book', '#8fd3ff', '#2a7fd6'], 'Color studies': ['spark', '#8be0c4', '#1a9a78'],
  Playlists: ['music', '#ff6a9a', '#e0245e'], Films: ['film', '#a99bff', '#5b3fe0'], Sketches: ['spark', '#ffb0e0', '#b63fd0'], 'Rainy evening mix': ['cloud', '#8fc7ff', '#3d73d8'], 'Films to watch this winter': ['film', '#a99bff', '#5b3fe0'],
  'Weather this week': ['sun', '#ffd35c', '#ff9500'], 'Gift ideas': ['gift', '#ff8f8f', '#e0344c'],
};
const appIcon = name => {
  const [icon, a, b] = SITES[name] || ['star', '#aaa', '#666'];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="32" height="32" rx="8.500" fill="url(#g)"/><style>.duo,[class*=duo]{fill:#fff;fill-opacity:.28}</style><g transform="translate(5.200 5.200) scale(1.08)" fill="none" stroke="#fff" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon][1]}</g></svg>`;
};

/** A drawn landscape: a sky, a sun, and ridges fading into mist. */
const LIGHT = {
  dusk: [['#34306e', '#8d5fa6', '#f29a8e', '#ffdcb0'], '#e3a0ad', '#1c1638', '#fff1d6', 0.5],
  fjord: [['#0d2c4f', '#3f7fa8', '#a9d3e2', '#eef6f3'], '#a5c8d6', '#0c2233', '#ffffff', 0.3],
  dawn: [['#7fa6c9', '#c9d3dc', '#f7dcc0', '#fff0dc'], '#cfc9c4', '#28454a', '#fffbef', 0.52],
  lights: [['#050b22', '#0c2a4a', '#1c7a78', '#7be0b0'], '#2a7f82', '#030816', '#bff7df', 0.8],
};
function scene(light, seed) {
  const [sky, far, near, sun, at] = LIGHT[light], W = 1600, H = 900, n = 7;
  const rnd = i => { const x = Math.sin(seed * 91.7 + i * 47.3) * 43758.5453; return x - Math.floor(x); };
  const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, t) => `rgb(${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t)).join()})`;
  let k = 0, ridges = '';
  for (let r = 0; r < n; r++) {
    const t = r / (n - 1), rough = 150 - 60 * t;
    let line = [0, 0].map(() => (rnd(++k) - 0.5) * rough);
    for (let size = rough; line.length < 257; size *= 0.52) line = line.flatMap((v, i) => (i ? [(line[i - 1] + v) / 2 + (rnd(++k) - 0.5) * size * 1.7, v] : [v]));
    const y0 = H * (0.5 + 0.46 * t);
    ridges += `<linearGradient id="r${r}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${mix(far, near, t ** 1.15)}"/><stop offset="1" stop-color="${mix(far, near, Math.max(0, t ** 1.15 - 0.2))}"/></linearGradient><path fill="url(#r${r})" d="M0 ${H}L${line.map((v, i) => `${(i / 256) * W} ${(y0 + v).toFixed(1)}`).join('L')}L${W} ${H}z"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">${sky.map((c, i) => `<stop offset="${[0, 0.28, 0.5, 0.66][i]}" stop-color="${c}"/>`).join('')}</linearGradient><radialGradient id="h">${[[0, .8], [.1, .5], [.22, .3], [.4, .14], [.6, .055], [.8, .015]].map(([o, a]) => `<stop offset="${o}" stop-color="${sun}" stop-opacity="${a}"/>`).join('')}<stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/><circle cx="${W * at}" cy="${H * 0.42}" r="560" fill="url(#h)"/><circle cx="${W * at}" cy="${H * 0.42}" r="34" fill="${sun}"/>${ridges}</svg>`;
}
const pic = (light, seed) => `data:image/svg+xml,${encodeURIComponent(scene(light, seed))}`;

const web = createServer((req, res) => {
  const name = decodeURIComponent(req.url.slice(1));
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>${name}</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(appIcon(name))}"><style>
    * { box-sizing: border-box } body { margin: 0; font: 15px/1.45 -apple-system, system-ui; background: #fff; color: #1d1d1f; letter-spacing: -.01em }
    header { height: 64vh; padding: 26px 44px; color: #fff; display: flex; flex-direction: column; background: url("${pic('dusk', 4)}") center / cover }
    nav { display: flex; gap: 28px; font-weight: 500; font-size: 14px } nav b { margin-right: auto; font-size: 17px; font-weight: 650 }
    h1 { font-size: 68px; line-height: 1; letter-spacing: -.032em; font-weight: 700; margin: 8vh 0 12px; text-align: center } header p { margin: 0; font-size: 21px; opacity: .92; text-align: center }
    main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; padding: 26px 44px } i { display: block; height: 164px; border-radius: 18px; background-size: cover; background-position: center 60%; margin-bottom: 12px }
    main b { font-weight: 600; font-size: 16px } small { display: block; color: #86868b; font-size: 14px }
  </style><header><nav><b>Field Journal</b><span>Places</span><span>Stories</span><span>Guides</span></nav><h1>The quiet north</h1><p>Seven days between the sea and the snow.</p></header>
  <main>${[['fjord', 11, 'Into the fjords', '6 min read'], ['lights', 23, 'Waiting for the lights', '4 min read'], ['dawn', 8, 'A cabin at dawn', '5 min read']].map(([l, s, t, d]) => `<div><i style='background-image:url("${pic(l, s)}")'></i><b>${t}</b><small>${d}</small></div>`).join('')}</main>`);
});
await new Promise(r => web.listen(0, '127.0.0.1', r));
const url = n => `http://127.0.0.1:${web.address().port}/${encodeURIComponent(n)}`;

// ---- Take ----
async function take(b) {
  const raw = {};
  await b.start();
  const settings = await b.send('Target.createTarget', { url: 'chrome://settings/appearance' }); await sleep(1300);
  await (await b.attach(settings.targetId)).run(() => new Promise(r => chrome.settingsPrivate.setPref('side_panel.is_right_aligned', false, '', r)));
  await b.send('Target.closeTarget', { targetId: settings.targetId });

  const u = ui(await b.openPanel()), { panel } = b;
  const say = (type, a) => panel.run(async (type, a) => {
    const r = await chrome.runtime.sendMessage({ type, windowId: (await chrome.windows.getCurrent()).id, ...a });
    if (r.error) throw new Error(r.error); return r.value;
  }, type, a);
  await panel.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const grab = async (p = panel) => (await p.cdp('Page.captureScreenshot', { format: 'png' })).data;
  const current = async () => {
    const at = await panel.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url);
    return b.attach((await b.find(t => t.type === 'page' && t.url === at)).targetId);
  };
  const link = async name => { await (await current()).run(href => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; document.body.append(a); a.click(); }, url(name)); await sleep(500); };
  const open = async name => { await panel.run(url => chrome.tabs.create({ url }), url(name)); await sleep(350); };
  const rest = async () => { await u.mouse('mouseMoved', 5, 720); await sleep(250); };
  const go = async name => { await u.click(`.dot[aria-label="${name}"]`); await sleep(950); await rest(); };

  // Visit everything once, so Chrome knows the icons of sites that are closed later.
  await panel.run(async urls => { const t = await Promise.all(urls.map(url => chrome.tabs.create({ url, active: false }))); await new Promise(r => setTimeout(r, 2500)); await chrome.tabs.remove(t.map(t => t.id)); }, Object.keys(SITES).map(url));
  for (const n of ['Mail', 'Calendar', 'Music', 'Notes', 'Chat', 'Photos']) await say('addSite', { url: url(n), title: n });
  for (const n of ['Music', 'Calendar', 'Mail']) { await u.click('.tile', n); await sleep(250); }
  await say('switch', { spaceId: 'home' }); await open('Gift ideas'); await open('Weather this week');
  await b.send('Target.closeTarget', { targetId: b.ctlTarget }); // the tests' own tab

  const theme = (colors, texture, amount, look = 'light', depth = 0.5) => ({ colors: colors.map(([h, v]) => ({ h, v })), depth, look, texture, amount });
  const space = async (id, name, icon, look, pins, start, links, loose) => {
    await say('createSpace', { id, name, icon, theme: look }); await sleep(400);
    for (const n of pins) await say('addSite', { spaceId: id, url: url(n), title: n });
    await u.click('.pins .main', start); await sleep(600);
    for (const n of links) await link(n);
    for (const n of loose) await open(n);
  };
  const dusk = theme([[45, .85], [5, .75], [300, .7]], 'grain', .45);
  await space('studio', 'Studio', 'palette', theme([[175, .7], [200, .7]], 'marble', .5, 'light', .5), ['Portfolio', 'Fonts'], 'Portfolio', [], ['Color studies']);
  await space('work', 'Work', 'briefcase', theme([[265, .75], [240, .7]], 'brushed', .3, 'dark', .55), ['Roadmap', 'Code', 'Designs', 'Docs'], 'Code', ['Fix the login page'], ['Team lunch on Friday', 'Launch checklist']);
  await space('trip', 'Travel', 'plane', dusk, ['Field Journal', 'Stays', 'Trails'], 'Field Journal', ['Seven days in the fjords', 'Where to see the lights'], ['What to pack for the cold', 'Ferry timetable']);
  await space('home1', 'Kitchen', 'cup', theme([[95, .8], [70, .8]], 'linen', .45, 'light', .4), ['Recipes', 'Shopping list', 'Coffee notes'], 'Recipes', ['Slow tomato sauce'], ['How to feed a sourdough starter']);
  await space('eve', 'Evenings', 'moon', theme([[320, .8], [285, .8], [260, .7]], 'smoke', .5, 'dark', .6), ['Playlists', 'Films', 'Sketches'], 'Playlists', [], ['Films to watch this winter', 'Rainy evening mix']);

  for (const n of ['Studio', 'Work', 'Travel', 'Kitchen', 'Evenings']) { await go(n); raw[n] = await grab(); }
  await go('Travel'); await u.click('.pins .main', 'Field Journal'); await sleep(700); await rest();
  raw.Travel = await grab(); const page = await current(); raw.page = await grab(page);

  const looks = {
    marble: theme([[250, .1]], 'marble', .8, 'light', .25), leather: theme([[50, .7], [35, .7]], 'leather', .7, 'dark', .5), clouds: theme([[235, .8], [215, .6]], 'clouds', .8, 'light', .5),
    grass: theme([[140, .8], [125, .8]], 'grass', .6, 'light', .6), knurled: theme([[260, .12]], 'knurled', .7, 'dark', .4), paper: theme([[15, .8], [350, .8]], 'crumpled', .7, 'light', .5),
  };
  for (const [k, look] of Object.entries(looks)) { await say('updateSpace', { spaceId: 'trip', name: 'Travel', icon: 'plane', theme: look }); await sleep(600); raw[`look-${k}`] = await grab(); }
  await say('updateSpace', { spaceId: 'trip', name: 'Travel', icon: 'plane', theme: dusk }); await sleep(500);
  await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await sleep(450);
  await panel.run(() => { const i = document.querySelector('#look input[type=text]'); i.setSelectionRange(9, 9); i.blur(); }); await sleep(100);
  raw.editor = await grab(); raw.editorBox = await panel.run(() => { const r = document.querySelector('#look').getBoundingClientRect(); return [r.x, r.y, r.width, r.height, innerWidth, innerHeight]; });
  await u.click('#look [value=cancel]'); await sleep(300);

  // The hover sidebar, over the page.
  await panel.run(async () => { chrome.sidePanel.close({ windowId: (await chrome.windows.getCurrent()).id }); }).catch(() => {}); await sleep(800);
  const move = x => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 300 });
  await move(600); await sleep(300); await move(1);
  const frame = await b.attach((await b.find(t => t.url.includes('panel.html#'))).targetId);
  await until(() => frame.run(() => document.querySelectorAll('.page').length > 0), 'the hover sidebar'); await move(90); await sleep(1000);
  raw.hover = await grab(page);

  // Where to click to install.
  const { targetId } = await b.send('Target.createTarget', { url: 'chrome://extensions' }), x = await b.attach(targetId); await sleep(1200);
  await x.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await x.run(() => new Promise(r => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r))); await sleep(700);
  await x.run(() => document.activeElement.blur?.()); raw.install = await grab(x);
  return raw;
}

// ---- Compose ----
const src = d => `src="data:image/png;base64,${d}"`;
const glow = (base, ...spots) => `background:${spots.map(([x, y, r, c]) => `radial-gradient(${r}% ${r * 1.3}% at ${x}% ${y}%, ${c}, transparent)`).join()}, ${base};`;
const frame = (inside, more = '') => `<div class="win" style="${more}"><div class="bar"><s style="background:#ff5f57"></s><s style="background:#febc2e"></s><s style="background:#28c840"></s><svg width="84" height="20" viewBox="0 0 84 20" fill="none" stroke="#6e6e73" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l-6 6 6 6"/><path stroke="#c7c7cc" d="M36 4l6 6-6 6"/><path d="M76 7a6.500 6.500 0 1 0 1 5M77 3v4.500h-4.500"/></svg><div class="url">fieldjournal.example</div></div><div class="in">${inside}</div></div>`;
const POINTER = '<svg class="pointer" viewBox="0 0 24 34" width="25"><path d="M2 2v25l6-5.500 4 9.500 4.500-2-4-9h8z" fill="#000" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
const CSS = `
  * { box-sizing: border-box } body { margin: 0; background: transparent; font-family: -apple-system, system-ui; -webkit-font-smoothing: antialiased }
  #s { position: relative; width: 1400px; overflow: hidden; border-radius: 28px; color: #1d1d1f } img { display: block }
  h1 { font-size: 68px; line-height: 1.04; font-weight: 700; letter-spacing: -.034em; margin: 0; text-align: center } h2 { font-size: 23px; line-height: 1.4; font-weight: 450; letter-spacing: -.015em; margin: 14px 0 0; text-align: center; opacity: .62 }
  .win { border-radius: 16px; overflow: hidden; background: #fff; box-shadow: 0 0 0 .5px #0003, 0 8px 24px #1b0f3018, 0 50px 100px -10px #1b0f3050 }
  .bar { height: 50px; display: flex; align-items: center; gap: 9px; padding: 0 18px; background: #f9f9fb; border-bottom: .5px solid #0002 } .bar s { width: 13px; height: 13px; border-radius: 50% } .bar svg { margin: 0 14px 0 16px }
  .url { flex: 1; height: 30px; border-radius: 15px; background: #ececf0; font-size: 14px; color: #55555a; display: flex; align-items: center; padding: 0 16px; letter-spacing: -.01em } .in { display: flex; position: relative }
  .card { border-radius: 22px; overflow: hidden; box-shadow: 0 0 0 .5px #0002, 0 6px 16px #0000000d, 0 30px 60px -12px #0000002e }
  .pointer { position: absolute; filter: drop-shadow(0 3px 5px #0005) }`;
function sheets(raw, size) {
  const [pw, ph] = size.panel, [gw] = size.page, k = 1180 / (pw + gw);
  const dusk = glow('#f7d9d5', [12, 10, 60, '#ffd9b0'], [90, 5, 60, '#e9b8ea'], [80, 95, 70, '#c3b6f7'], [10, 95, 60, '#ffb9b0']);
  const [ex, ey, ew, eh, iw] = raw.editorBox, z = 384 / ew;
  return {
    sidebar: `<div id="s" style="${dusk}padding:76px 0 0;height:${Math.round(50 + ph * k + 76 + 150 + 84)}px"><h1>Every tab in its place.</h1><h2>Favorites on top. This space’s sites below. Everything else under the line.</h2>
      ${frame(`<img width="${pw * k}" ${src(raw.Travel)}><div style="height:${ph * k}px;overflow:hidden"><img width="${gw * k}" ${src(raw.page)}></div>`, `width:${1180}px;margin:54px auto 0`)}</div>`,
    spaces: `<div id="s" style="background:#f5f5f7;height:${246 + Math.round(ph * 318 / pw) + 64}px;padding-top:76px"><h1>A space for everything.</h1><h2>Swipe with two fingers to move between them.</h2>
      <div style="display:flex;gap:26px;position:absolute;left:50%;top:246px;transform:translateX(-50%)">${['Studio', 'Work', 'Travel', 'Kitchen', 'Evenings'].map(n => `<img class="card" width="318" ${src(raw[n])}>`).join('')}</div></div>`,
    hover: `<div id="s" style="${glow('#dfe3fb', [10, 5, 60, '#cfe6ff'], [95, 10, 60, '#f3d3ee'], [60, 100, 70, '#b9b4f3'])}height:799px;padding-top:76px"><h1>There when you reach for it.</h1><h2>Hide the sidebar, then touch the edge of the window. It slides out, and leaves when you do.</h2>
      <div style="position:absolute;left:110px;top:262px">${frame(`<img width="1440" ${src(raw.hover)}>${POINTER.replace('class="pointer"', 'class="pointer" style="left:3px;top:246px"')}`, 'width:1440px')}</div></div>`,
    look: `<div id="s" style="background:#f5f5f7;height:${Math.round(256 + eh * z + 68)}px;padding-top:76px"><h1>Make it yours.</h1><h2>Any color. Fourteen textures, film grain, or your own picture.</h2>
      <div style="position:absolute;left:84px;top:256px;width:380px;height:${eh * z - 4}px;border-radius:26px" class="card"><img style="position:absolute;width:${iw * z}px;left:${-ex * z - 2}px;top:${-ey * z - 2}px" ${src(raw.editor)}></div>
      <div style="position:absolute;left:500px;top:256px;display:grid;grid-template-columns:repeat(3,258px);gap:22px">${['paper', 'marble', 'clouds', 'leather', 'knurled', 'grass'].map(t => `<div class="card" style="height:${(eh * z - 26) / 2}px"><img width="258" ${src(raw[`look-${t}`])}></div>`).join('')}</div></div>`,
    install: `<div id="s" style="${glow('#eef0f6', [10, 0, 60, '#dfe9ff'], [95, 100, 60, '#f4dfee'])}height:470px"><div class="win" style="position:absolute;left:80px;top:64px;width:1240px;height:520px"><img width="1240" ${src(raw.install)}></div>${[[1164, 88, 3], [215, 119, 4]].map(([x, y, n]) => `<div style="position:absolute;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border-radius:50%;background:#ff375f;color:#fff;font:650 15px/28px system-ui;text-align:center;box-shadow:0 0 0 3px #fff,0 4px 12px #ff375f66">${n}</div>`).join('')}</div>`,
  };
}

const b = await launch({ args: ['--window-size=1440,900', '--force-device-scale-factor=2', '--disable-default-apps'] });
try {
  const file = KEEP && path.join(KEEP, 'raw.json');
  const raw = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : await take(b);
  if (file) { fs.mkdirSync(KEEP, { recursive: true }); fs.writeFileSync(file, JSON.stringify(raw)); }
  const size = d => { const x = Buffer.from(d, 'base64'); return [x.readUInt32BE(16) / 2, x.readUInt32BE(20) / 2]; }; // from the PNG's header
  for (const [name, html] of Object.entries(sheets(raw, { panel: size(raw.Travel), page: size(raw.page) }))) {
    const p = await b.attach((await b.send('Target.createTarget', { url: 'about:blank' })).targetId);
    await p.cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await p.run((css, html) => { document.head.innerHTML = `<style>${css}</style>`; document.body.innerHTML = html; return Promise.all([...document.images].map(i => i.decode())); }, CSS, html);
    const height = await p.run(() => document.querySelector('#s').offsetHeight);
    const { data } = await p.cdp('Page.captureScreenshot', { format: 'webp', quality: 90, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1400, height, scale: 0.9 } });
    fs.writeFileSync(path.join(OUT, `${name}.webp`), Buffer.from(data, 'base64'));
  }
} finally { await b.close(); web.close(); web.closeAllConnections(); }
