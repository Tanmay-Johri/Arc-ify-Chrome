// Takes the pictures in docs/images: a real Chrome window with the real extension, a throwaway profile, dark
// mode and an example setup. Pinned sites are stand-ins that only carry a name and an icon, and are never on screen.
// Only the backgrounds, labels and pointer around the captures are drawn. Mac only: a window shows up on your
// screen for about a minute, and the terminal needs the Screen Recording permission. Needs cwebp's img2webp as well.
//   node tools/screenshots.mjs <folder>        take (kept in the folder, and reused next time) and compose
//   node tools/screenshots.mjs <folder> hover  only that picture
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep, ui, until } from '../tests/harness.mjs';
import { ICONS } from '../extension/icons.js';
import { compose } from './compose.mjs';

const OUT = path.resolve(import.meta.dirname, '../docs/images'), KEEP = path.resolve(process.argv[2] || 'pictures'), ONLY = process.argv[3];
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(KEEP, { recursive: true });
const W = 1400, H = 850; // of the window

// ---- Made-up sites ----
// name: [icon, two colors]
const SITES = {
  'The quiet north': ['globe', '#ff9e7a', '#d9486e'], 'Seven days in the fjords': ['globe', '#74b9ff', '#2f6fe0'], 'Where to see the lights': ['moon', '#7be0b0', '#1c7a78'], 'What to pack for the cold': ['check', '#ffc067', '#f07f13'],
};
// The setup: [name, icon, theme, sites]. Real sites are only ever shown closed.
const THEMES = {
  explore: ['bulb', { amount: .26, colors: [{ h: 118.1, v: 0 }], depth: .34, look: 'dark', texture: 'brushed' }, { ChatGPT: 'chatgpt.com/', Gemini: 'gemini.google.com/app' }],
  relax: ['cup', { amount: .3, colors: [{ h: 0, v: .554 }], depth: .2, look: 'dark', texture: 'grain' }, { Netflix: 'www.netflix.com/in/', Prime: 'www.primevideo.com/', JioHotstar: 'www.hotstar.com/in/home', 'Sony LIV': 'www.sonyliv.com/', Fancode: 'www.fancode.com/' }],
  learn: ['book', { amount: .25, colors: [{ h: 199.2, v: 0 }], depth: .31, look: 'dark', texture: 'crumpled' }, { ShotDeck: 'shotdeck.com/', 'Serious Eats': 'www.seriouseats.com/', Goodreads: 'www.goodreads.com/', IMDb: 'www.imdb.com/', Letterboxd: 'letterboxd.com/' }],
  work: ['briefcase', { amount: .28, colors: [{ h: 244.7, v: .467 }], depth: .17, look: 'dark', texture: 'linen' }, { Docs: 'docs.google.com/document/u/0/', Slides: 'docs.google.com/presentation/u/0/', Sheets: 'docs.google.com/spreadsheets/u/0/', Drive: 'drive.google.com/drive/u/0/home', Colab: 'colab.research.google.com/' }],
};
const FAVORITES = { 'YouTube Music': 'music.youtube.com/', YouTube: 'www.youtube.com/', Gmail: 'mail.google.com/mail/u/0/' };
const REAL = Object.assign({}, FAVORITES, ...Object.values(THEMES).map(t => t[2]));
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


// What the pages show: [headline, line below it, a landscape or two colors, three cards of icon, title and note]
const PAGES = {
  'The quiet north': ['The quiet north', 'Seven days between the sea and the snow.', 'dusk', [['fjord', 11, 'Into the fjords', '6 min read'], ['lights', 23, 'Waiting for the lights', '4 min read'], ['dawn', 8, 'A cabin at dawn', '5 min read']]],
};
const slug = n => n.toLowerCase().replace(/[^a-z]+/g, '');
const url = n => (REAL[n] ? `https://${REAL[n]}` : `https://${slug(n)}.example/`);
const key = path.join(KEEP, 'key.pem'), cert = path.join(KEEP, 'cert.pem');
if (!fs.existsSync(key)) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '3650', '-subj', '/CN=pictures.example'], { stdio: 'ignore' });
const spki = execFileSync('/bin/sh', ['-c', `openssl x509 -in "${cert}" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64`]).toString().trim();
const web = createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
  const real = Object.keys(REAL).find(n => `${req.headers.host}${req.url}`.startsWith(REAL[n])), name = real || Object.keys(SITES).find(n => slug(n) === req.headers.host.split('.')[0]) || 'The quiet north';
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const file = real && path.join(KEEP, 'icons', `${slug(real)}.png`); // its own icon, if you have put it there
  const icon = file && fs.existsSync(file) ? `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` : `data:image/svg+xml,${encodeURIComponent(appIcon(name))}`;
  if (real) return res.end(`<!doctype html><title>${name}</title><link rel="icon" href="${icon}">`);
  const [title, line, look, cards] = PAGES['The quiet north'];
  res.end(`<!doctype html><title>${name}</title><link rel="icon" href="${icon}"><style>
    * { box-sizing: border-box } body { margin: 0; font: 15px/1.45 -apple-system, system-ui; background: #111113; color: #f5f5f7; letter-spacing: -.01em }
    header { height: 66vh; padding: 26px 44px; color: #fff; display: flex; flex-direction: column }
    nav { display: flex; gap: 28px; font-weight: 500; font-size: 14px } nav b { margin-right: auto; font-size: 17px; font-weight: 650 }
    h1 { font-size: 68px; line-height: 1; letter-spacing: -.032em; font-weight: 700; margin: 9vh 0 12px; text-align: center } header p { margin: 0; font-size: 21px; opacity: .92; text-align: center }
    main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; padding: 26px 44px } i { height: 158px; border-radius: 18px; margin-bottom: 12px; display: grid; place-items: center }
    main b { font-weight: 600; font-size: 16px } small { display: block; color: #86868b; font-size: 14px }
  </style><header style='background:url("${pic(look, 4)}") center / cover'><nav><b>Field Journal</b><span>New</span><span>Saved</span><span>About</span></nav><h1>${title}</h1><p>${line}</p></header>
  <main>${cards.map(([l, n, t, d]) => `<div><i style='background:url("${pic(l, n)}") center 60% / cover'></i><b>${t}</b><small>${d}</small></div>`).join('')}</main>`);
});
await new Promise(r => web.listen(0, '127.0.0.1', r));

// ---- Take ----
/** Pictures of our window alone, by its number, so nothing else on the screen can get into them. */
function camera(pid) {
  const swift = `import CoreGraphics\nimport Foundation\nfor w in CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as! [[String: Any]] where w[kCGWindowOwnerPID as String] as? Int == ${pid} { let b = w[kCGWindowBounds as String] as! [String: Any]; print(w[kCGWindowNumber as String]!, b["Width"]!, b["Height"]!) }`;
  fs.writeFileSync(path.join(KEEP, 'windows.swift'), swift);
  const id = execFileSync('swift', [path.join(KEEP, 'windows.swift')]).toString().split('\n').map(l => l.split(' ')).find(([, w, h]) => +w === W && Math.abs(h - H) < 60)?.[0];
  if (!id) throw new Error('Could not find the window.');
  return name => { const f = path.join(KEEP, `${name}.png`); execFileSync('screencapture', ['-x', '-o', `-l${id}`, f]); return f; };
}

async function take(b) {
  const began = Date.now(), at = {}; // where things are in the window
  await b.start();
  const tab = async (u, wait = 1500) => { const t = await b.send('Target.createTarget', { url: u }); await sleep(wait); const p = await b.attach(t.targetId); p.close = () => b.send('Target.closeTarget', { targetId: t.targetId }); p.id = t.targetId; return p; };
  const ext = await tab('chrome://extensions');
  await ext.run(id => new Promise(r => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)).then(() => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, pinnedToToolbar: true })), b.id); await ext.close();

  const u = ui(await b.openPanel()), { panel } = b;
  const say = (type, a) => panel.run(async (type, a) => {
    const r = await chrome.runtime.sendMessage({ type, windowId: (await chrome.windows.getCurrent()).id, ...a });
    if (r.error) throw new Error(r.error); return r.value;
  }, type, a);
  const current = async () => {
    const at = await panel.run(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url);
    return b.attach((await b.find(t => t.type === 'page' && t.url === at)).targetId);
  };
  const link = async name => { await (await current()).run(href => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; document.body.append(a); a.click(); }, url(name)); await sleep(500); };
  const open = async name => { await panel.run(url => chrome.tabs.create({ url }), url(name)); await sleep(350); };
  const rest = async () => { await u.mouse('mouseMoved', 5, 700); await sleep(200); };
  const go = async name => { await u.click(`.dot[aria-label="${name}"]`); await sleep(1000); await rest(); };

  // Visit everything once, so Chrome knows the icons of sites that are closed.
  await panel.run(async urls => {
    const ids = []; for (const url of urls) ids.push((await chrome.tabs.create({ url, active: false })).id);
    for (let i = 0; i < 60 && (await Promise.all(ids.map(id => chrome.tabs.get(id)))).some(t => !t.favIconUrl); i++) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 1500)); await chrome.tabs.remove(ids);
  }, [...Object.keys(REAL), ...Object.keys(SITES)].map(url));
  for (const n in FAVORITES) await say('addSite', { url: url(n), title: n });
  for (const [name, [icon, theme, sites]] of Object.entries(THEMES)) {
    await say('createSpace', { id: name, name, icon, theme }); await sleep(400);
    for (const n in sites) await say('addSite', { spaceId: name, url: url(n), title: n });
  }
  await b.send('Target.closeTarget', { targetId: b.ctlTarget }); // the tests' own tab
  await panel.run(() => { setTimeout(() => location.reload(), 50); }); await sleep(2500); // it had asked for the icons before Chrome knew them

  const shoot = camera(b.pid), names = Object.keys(THEMES);
  const size = p => p.run(() => [innerWidth, innerHeight]);
  const theme = (colors, texture, amount, look = 'dark', depth = 0.5) => ({ colors: colors.map(([h, v]) => ({ h, v })), depth, look, texture, amount });
  const looks = {
    leather: theme([[50, .7], [35, .7]], 'leather', .6, 'dark', .4), marble: theme([[250, .1]], 'marble', .7, 'dark', .3), clouds: theme([[235, .8], [265, .6]], 'clouds', .6, 'dark', .45),
    grass: theme([[140, .8], [125, .8]], 'grass', .5, 'dark', .4), knurled: theme([[260, .12]], 'knurled', .6, 'dark', .4), smoke: theme([[320, .8], [285, .8], [260, .7]], 'smoke', .5, 'dark', .5),
  };
  await go('relax');
  for (const [k, look] of Object.entries(looks)) { await say('updateSpace', { spaceId: 'relax', name: 'relax', icon: 'cup', theme: look }); await sleep(600); shoot(`look-${k}`); }
  await say('updateSpace', { spaceId: 'relax', name: 'relax', icon: 'cup', theme: THEMES.relax[1] }); await sleep(500);
  await u.click('.title .more'); await u.click('#menu button', 'Edit name and look…'); await sleep(450);
  await panel.run(() => document.activeElement.blur()); await sleep(150); shoot('editor');
  at.editor = await panel.run(() => { const r = document.querySelector('#look').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  await u.click('#look [value=cancel]'); await sleep(300);

  await sleep(Math.max(0, 50000 - (Date.now() - began))); // until then Chrome's toolbar has a large "Sign in to Chrome?" button
  await panel.run(() => { setTimeout(() => location.reload(), 50); }); await sleep(3000);
  for (const n of names) { await go(n); shoot(`empty-${n}`); }
  at.panel = await size(panel);

  // Swipes from the first space to the last, by real touches. The fingers stay down between the pictures, and the sidebar waits for them.
  await go(names[0]); let n = 0; const two = () => String(n++).padStart(2, '0'); shoot(`swipe-${two()}`);
  for (let k = 1; k < names.length; k++) {
    const f = u.fingers(350, 430); await f.down();
    for (let i = 0; i < 15; i++) { await f.move([12, 16, 22, 26, 28, 30, 30, 30, 28, 26, 24, 20, 16, 12, 8][i], 32); shoot(`swipe-${two()}`); }
    await f.up(); await sleep(1100); await rest(); shoot(`swipe-${two()}`);
  }

  // With pages open.
  await go('learn'); for (const n of ['What to pack for the cold', 'Seven days in the fjords', 'Where to see the lights', 'The quiet north']) await open(n);
  await sleep(700); await rest(); shoot('open'); at.page = await size(await current());
  at.rows = await panel.run(() => Object.fromEntries([['tiles', '#tiles'], ['name', '.page:not([inert]) .title'], ['pins', '.page:not([inert]) .pins'], ['line', '.page:not([inert]) .split'], ['add', '.page:not([inert]) .row.new'], ['tabs', '.page:not([inert]) .tabs .row:last-child'], ['dots', '#dots'], ['plus', '#add']].map(([k, s]) => { const r = document.querySelector(s).getBoundingClientRect(); return [k, [r.x, r.y, r.width, r.height]]; })));

  // The button in the toolbar.
  const page = await current(), here = await page.run(() => location.href);
  const press = async () => b.send('Extensions.triggerAction', { id: b.id, targetId: (await b.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.find(t => t.url === here).targetId });
  shoot('toggle-0'); await press(); await sleep(1300); shoot('toggle-1'); at.wide = await size(page);

  // The hover sidebar. Slowed down, or a slide of a fifth of a second would be over between two pictures.
  const move = x => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 330 });
  await move(600); await move(1); const out = await b.attach((await b.find(t => t.url.includes('panel.html#'))).targetId);
  await until(() => out.run(() => document.querySelectorAll('.page').length > 0), 'the hover sidebar'); await sleep(1200); await move(700); await sleep(1200);
  await page.cdp('Animation.enable'); await page.cdp('Animation.setPlaybackRate', { playbackRate: 0.05 });
  shoot('hover-00'); await move(1); await sleep(250); for (let i = 1; i < 19; i++) { shoot(`hover-${String(i).padStart(2, '0')}`); await sleep(60); }
  await page.cdp('Animation.setPlaybackRate', { playbackRate: 1 }); await sleep(600); shoot('hover-19'); at.peek = await size(out); await move(700); await sleep(900);

  // Chrome's own pages, for the guide. `spot` finds a row by its words, wherever it is in the page.
  const spot = (p, words, sel) => p.run((words, sel) => {
    const all = []; const walk = n => { if (n.shadowRoot) walk(n.shadowRoot); for (const c of n.children || []) { all.push(c); walk(c); } }; walk(document.documentElement);
    const n = all.filter(n => (!sel || n.matches(sel)) && n.getClientRects().length && (n.innerText || n.label || '').trim().startsWith(words)).at(-1); if (!n) return null;
    const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
  }, words, sel);
  const settings = await tab('chrome://settings/appearance', 2000);
  await settings.run(() => { const walk = n => { if (n.nodeType === 1 && /^Tab position/.test((n.innerText || '').trim()) && n.offsetHeight < 80 && n.offsetHeight) return n; for (const c of [...(n.shadowRoot?.childNodes || []), ...n.childNodes]) { const f = c.nodeType === 1 && walk(c); if (f) return f; } }; walk(document.body)?.scrollIntoView({ block: 'start' }); document.activeElement?.blur?.(); }); await sleep(700);
  shoot('settings'); at.settings = { size: await size(settings) }; for (const [k, w] of Object.entries({ tabs: 'Tab position', expand: 'Auto-expand', side: 'Side panel position', google: 'Google Search', panels: 'Chrome panels' })) at.settings[k] = await spot(settings, w);
  await settings.close();
  const ext2 = await tab('chrome://extensions', 1800); await ext2.run(() => document.activeElement.blur?.()); shoot('install'); at.install = { size: await size(ext2), dev: await spot(ext2, 'Developer mode'), load: await spot(ext2, 'Load unpacked') }; await ext2.close();
  const more = await tab(`chrome://extensions/?id=${b.id}`, 1800); 
  await more.run(() => { const walk = n => { if (n.nodeType === 1 && (n.innerText || '').trim() === 'Pin to toolbar') return n; for (const c of [...(n.shadowRoot?.childNodes || []), ...n.childNodes]) { const f = c.nodeType === 1 && walk(c); if (f) return f; } }; walk(document.body)?.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); }); await sleep(600);
  at.pin = { size: await size(more), pin: await spot(more, 'Pin to toolbar') }; shoot('pin'); await more.close();
  return at;
}

if (!fs.existsSync(path.join(KEEP, 'at.json'))) {
const b = await launch({ headed: true, args: [`--window-size=${W},${H}`, '--window-position=40,50', '--disable-default-apps', '--test-type', `--host-resolver-rules=${['*.example', ...new Set(Object.values(REAL).map(u => u.split('/')[0]))].map(h => `MAP ${h}:443 127.0.0.1:${web.address().port}`).join()}`, `--ignore-certificate-errors-spki-list=${spki}`],
  prefs: { side_panel: { is_right_aligned: false }, browser: { theme: { color_scheme: 2, color_scheme2: 2 } }, vertical_tabs: { enabled: true, enabled_first_time: true, collapsed_state: true, expand_on_hover: false, uncollapsed_width: 240 } } });
try {
  const at = await take(b); fs.writeFileSync(path.join(KEEP, 'at.json'), JSON.stringify(at));
} finally { await b.close(); }
}
web.close(); web.closeAllConnections();
await compose(KEEP, OUT, ONLY);

