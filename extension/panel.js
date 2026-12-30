import { HOME, toUrl, siteName, isBlankUrl } from './lib.js';
import { ICONS, TABS_ICON, guessIcon } from './icons.js';
import { landing, snap, give, pullFor, FULL } from './swipe.js';
import { MAX_COLORS, TEXTURES, cleanTheme, freshHue, dotColor, ringColor, backdrop, texture, textureName, isLoud } from './theme.js';

const $ = s => document.querySelector(s);
const root = document.documentElement;
let saved = {}; // small things kept between openings; a page may forbid its frames to keep any
try { saved = localStorage; } catch { /* do without */ }
const track = $('#track');

const night = matchMedia('(prefers-color-scheme: dark)');
// In a page that is still hidden, Chrome says "light" whatever the computer
// uses, and corrects itself once the page shows: a flash. So the page tells us.
let dusk = window.top === window ? night.matches : location.hash.split('|')[2] === 'dark';
const isDark = t => (t.look === 'auto' ? dusk : t.look === 'dark');

const symbol = (name, art) => `<symbol id="i-s-${name}" viewBox="0 0 20 20">${art}</symbol>`;
$('#art').innerHTML = symbol('tabs', TABS_ICON) + Object.entries(ICONS).map(([k, [, art]]) => symbol(k, art)).join('');
const spaceIcon = name => icon(`s-${name}`);

let windowId;
const inPage = window.top !== window; // see edge.js
let state = null;
let index = 0;       // the space on screen
let held = 0;        // changes shown already but not yet confirmed by Chrome
let epoch = 0;       // bumped by each such change, so older snapshots are ignored
let drag = null;     // what is being dragged
let lastShown = '';  // the space and tab last scrolled into view
const openFolders = new Set(JSON.parse(saved.openFolders || '[]'));
const closedPins = new Set(JSON.parse(saved.closedPins || '[]')); // pins whose nested tabs are tucked away

// ---------- talking to the background worker ----------

async function call(type, args = {}) {
  const msg = { type, windowId, ...args };
  let r;
  try { r = await chrome.runtime.sendMessage(msg); } catch (e) {
    if (type !== 'state' && type !== 'switch') throw e;
    r = await chrome.runtime.sendMessage(msg); // Chrome stopped the worker mid-request; safe to repeat
  }
  if (r?.error) { toast(r.error); throw new Error(r.error); }
  return r?.value;
}

/** Do something, optionally showing the outcome first, and hold back stale updates until it is done. */
/** Have the sidebar of another page drawn before we go there. */
let warm = {}; // the one already asked for
function prepare(tabId, spaceId) {
  if (warm.tabId !== tabId || performance.now() - warm.at > 2500) warm = { tabId, at: performance.now(), done: chrome.runtime.sendMessage({ type: 'prepare', tabId, spaceId }).catch(() => {}) };
  return warm.done;
}
/** Open a saved site. In a page, load it out of sight first: going there at once would show a blank page without the sidebar. */
const openSaved = (type, args, preview) => (inPage
  ? perform(async () => {
    const id = await call(type, { ...args, behind: true });
    if (!id) return;
    await prepare(id, state.current);
    await chrome.tabs.update(id, { active: true });
  }, preview)
  : act(type, args, preview));

async function perform(work, preview) {
  held++;
  epoch++;
  const was = state?.active?.id;
  if (preview && state) { preview(state); render(); }
  const to = state?.active?.id;
  if (inPage && to > 0 && to !== was) { // each page has its own copy of this sidebar: let the next one draw itself first
    const go = work, at = state.current;
    work = async () => { await prepare(to, at); return go(); };
  }
  // Never wait forever: a page asking "Leave site?" can keep Chrome from answering.
  const limit = new Promise(r => setTimeout(r, 5000));
  try { return await Promise.race([work(), limit]); } catch { /* call() already said why */ } finally { held--; refresh(); }
}
const act = (type, args, preview) => perform(() => call(type, args), preview);

let timer, busy = false, again = false;
const soon = () => { timer ??= setTimeout(() => { timer = undefined; refresh(); }, 12); };
let later;
const lookAgain = ms => { clearTimeout(later); later = setTimeout(soon, ms); };
async function refresh() {
  if (held || drag || moving || (inPage && document.hidden)) return; // each of these refreshes when it ends
  if (busy) { again = true; return; }
  busy = true;
  const at = epoch;
  try {
    const next = await call('state');
    if (at !== epoch) again = true;
    else if (next && !drag && !moving) { state = next; render(); remember(); if (next.again) lookAgain(next.again + 20); }
  } catch { /* already shown */ }
  busy = false;
  if (again) { again = false; soon(); }
}

// ---------- rendering ----------

function el(tag, cls, props = {}) {
  const n = Object.assign(document.createElement(tag), props);
  if (cls) n.className = cls;
  return n;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}
const setIcon = (svg, name) => {
  const use = svg.querySelector('use');
  if (use.getAttribute('href') !== `#i-${name}`) use.setAttribute('href', `#i-${name}`);
};
const favicon = (url, v = '') => `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32${v && `&v=${v}`}`;
const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
/** Show a page's icon. `saved`: {title, ours} of a link that is not open. `v` changes when the page sets a new one; swap only once it has loaded. */
function setSrc(img, url, v = '', saved = null) {
  const s = favicon(url, v);
  if (img.want === s) return;
  const first = !img.want;
  img.want = s;
  if (saved && known.has(url)) img.src = letter(saved.title, url);
  else if (first) img.src = s; else swap(img, s, s);
  if (saved) checkIcon(img, url, s, saved);
  // Chrome may store the icon slightly after announcing it, so look once more.
  if (v) setTimeout(() => { if (img.want === s && img.isConnected) swap(img, `${s}b`, s); }, 1000);
}

// Chrome has no icon for a site you have never opened, and shows the same globe
// for all of them. Use the site's own icon instead, or its first letter.
const known = new Set(JSON.parse(saved.noIcon || '[]')); // addresses without an icon
const bytes = async u => String(new Uint8Array(await (await fetch(u)).arrayBuffer()));
let globe;
async function checkIcon(img, url, want, { title, ours }) {
  const none = await Promise.all([bytes(want), globe ??= bytes(favicon('https://no-such-site.invalid/'))]).then(([a, b]) => a === b, () => false);
  if (none !== known.has(url)) {
    if (none) known.add(url); else known.delete(url);
    saved.noIcon = JSON.stringify([...known].slice(-300));
  }
  if (img.want !== want) return;
  if (!none) { if (img.src.startsWith('data:')) img.src = want; return; }
  img.src = letter(title, url);
  if (!ours || !/^https?:/.test(url)) return; // do not contact every site on the bookmarks bar
  const own = new Image();
  own.onload = () => { if (img.want === want && own.naturalWidth >= 16) img.src = own.src; };
  own.src = new URL('/favicon.ico', url).href;
}
function letter(title, url) {
  const name = `${title} ${siteName(url)}`;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  const a = (name.match(/[\p{L}\p{N}]/u)?.[0] || '•').toUpperCase();
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="oklch(.58 .13 ${h})"/><text x="16" y="22.5" font-family="system-ui,sans-serif" font-size="18" font-weight="700" text-anchor="middle" fill="#fff">${a}</text></svg>`)}`;
}
function swap(img, src, want) {
  const next = new Image();
  next.onload = () => { if (img.want === want) img.src = src; };
  next.src = src;
}
const setTitle = (n, t) => { if (n.title !== t) n.title = t; };

/** Keep existing nodes by key so hover, focus and icons do not flicker. */
function reconcile(parent, items, key, make, update, leave = n => n.remove()) {
  const old = new Map([...parent.children].filter(n => !n.ghost).map(n => [n.dataset.key, n]));
  const keep = new Set(items.map(key));
  for (const [k, n] of old) if (!keep.has(k)) { leave(n); old.delete(k); }
  items.forEach((item, i) => {
    const k = key(item);
    let n = old.get(k);
    if (!n) { n = make(item); n.dataset.key = k; }
    n.item = item;
    update(n, item);
    if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] || null);
  });
}

/**
 * Bookmark tree -> visible rows, each pin followed by the tabs nested under it.
 * What is tucked away is counted, and the tab on screen always shows.
 */
const openIn = (n, space) => (n.children ? n.children.reduce((sum, c) => sum + openIn(c, space), 0) : (space.open[n.id] ? 1 : 0) + (space.kids[n.id]?.length || 0));
function flatten(nodes, space, depth = 0, closed = false, all = false) {
  const out = [];
  const onScreen = t => t && (t.active || t.id === space.last);
  for (const n of nodes) {
    const tab = space.open[n.id];
    const kids = space.kids[n.id] || [];
    if (n.children) {
      const isOpen = all || openFolders.has(n.id);
      if (!closed) out.push({ kind: 'folder', key: `p${n.id}`, id: n.id, title: n.title || 'Folder', depth, isOpen, node: n, count: isOpen ? 0 : openIn(n, space) });
      out.push(...flatten(n.children, space, closed ? depth : depth + 1, closed || !isOpen, all));
    } else if (!closed || [tab, ...kids].some(onScreen)) {
      const tucked = closed || closedPins.has(n.id);
      out.push({ kind: 'pin', key: `p${n.id}`, id: n.id, title: n.title || siteName(n.url), url: n.url, depth, tab, node: n, kids: closed ? 0 : kids.length, tucked, ours: space.id !== HOME });
      for (const t of kids) {
        if (!tucked || onScreen(t)) out.push({ kind: 'tab', kid: n.id, key: `t${t.id}`, id: t.id, title: t.title, url: t.url, depth: depth + 1, tab: t, node: n });
      }
    }
  }
  return out;
}

function makeRow(item) {
  const row = el('div', item.kind === 'folder' ? 'row folder' : 'row', { draggable: true });
  const main = el('button', 'main', { type: 'button', tabIndex: -1 });
  if (item.kind === 'folder') main.append(icon('folder'));
  else main.append(el('img', '', { alt: '', draggable: false }), icon('blank'), el('span', 'slash', { textContent: '/', ariaHidden: 'true' }));
  main.append(el('span', 'label'));
  row.append(main);
  if (item.kind === 'folder') row.append(el('span', 'count'));
  else {
    const count = el('button', 'count', { type: 'button', tabIndex: -1 });
    count.append(el('span'), icon('chevron'));
    const mute = el('button', 'icon mute', { type: 'button', tabIndex: -1 });
    mute.append(icon('sound'));
    const x = el('button', 'icon x', { type: 'button', title: 'Close tab', tabIndex: -1 });
    x.append(icon('x'));
    row.append(mute, x, count); // the count is last so it stays put when × appears
  }
  return row;
}

function updateRow(row, item) {
  const tab = item.tab || null;
  const depth = String(item.depth || 0);
  if (row.style.getPropertyValue('--depth') !== depth) row.style.setProperty('--depth', depth);
  const main = row.firstChild;
  setText(main.querySelector('.label'), item.title);
  if (item.kind === 'folder') {
    setTitle(main, item.title);
    main.setAttribute('aria-expanded', item.isOpen);
    setIcon(main.querySelector('svg'), item.isOpen ? 'folder-open' : 'folder');
    const n = row.lastChild;
    n.hidden = !item.count;
    setText(n, String(item.count || ''));
    setTitle(n, `${item.count} open in this folder`);
    return;
  }
  const strayed = item.kind === 'pin' && !!tab?.strayed;
  setTitle(main, strayed ? `${tab.title}\nClick the icon to go back to ${item.title}` : tab ? item.title : `Open ${item.title}`);
  setSrc(main.querySelector('img'), tab?.url || item.url, tab?.icon, tab ? null : item);
  const on = { active: !!item.on, asleep: !tab, loading: !!tab?.loading, blank: isBlankUrl(tab?.url || item.url), strayed };
  for (const c in on) row.classList.toggle(c, on[c]);
  if (item.on) main.setAttribute('aria-current', 'page'); else main.removeAttribute('aria-current');
  row.classList.toggle('kid', !!item.kid);
  const [, mute, x, count] = row.children;
  count.hidden = !item.kids;
  if (item.kids) {
    setText(count.firstChild, String(item.kids));
    count.setAttribute('aria-expanded', !item.tucked);
    setTitle(count, `${item.tucked ? 'Show' : 'Hide'} ${item.kids === 1 ? 'the tab' : `the ${item.kids} tabs`} opened from here`);
    count.setAttribute('aria-label', count.title);
  }
  mute.hidden = !(tab?.audible || tab?.muted);
  setTitle(mute, tab?.muted ? 'Unmute tab' : 'Mute tab');
  mute.setAttribute('aria-label', mute.title);
  setIcon(mute.firstChild, tab?.muted ? 'muted' : 'sound');
  x.hidden = !tab;
  x.setAttribute('aria-label', `Close ${item.title}`);
}

function makePage() {
  const page = el('section', 'page');
  const title = el('div', 'title');
  const more = el('button', 'icon more', { type: 'button', title: 'Space options' });
  more.setAttribute('aria-label', 'Space options');
  more.append(icon('more'));
  const site = el('button', 'icon site', { type: 'button', title: 'Add a website' });
  site.setAttribute('aria-label', 'Add a website');
  site.append(icon('plus'));
  title.append(el('button', 'name', { type: 'button', title: 'All spaces' }), site, more);
  const hint = el('div', 'row hint');
  const hintBtn = el('button', 'main', { type: 'button', tabIndex: -1 });
  hintBtn.append(icon('pin'), el('span', 'label', { textContent: 'Add a website' }));
  hint.append(hintBtn);
  const split = el('div', 'split');
  split.append(el('button', 'clear', { type: 'button', textContent: 'Clear', title: 'Close the tabs below' }));
  const add = el('div', 'row new');
  const btn = el('button', 'main', { type: 'button', tabIndex: -1 });
  btn.append(icon('plus'), el('span', 'label', { textContent: 'New Tab' }));
  add.append(btn);
  const pins = el('div', 'pins'), tabs = el('div', 'tabs');
  for (const s of [pins, tabs]) s.addEventListener('scroll', () => edges(s), { passive: true });
  tabs.addEventListener('pointerleave', () => letGo(tabs));
  page.append(title, hint, pins, split, add, tabs);
  return page;
}

function edges(s) {
  if (!s.clientWidth) return;
  s.classList.toggle('more-up', s.scrollTop > 1);
  s.classList.toggle('more-down', s.scrollTop + s.clientHeight < s.scrollHeight - (s.classList.contains('tabs') ? 13 : 1));
}

function updatePage(page, s) {
  const on = s.id === state.spaces[index].id;
  if (page.inert !== !on) page.inert = !on;
  const stayed = on && page.wasOn;
  page.wasOn = on;

  const last = !on && s.last; // spaces you swipe past keep their own tab highlighted
  const pins = flatten(s.pins, { ...s, last });
  for (const p of pins) p.on = !!p.tab && (p.tab.active || p.tab.id === last);
  const tabs = s.tabs.map(t => ({ kind: 'tab', key: `t${t.id}`, id: t.id, title: t.title, url: t.url, tab: t, on: t.active || t.id === last }));
  // Most updates concern one space. Leave the others alone, however many tabs they have.
  const sig = JSON.stringify([s.name, s.theme, isDark(s.theme), pins, tabs], (k, v) => (k === 'active' ? undefined : v));
  if (page.sig === sig) return;
  page.sig = sig;

  page.setAttribute('aria-label', s.name);
  page.style.setProperty('--dot', dotColor(s.theme));
  page.style.colorScheme = isDark(s.theme) ? 'dark' : 'light';
  page.classList.toggle('loud', isLoud(s.theme));
  page.querySelector('.hint').hidden = !!s.pins.length;
  setText(page.querySelector('.name'), s.name);
  page.classList.toggle('busy', s.tabs.length > 7);
  page.style.setProperty('--tabs', s.tabs.length);
  page.classList.toggle('bare', !s.tabs.some(t => !isBlankUrl(t.url)));
  const was = stayed ? measure(page) : null;
  const focused = on && page.contains(document.activeElement) ? document.activeElement.closest('.row') : null;
  const spot = focused ? rowsOf(page).indexOf(focused) : -1;
  const [pinBox, tabBox] = [page.querySelector('.pins'), page.querySelector('.tabs')];
  // A new-tab row drawn ahead of time becomes the real one.
  const early = tabBox.querySelector('[data-key="t-1"]');
  if (early && !tabs.some(t => t.id === SOON)) {
    const real = tabs.find(t => isBlankUrl(t.url) && !tabBox.querySelector(`[data-key="${t.key}"]`));
    if (real) early.dataset.key = real.key;
  }
  const view = was && seen(page); // before any row goes, as that shrinks the lists
  const leave = was && !calm.matches && !document.hidden ? n => fadeOut(n, page, was, view.get(n.parentNode)) : undefined;
  reconcile(pinBox, pins, r => r.key, makeRow, updateRow, leave);
  reconcile(tabBox, tabs, r => r.key, makeRow, updateRow, leave);

  if (focused && (focused.ghost || !focused.isConnected)) { // the focused row went away: carry on from its neighbour
    const rows = rowsOf(page);
    rows[Math.min(spot, rows.length - 1)]?.firstChild.focus();
  }
  const rows = rowsOf(page);
  const stop = rows.find(r => r.contains(document.activeElement)) || rows.find(r => r.classList.contains('active')) || rows[0];
  for (const r of rows) r.firstChild.tabIndex = r === stop ? 0 : -1;
  edges(pinBox);
  edges(tabBox);
  if (was) glide(page, was);
}
const rowsOf = page => [...page.querySelectorAll('.row:not(.ghost, [hidden])')];

/** Show a new tab at once, before Chrome has made it. */
const SOON = -1;
function expectTab(s) {
  s.tabs.unshift({ id: SOON, title: 'New tab', url: 'chrome://newtab/', active: true });
  s.last = SOON;
  if (s.id === state.current) setActive(state, SOON);
}

// Rows slide to their new places instead of jumping. Each box (pins, divider,
// tabs) moves as a whole, and rows move within their box.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const MOVE = { duration: 200, easing: 'cubic-bezier(.22, .8, .24, 1)' };
// Both boxes are positioned, so offsetTop is already "within my box".
const seen = page => new Map([...page.querySelectorAll('.pins, .tabs')].map(b => [b, { top: b.scrollTop, height: b.clientHeight }]));
const measure = page => new Map([...page.querySelectorAll('.pins, .split, .tabs, .row:not(.ghost, [hidden])')].map(n => [n, n.offsetTop]));
function glide(page, was) {
  if (calm.matches || document.hidden) return;
  for (const [n, to] of measure(page)) { // measured in full before anything moves
    const from = was.get(n);
    if (from === undefined && n.item?.id === SOON) continue; // a new tab is simply there
    if (from === undefined) n.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 0, transform: 'scale(.97)', offset: 0.15 }, { opacity: 1, transform: 'none' }], MOVE);
    else if (from !== to) n.animate([{ transform: `translateY(${from - to}px)` }, { transform: 'none' }], { ...MOVE, composite: 'add' });
  }
}

/**
 * Let a closed row fade where it was while the others move up. It moves out of
 * its list and onto the page, so the list can shrink without cutting it off.
 */
function fadeOut(n, page, was, view) {
  const box = n.parentNode;
  const y = was.get(n) - view.top;
  if (y < -20 || y > view.height - 20) return n.remove(); // scrolled out of sight anyway
  const { offsetLeft: left, offsetWidth: width } = n;
  const top = was.get(box) + y;
  n.ghost = true;
  // Fade a copy: moving the row itself would tell Chrome the pointer has left the list.
  const copy = n.cloneNode(true);
  n.remove();
  n = copy;
  page.append(n);
  n.inert = true;
  n.classList.add('ghost');
  Object.assign(n.style, { top: `${top}px`, left: `${left}px`, width: `${width}px`, marginLeft: 0 });
  n.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: 120, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => n.remove(), 130);
}

// ---------- the look of a space ----------

let trial = null; // a look being tried out in the editor
const pics = new Map(); // picture id -> image address, or null while it loads

/** Draw a theme on a layer: its colors, and its texture on top. */
function dress(n, theme) {
  const dark = isDark(theme);
  if (theme.pic && !pics.has(theme.pic)) {
    pics.set(theme.pic, null);
    chrome.storage.local.get(`pic:${theme.pic}`).then(r => { pics.set(theme.pic, r[`pic:${theme.pic}`] || null); if (state) render(); });
  }
  const pic = theme.pic && pics.get(theme.pic);
  const sig = JSON.stringify([theme, dark, !!pic]);
  if (n.sig === sig) return;
  n.sig = sig;
  const [css, most] = texture(theme, dark, pic) || ['none', 0];
  n.style.background = backdrop(theme, dark);
  n.firstChild.style.background = css;
  n.firstChild.style.opacity = most * theme.amount;
}
function drawLooks() {
  const list = [...track.children].map(p => ({ id: p.dataset.key, theme: p.item.theme }));
  if (trial) list.push({ id: 'trial', theme: trial });
  reconcile($('#looks'), list, t => t.id, () => { const n = el('div'); n.append(el('i')); return n; }, (n, t) => dress(n, t.theme));
}

// Each space's background is a layer of its own, stacked in order, and only
// opacity ever changes, so a swipe needs nothing drawn again.
/** Show one page's background, with the next one laid over it by p. */
function blend(a, b, p) {
  for (const n of $('#looks').children) {
    const k = n.dataset.key, o = trial ? Number(k === 'trial') : k === a ? 1 : k === b ? p : 0;
    if (n.o === o) continue;
    n.o = o;
    n.style.opacity = o;
    n.classList.toggle('seen', o > 0);
  }
}

function tryOut(theme) {
  trial = theme;
  drawLooks();
  follow();
}
night.addEventListener('change', () => { if (document.hidden || dusk === night.matches) return; dusk = night.matches; if (state) render(); });

/** Light or dark text for what surrounds the pages. The pages have their own. */
let toned;
function tone(theme) {
  if (toned === theme) return;
  toned = theme;
  const scheme = isDark(theme) ? 'dark' : 'light', focus = ringColor(theme), loud = isLoud(theme);
  for (const n of document.querySelectorAll('#everywhere, footer, #menu, #toast, #tip, #sheet')) {
    if (n.style.colorScheme !== scheme) n.style.colorScheme = scheme;
    n.classList.toggle('loud', loud);
  }
  if (root.ring !== focus) { root.ring = focus; root.style.setProperty('--focus', focus); }
}

// ---------- the pages: they follow the fingers, then snap ----------
//
// Only Chrome knows when fingers are on the trackpad, and it does not tell a
// page. But it shows in how it scrolls. So the wheel moves a scroller nobody
// sees, very wide and with one place to snap to, in the middle: with the fingers
// down it goes exactly where they go, even while they rest, and as they lift it
// jumps back to the middle. The pages are moved by us, so they need not follow
// the long glide a trackpad adds after a flick.

const viewport = $('#viewport');
let at = 0;          // where the pages are, counted in pages
let grip = null;     // while fingers are on: the page they took hold of, and how far they have gone
let goal = null;     // the page we are sliding to
let due = null;      // the space to switch to once the slide has arrived
let moving = false;  // from the first movement until it comes to rest
let tinting = false; // the blank page beside us changes color along with this slide
let middle = 0, wide = 0;
const lined = () => [...track.children].filter(p => !p.classList.contains('skip'));
const pageOf = id => [...track.children].find(p => !p.ghost && p.dataset.key === id);

/** Background, dots and text color for wherever the pages are now. */
function follow() {
  const pages = lined();
  if (!pages.length) return;
  const x = Math.min(pages.length - 1, Math.max(0, at));
  let i = Math.floor(x), p = x - i;
  if (p < 0.001) p = 0; else if (p > 0.999) { i++; p = 0; }
  const move = `translateX(${-100 * (i + p)}%)`;
  if (track.style.transform !== move) track.style.transform = move;
  const a = pages[i], b = p ? pages[i + 1] : null;
  pages.forEach((n, k) => { const far = k < i - 1 || k > i + 2; if (n.far !== far) n.classList.toggle('far', n.far = far); }); // only what is near is kept ready
  blend(a.dataset.key, b?.dataset.key, p);
  tint(a.dataset.key, b?.dataset.key, p);
  tone(trial || (p > 0.5 ? b : a).item.theme); // text around the pages turns light or dark halfway
  for (const d of $('#dots').children) {
    const on = d.dataset.key === a.dataset.key ? 1 - p : d.dataset.key === b?.dataset.key ? p : 0;
    if (d.on !== on) { d.on = on; d.style.setProperty('--on', on.toFixed(3)); }
  }
}

// Between two empty spaces, the blank page beside us (spare.js) changes along.
// It takes on the whole look of the next space before we switch to that space's
// own blank page, so there is nothing to see of the switch.
const air = new BroadcastChannel('blend');
const empty = id => { const s = state?.spaces.find(x => x.id === id); return !!s && !s.last; };
function tint(a, b, p) {
  if (!tinting) return;
  const [one, two] = [empty(a), !!b && empty(b)];
  if (one || two) air.postMessage({ windowId, a: one ? a : b, b: one && two ? b : null, p: one && two ? p : 0 });
}

/** Do something that changes which pages are in line, while they stay where they are on screen. */
function inPlace(page, change) {
  const off = at - lined().indexOf(page);
  change();
  const i = lined().indexOf(page);
  if (i >= 0) at = i + off;
}
function setOff() {
  if (moving) return;
  moving = true;
  root.classList.add('dragging');
  hideTip(); closeMenu();
}
/** Slide to a page, starting at the speed it already has (pages per ms). */
let frame = 0;
function slide(page, speed = 0) {
  goal = page;
  setOff();
  cancelAnimationFrame(frame);
  if (calm.matches || document.hidden || !wide) return arrive();
  const from = at, to = lined().indexOf(page), where = snap(from, to, speed);
  let start;
  const step = now => {
    start ??= now - 8; // under way in the first picture already
    at = where(now - start);
    const left = Math.abs(at - to);
    if (left * wide < 0.7) return arrive();
    follow();
    // Switching takes this copy of the sidebar away, so first be all but there.
    if (due && inPage && !tinting && left < 0.05) { const id = due; due = null; switchNow(id); }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
/** Be on a page, with every other one back in line and the page of a deleted space gone. */
function rest(page) {
  for (const p of [...track.children]) if (p.ghost && p !== page) p.remove(); else p.classList.remove('skip');
  at = Math.max(0, lined().indexOf(page));
  follow();
}
function arrive() {
  const page = goal, to = due;
  cancelAnimationFrame(frame);
  goal = due = null;
  moving = false;
  root.classList.remove('dragging');
  rest(page);
  tinting = false;
  if (to && to !== state.current) switchNow(to); else soon();
}

const pushes = []; // [time, distance] of what the fingers did of late
const since = (list, t) => { while (list.length && list[0][0] < t) list.shift(); return list; };
let armed = null;     // fingers have come down: where the scroller was then
let settled = true;   // the scroller is back in the middle
let touching = false;
/** Fingers took hold of the pages, maybe while these were still sliding. */
function grab(zero) {
  cancelAnimationFrame(frame);
  const page = goal || shown;
  if ([...track.children].some(p => p.classList.contains('skip'))) inPlace(page, () => { for (const p of track.children) p.classList.remove('skip'); });
  grip = { page, due, zero, pull: pullFor(at - lined().indexOf(page)), x: zero, places: [[performance.now() - 16, zero]] };
  goal = due = armed = null;
  settled = false;
  tinting = !!state && !state.active;
  setOff();
}
function pull(x) {
  const pages = lined(), i = pages.indexOf(grip.page), now = performance.now(), was = grip.x;
  grip.x = x;
  grip.places.push([now, x]);
  since(grip.places, now - 80);
  // One page to each side and no further.
  grip.pull = Math.max(i ? -FULL : 0, Math.min(i < pages.length - 1 ? FULL : 0, grip.pull + (x - was) / wide));
  at = i + give(grip.pull);
  follow();
}
function release() {
  const g = grip, now = performance.now(), [t0, x0] = g.places[0];
  grip = null;
  const pages = lined(), i = pages.indexOf(g.page);
  const speed = (g.x - x0) / Math.max(16, now - t0);
  const by = landing({ gone: (at - i) * wide, travel: g.x - g.zero, speed, width: wide });
  let page = pages[i + by] || g.page;
  if (page === g.page && !g.due) page = shown; // the space may have been changed for you meanwhile
  const s = state?.spaces.find(x => x.id === page.dataset.key);
  if (s && !page.ghost && s.id !== state.current) {
    if (inPage || (tinting && empty(s.id))) {
      due = s.id;
      tinting &&= empty(s.id);
      if (inPage && s.last) prepare(s.last, s.id); // have the next copy of the sidebar drawn by then
    } else { goal = page; tinting = false; switchNow(s.id); }
  }
  slide(page, speed / wide);
}

// Not passive, though nothing is ever prevented: only then does Chrome tell the first event of a stroke from the rest.
viewport.addEventListener('wheel', e => {
  const now = performance.now(), dx = e.deltaMode ? e.deltaX * 16 : e.deltaX, last = pushes.at(-1)?.[0] || 0;
  if (dx) { pushes.push([now, dx]); since(pushes, now - 260); }
  if (e.cancelable && (!grip || now - last > 60)) {
    if (grip) release(); // the last stroke ended without a sign
    armed = viewport.scrollLeft;
  }
}, { passive: false });
viewport.addEventListener('touchstart', () => { touching = true; armed = viewport.scrollLeft; }, { passive: true });
for (const t of ['touchend', 'touchcancel']) viewport.addEventListener(t, e => { if (!e.touches.length) { touching = false; armed = null; if (grip) release(); } }, { passive: true });

/** Is the scroller moving in a way the fingers did not? Then they are off, and it is on its way back. */
function leaving(x) {
  if (touching || Math.abs(x - middle) >= Math.abs(grip.x - middle)) return false;
  const step = x - grip.x, now = performance.now(), late = pushes.filter(p => p[0] > now - 60);
  if (!late.length) return true;
  if (late.length > 1 && late.every(p => Math.sign(p[1]) !== Math.sign(step))) return true;
  return Math.abs(step) > 24 + 2 * Math.abs(late.reduce((sum, p) => sum + p[1], 0));
}
viewport.addEventListener('scroll', () => {
  const x = viewport.scrollLeft;
  if (!grip) {
    if (!touching && !since(pushes, performance.now() - 260).length) return; // not by hand
    if (armed !== null) { if (Math.abs(x - armed) < 1) return; grab(armed); } else if (settled && Math.abs(x - middle) >= 1) grab(middle); else return;
  }
  if (leaving(x)) release(); else pull(x);
}, { passive: true });
viewport.addEventListener('scrollend', () => {
  if (touching) return;
  const g = grip, now = performance.now();
  if (g && now - g.places[0][0] < 40 && pushes.at(-1)?.[0] > now - 20) { // most likely the end of the stroke before; make sure
    setTimeout(() => { if (grip === g && Math.abs(viewport.scrollLeft - middle) < 1) { release(); settled = true; } }, 120);
    return;
  }
  if (g) release();
  recentre();
});
/** Put the scroller back in the middle, ready for the next stroke. */
function recentre() {
  middle = (viewport.scrollWidth - viewport.clientWidth) / 2;
  if (Math.abs(viewport.scrollLeft - middle) >= 1) viewport.scrollLeft = middle;
  middle = viewport.scrollLeft; // it may round
  settled = true;
}
function measureUp() {
  wide = viewport.clientWidth;
  if (wide && !grip) recentre();
}

/** Bring a page on screen: sliding there, past nothing in between, or at once. */
function show(page, from, atOnce) {
  if (grip || page === goal || (due && page.dataset.key !== due)) return; // the fingers are in charge, or it is on its way
  if (moving && (!from || atOnce)) { goal = page; return arrive(); }
  if (moving && from === page) return slide(page); // called back halfway
  if (!from || from === page || atOnce || Math.abs(at - lined().indexOf(page)) < 0.001) return rest(page);
  const all = [...track.children], [a, b] = [all.indexOf(from), all.indexOf(page)];
  if (Math.abs(a - b) > 1) inPlace(from, () => all.forEach((p, k) => p.classList.toggle('skip', k > Math.min(a, b) && k < Math.max(a, b))));
  for (const p of [from, page]) p.classList.toggle('far', p.far = false);
  slide(page);
}

/** The first picture appears in place; motion starts once it has been painted at its real size. */
function begin() {
  if (!root.classList.contains('still') || !track.clientWidth || root.starting) return;
  root.starting = true;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('still')));
}

let shown = null; // the page on screen
function render() {
  const first = !track.children.length;
  if (!wide) measureUp();
  index = Math.max(0, state.spaces.findIndex(s => s.id === state.current));
  if (first) root.classList.add('still');

  // A deleted space's page stays until it has slid away.
  inPlace(goal || shown, () => reconcile(track, state.spaces, s => s.id, makePage, updatePage, n => {
    if (n !== shown || calm.matches || document.hidden) return n.remove();
    n.ghost = true;
    n.inert = true;
  }));
  const page = [...track.children].find(n => !n.ghost && n.dataset.key === state.spaces[index].id);
  const from = shown;
  shown = page;
  reconcile($('#dots'), state.spaces, s => s.id, () => {
    const d = el('button', 'dot', { type: 'button' });
    d.style.setProperty('--on', 0); // grows from a dot
    d.on = 0;
    const name = el('span');
    name.append(el('b'));
    d.append(spaceIcon('tabs'), name);
    return d;
  }, (n, s) => {
    setIcon(n.querySelector('svg'), `s-${s.icon}`);
    n.setAttribute('aria-label', s.name);
    n.setAttribute('aria-current', s.id === state.current);
    n.tabIndex = s.id === state.current ? 0 : -1;
    const b = n.querySelector('b');
    if (b.textContent !== s.name) b.textContent = s.name;
  });
  fitDots();
  drawTiles();
  drawLooks();

  show(page, from, first || calm.matches || document.hidden);
  follow();
  begin();
  showCurrent(first);
  pointOut();
  showOffer();
}

/** The icons every space shows: saved favorites, open or not, and tabs Chrome has pinned. */
function drawTiles() {
  const box = $('#everywhere'), n = state.everywhere.length;
  box.style.setProperty('--cols', n <= 4 ? Math.max(1, n) : n <= 6 ? 3 : 4);
  box.classList.toggle('none', !n);
  reconcile($('#tiles'), state.everywhere, t => (t.fav ? `f${t.fav}` : `t${t.tab.id}`), () => {
    const b = el('button', 'tile', { type: 'button', draggable: true });
    b.append(el('img', '', { alt: '', draggable: false }), el('span', 'label'));
    return b;
  }, (n, t) => {
    t.kind = 'fav'; t.id = t.fav; t.key = t.fav ? `f${t.fav}` : `t${t.tab.id}`;
    // A favorite keeps its own icon, even while its tab is showing another site.
    const own = t.fav && (!t.tab || t.tab.away);
    setSrc(n.querySelector('img'), own ? t.url : t.tab.url || t.url, own ? '' : t.tab.icon, own ? { title: t.title, ours: true } : null);
    setText(n.querySelector('.label'), t.title);
    setTitle(n, t.tab?.away ? `${t.title}\nNow showing ${siteName(t.tab.url)}. Click it while it is on screen to go back.` : t.tab ? t.title : `Open ${t.title}`);
    for (const [c, on] of Object.entries({ active: !!t.tab?.active, asleep: !t.tab, loading: !!t.tab?.loading, audible: !!t.tab?.audible && !t.tab.muted })) n.classList.toggle(c, on);
    if (t.tab?.active) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
  });
}

/** Bring the current tab's row into view when the tab or space has changed. */
function showCurrent(instant) {
  if (!track.clientWidth || !track.clientHeight) return; // the panel has no size yet; resize calls this again
  const now = `${state.current} ${state.active?.id}`;
  if (now === lastShown) return;
  const row = shown?.querySelector('.row.active');
  reveal(row, instant || !lastShown.startsWith(`${state.current} `));
  lastShown = now;
}

/** Share the footer between the current name and the dots; scroll only if they cannot fit. */
function fitDots() {
  const box = $('#dots');
  box.classList.remove('over'); // it changes the width we are about to read
  const others = box.children.length - 1;
  const room = box.clientWidth;
  if (!room) return;
  const gap = Math.max(28, Math.min(38, (room - 130) / Math.max(1, others)));
  const cap = Math.max(84, Math.min(140, room - (others + 1) * gap));
  box.style.setProperty('--gap', `${gap}px`);
  box.style.setProperty('--cap', `${cap}px`);
  for (const d of box.children) {
    const w = d.querySelector('b').offsetWidth;
    if (d.w !== w) { d.w = w; d.style.setProperty('--w', `${w}px`); }
  }
  if ((others + 1) * gap + cap > room + 1) {
    const left = box.scrollLeft;
    box.classList.add('over');
    box.scrollLeft = left;
    // Aim for where the current dot will be once the names have settled.
    const at = index * gap + (gap + (box.children[index]?.w || 0)) / 2 + 12;
    box.scrollTo({ left: at - room / 2, behavior: calm.matches || root.classList.contains('still') ? 'instant' : 'smooth' });
  }
}

/** Scroll a row into view inside its own list. scrollIntoView would also shift the pages sideways. */
function reveal(row, instant) {
  if (!row) return;
  const box = row.parentNode;
  const top = row.offsetTop, bottom = top + row.offsetHeight;
  const fade = box.classList.contains('pins') ? 26 : 0; // the bottom of the pins fades out while there is more below
  const to = top < box.scrollTop ? top - 8 : bottom > box.scrollTop + box.clientHeight - (box.classList.contains('more-down') ? fade : 0) ? bottom - box.clientHeight + 16 + fade : null;
  if (to !== null) box.scrollTo({ top: to, behavior: instant || calm.matches ? 'instant' : 'smooth' });
}

// ---------- moving between spaces ----------

function go(i) {
  const s = state?.spaces[i];
  if (!s) return;
  closeMenu();
  if (s.id === state.current) {
    if (due) { due = null; show(shown, shown); }
    soon();
  } else if (!state.active && empty(s.id) && !calm.matches && !document.hidden && !grip) { // from one empty space to another: see tint()
    due = s.id;
    tinting = true;
    show(pageOf(s.id), shown);
  } else { due = null; tinting = false; switchNow(s.id); }
}
const switchNow = id => act('switch', { spaceId: id }, st => { st.current = id; setActive(st, st.spaces.find(s => s.id === id)?.last); });

const tabsOf = s => [...s.tabs, ...Object.values(s.open), ...Object.values(s.kids).flat()];
const globalTabs = st => st.everywhere.flatMap(t => t.tab || []);
function setActive(st, id) {
  st.active = null; // an empty space shows only its background
  for (const t of [...globalTabs(st), ...st.spaces.flatMap(tabsOf)]) { t.active = t.id === id; if (t.active) st.active = t; }
  const home = st.spaces.find(s => tabsOf(s).some(t => t.id === id));
  if (home) { home.last = id; st.current = home.id; }
}

// ---------- clicks ----------

const here = () => state.spaces[index];
const currentId = () => here().id;
const activate = id => perform(() => chrome.tabs.update(id, { active: true }), st => setActive(st, id));

function closeTab(id) {
  if (id === SOON) return;
  const home = state.spaces.find(s => tabsOf(s).some(t => t.id === id));
  return act('close', { tabId: id, spaceId: home?.id }, st => {
    st.everywhere = st.everywhere.filter(t => t.fav || t.tab.id !== id);
    for (const t of st.everywhere) if (t.tab?.id === id) delete t.tab;
    for (const s of st.spaces) {
      s.tabs = s.tabs.filter(t => t.id !== id);
      for (const pin of Object.keys(s.kids)) s.kids[pin] = s.kids[pin].filter(t => t.id !== id);
      for (const pin of Object.keys(s.open)) if (s.open[pin].id === id) delete s.open[pin];
    }
  });
}

/** Keep the list still while × is clicked repeatedly at the end of a long list. */
function hold(box) {
  const below = box.scrollHeight - box.scrollTop - box.clientHeight;
  if (box.scrollTop > 0 && below < 60) {
    box.pad = (box.pad || 0) + 45;
    box.style.paddingBottom = `${12 + box.pad}px`;
  }
}
function letGo(box) {
  if (!box.pad) return;
  const pad = box.pad;
  box.pad = 0;
  const target = Math.max(0, box.scrollHeight - pad - box.clientHeight);
  const done = () => { if (!box.pad) box.style.paddingBottom = ''; };
  if (box.scrollTop <= target || calm.matches) return done();
  box.addEventListener('scrollend', done, { once: true });
  setTimeout(done, 600);
  box.scrollTo({ top: target, behavior: 'smooth' });
}

function open(item) {
  if (item.id === SOON) return;
  if (item.kind === 'folder') {
    if (!openFolders.delete(item.id)) openFolders.add(item.id);
    saved.openFolders = JSON.stringify([...openFolders]);
    render();
  } else if (item.kind === 'pin' && item.tab?.active && item.tab.away) goHome(item); // it wandered off to another site: a click brings it back
  else if (item.kind === 'pin' && item.tab) act('openPin', { spaceId: currentId(), pinId: item.id }, st => setActive(st, item.tab.id));
  else if (item.kind === 'pin') openSaved('openPin', { spaceId: currentId(), pinId: item.id }, () => {
    here().open[item.id] = { id: SOON, title: item.title, url: item.url, loading: true }; // open at once, before Chrome has made the tab
    setActive(state, SOON);
  });
  else activate(item.id);
}

function clear() {
  return act('clear', { spaceId: currentId() }, st => {
    const s = here();
    s.tabs = [];
  });
}

const newTab = () => act('newTab', {}, () => { const s = here(); s.tabs = s.tabs.filter(t => !isBlankUrl(t.url)); expectTab(s); });
let shutAt = null; // where × was last clicked

track.addEventListener('click', e => {
  const row = e.target.closest('.row');
  if (e.target.closest('.more')) return spaceMenu(e.target.closest('.more'));
  if (e.target.closest('.name')) return listSpaces(e.target.closest('.name'));
  if (e.target.closest('.clear')) return clear();
  if (e.target.closest('.site, .hint')) return addSite(false);
  if (!row) return;
  if (row.classList.contains('new')) return newTab();
  const { item } = row;
  // Clicking × again and again: the next row may slide in before its × has appeared.
  const same = shutAt && e.timeStamp - shutAt.t < 700 && Math.hypot(e.clientX - shutAt.x, e.clientY - shutAt.y) < 6;
  if (same && !item.tab) return; // the second half of a double click on a pin's ×
  if (item.tab && (e.target.closest('.x') || same)) {
    if (e.detail) { shutAt = { x: e.clientX, y: e.clientY, t: e.timeStamp }; hold(row.parentNode); }
    return closeTab(item.tab.id);
  }
  if (e.target.closest('.mute')) {
    const muted = !item.tab.muted;
    return perform(() => chrome.tabs.update(item.tab.id, { muted }), () => { item.tab.muted = muted; });
  }
  if (item.kind !== 'folder' && e.target.closest('.count')) return tuck(item);
  if (item.kind === 'pin' && (e.metaKey || e.ctrlKey)) return another(item);
  if (e.target.matches('.strayed img')) return goHome(item);
  open(item);
});
track.addEventListener('auxclick', e => {
  const row = e.target.closest('.row');
  if (e.button === 1 && row?.item?.tab) { hold(row.parentNode); closeTab(row.item.tab.id); }
});
// If the list moves between press and release, the browser drops the click.
// What was pressed is what was meant, so click it.
let press = null;
addEventListener('pointerdown', e => {
  const on = e.button === 0 && e.target.closest?.('button, .row');
  press = on && { on, x: e.clientX, y: e.clientY };
}, true);
addEventListener('pointerup', e => {
  const p = press;
  press = null;
  // Within one row the browser still sends a click, to the row.
  if (!p || drag || !p.on.isConnected || (p.on.closest('.row') || p.on).contains(e.target) || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) return;
  p.on.click();
}, true);

$('#everywhere').addEventListener('click', e => {
  const t = e.target.closest('.tile')?.item;
  if (e.target.closest('#nofav')) addSite(true); else if (t) openTile(t);
});
$('#everywhere').addEventListener('auxclick', e => {
  const t = e.target.closest('.tile')?.item;
  if (e.button === 1 && t?.tab) closeTab(t.tab.id);
});
function openTile(t) {
  if (!t.fav) return activate(t.tab.id);
  if (t.tab?.active && t.tab.away) return goHome({ id: t.fav, tab: t.tab });
  if (t.tab) return act('openFavorite', { favId: t.fav }, st => setActive(st, t.tab.id));
  return openSaved('openFavorite', { favId: t.fav }, st => {
    // Show it as open at once, before Chrome has made the tab.
    const it = st.everywhere.find(x => x.fav === t.fav);
    if (it) { it.tab = { id: SOON, title: t.title, url: t.url, loading: true }; setActive(st, SOON); }
  });
}
function tuck(item) {
  if (!closedPins.delete(item.id)) closedPins.add(item.id);
  saved.closedPins = JSON.stringify([...closedPins]);
  render();
}
const another = item => act('openPin', { spaceId: currentId(), pinId: item.id, another: true });

$('#dots').addEventListener('click', e => {
  const s = e.target.closest('.dot')?.item;
  if (s) go(state.spaces.findIndex(x => x.id === s.id));
});

const tip = el('div', '', { id: 'tip', hidden: true });
document.body.append(tip);
const hideTip = () => { tip.hidden = true; };
$('#dots').addEventListener('pointerover', e => {
  const d = e.target.closest('.dot');
  if (!d || d.item.id === state.current || drag) return hideTip();
  tip.textContent = d.item.name;
  tip.hidden = false;
  const b = d.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(b.x + b.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8))}px`;
});
$('#dots').addEventListener('pointerleave', hideTip);
$('#dots').addEventListener('pointerdown', hideTip);

const copyLink = u => navigator.clipboard.writeText(u).then(() => toast('Link copied'), () => toast('Could not copy the link'));
$('#add').onclick = async () => {
  const theme = cleanTheme({ look: 'auto', colors: [{ h: freshHue(state.spaces.map(s => s.theme)), v: 0.6 }], depth: 0.4, texture: 'grain', amount: 0.3 });
  const v = await editLook({ title: 'New space', ok: 'Create', theme });
  if (!v) return;
  const id = crypto.randomUUID().slice(0, 8);
  act('createSpace', { id, ...v }, st => {
    st.spaces.push({ id, name: v.name || 'New space', theme: v.theme, icon: v.icon, pins: [], open: {}, kids: {}, tabs: [], last: null });
    st.current = id;
    setActive(st, null);
  });
};

let added = null; // a site just saved, to point out once it is drawn
function pointOut() {
  const n = added && ($(`#tiles [data-key="f${added}"]`) || shown?.querySelector(`[data-key="p${added}"]`));
  if (!n) return;
  added = null;
  if (n.matches('.row')) reveal(n);
  n.classList.add('flash');
  setTimeout(() => n.classList.remove('flash'), 900);
}

/** Save a website as a link, without opening it. */
async function addSite(everywhere) {
  const s = here();
  const now = isBlankUrl(state.active?.url) ? '' : state.active.url;
  const v = await sheet({ title: 'Add a website', ok: 'Add', max: 200, url: now, name: now ? state.active.title : '', where: { name: s.name, everywhere } });
  if (!v) return;
  const id = await act('addSite', { url: v.url, title: v.name, spaceId: v.everywhere ? undefined : s.id });
  if (id) { added = id; soon(); }
}

// ---------- keyboard ----------

// Whether the last action came from the keyboard, so focus rings show only then.
let byKeys = false;
addEventListener('pointerdown', () => { byKeys = false; }, true);
addEventListener('keydown', e => { if (!e.target.closest?.('input')) byKeys = !e.metaKey; }, true);

addEventListener('keydown', e => {
  if (e.target.closest('input, #menu, dialog')) return;
  if (e.key === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) { e.preventDefault(); return undo(true); }
  const row = e.target.closest('.row');
  const dotEl = e.target.closest('.dot');
  const tileEl = e.target.closest('.tile');
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  const side = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (row && step) {
    const rows = rowsOf(row.closest('.page'));
    const to = rows[rows.indexOf(row) + step];
    if (to) { row.firstChild.tabIndex = -1; to.firstChild.tabIndex = 0; to.firstChild.focus({ preventScroll: true }); if (to.item) reveal(to, true); }
  } else if (row?.item?.kind === 'folder' && side) {
    if ((side > 0) !== row.item.isOpen) open(row.item);
  } else if (row?.item?.kids && side) {
    if ((side > 0) === !!row.item.tucked) tuck(row.item);
  } else if (tileEl && side) {
    (side > 0 ? tileEl.nextElementSibling : tileEl.previousElementSibling)?.focus();
  } else if (tileEl?.item.tab && (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey))) closeTab(tileEl.item.tab.id);
  else if (tileEl && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
    const b = tileEl.getBoundingClientRect();
    tileMenu(tileEl, { x: b.x + 8, y: b.bottom + 4 });
  } else if (row?.item?.tab && (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey))) closeTab(row.item.tab.id);
  else if (dotEl && side) {
    const to = dotEl.parentNode.children[index + side];
    if (to) { to.focus(); go(index + side); }
  } else if (row?.item && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
    const b = row.getBoundingClientRect();
    rowMenu(row, { x: b.x + 24, y: b.bottom });
  } else return;
  e.preventDefault();
});

// ---------- menus ----------

let menuOwner;
function closeMenu() {
  $('#menu').hidden = true;
  menuOwner?.classList.remove('on');
  menuOwner = null;
}
/** items: {label, run, small, icon, checked, keep} or null for a divider */
function showMenu(items, at, owner) {
  const menu = $('#menu');
  closeMenu();
  menu.replaceChildren(...items.map(it => {
    if (!it) return el('hr');
    const b = el('button', '', { type: 'button' });
    b.setAttribute('role', it.checked === undefined ? 'menuitem' : 'menuitemradio');
    if (it.checked !== undefined) b.setAttribute('aria-checked', it.checked);
    if (it.icon) b.append(spaceIcon(it.icon));
    b.append(el('span', '', { textContent: it.label }));
    if (it.small) b.append(el('small', '', { textContent: it.small, title: it.small }));
    b.onclick = () => { if (!it.keep) closeMenu(); it.run(); };
    return b;
  }));
  menu.hidden = false;
  menu.scrollTop = 0;
  menuOwner = owner;
  menu.byKeys = byKeys;
  owner?.classList.add('on');
  const x = Math.max(8, Math.min(at.x, innerWidth - menu.offsetWidth - 8));
  const y = Math.max(8, Math.min(at.y, innerHeight - menu.offsetHeight - 8));
  Object.assign(menu.style, { left: `${x}px`, top: `${y}px`, transformOrigin: `${at.x - x}px ${at.y - y}px` });
  menu.querySelector('button')?.focus({ focusVisible: false, preventScroll: true });
}
addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) closeMenu(); }, true);
addEventListener('blur', closeMenu);
$('#menu').addEventListener('keydown', e => {
  const all = [...$('#menu').querySelectorAll('button')];
  const at = all.indexOf(document.activeElement);
  if (e.key === 'Escape' || e.key === 'Tab') {
    const o = menuOwner;
    closeMenu();
    (o?.matches('button') ? o : o?.firstChild)?.focus({ focusVisible: $('#menu').byKeys });
  } else if (e.key === 'ArrowDown') all[(at + 1) % all.length].focus();
  else if (e.key === 'ArrowUp') all[(at + all.length - 1) % all.length].focus();
  else return;
  e.preventDefault();
});

const under = (n, right) => { const b = n.getBoundingClientRect(); return { x: right ? b.right - 200 : b.x, y: b.bottom + 4 }; };

function listSpaces(button) {
  showMenu([...state.spaces.map((s, i) => ({ label: s.name, icon: s.icon, checked: s.id === state.current, small: String(tabsOf(s).length || ''), run: () => go(i) })),
    null, { label: 'New space…', run: () => $('#add').click() }], under(button), button);
}

let hover = true; // whether the sidebar slides out at the edge
chrome.storage.local.get('hover').then(r => { hover = r.hover !== false; });
chrome.storage.onChanged.addListener(c => { if (c.hover) hover = c.hover.newValue !== false; });

function spaceMenu(button, at = under(button, true)) {
  const s = here();
  showMenu([
    { label: 'Add a website…', run: () => addSite(false) },
    ...(s.id === HOME ? [] : [{ label: 'Edit name and look…', run: async () => {
      const v = await editLook({ title: 'Edit space', name: s.name, theme: s.theme, icon: s.icon });
      if (!v) return;
      const name = v.name && v.name !== s.name ? v.name : undefined;
      act('updateSpace', { spaceId: s.id, name, theme: v.theme, icon: v.icon }, st => {
        const it = st.spaces.find(x => x.id === s.id);
        if (it) { it.theme = v.theme; it.icon = v.icon; if (name) it.name = name; }
      });
    } }]),
    null,
    { label: 'New folder…', run: async () => {
      const v = await sheet({ title: 'New folder', ok: 'Create', max: 200 });
      if (v?.name) act('newFolder', { spaceId: s.id, title: v.name });
    } },
    { label: 'Open on hover at the edge', small: hover ? 'On' : 'Off', run: () => { chrome.storage.local.set({ hover: !hover }); toast(hover ? 'It no longer opens when you touch the edge' : 'Hide the sidebar, then touch the edge of the window', 4000); } },
    null,
    { label: 'Show a bookmark folder…', keep: true, run: () => folderMenu(s, at, button) },
    null,
    ...(index > 1 ? [{ label: 'Move left', run: () => act('moveSpace', { spaceId: s.id, dir: -1 }) }] : []),
    ...(index > 0 && index < state.spaces.length - 1 ? [{ label: 'Move right', run: () => act('moveSpace', { spaceId: s.id, dir: 1 }) }] : []),
    ...(s.id === HOME ? [] : [{ label: 'Delete space', run: () => act('deleteSpace', { spaceId: s.id }) }]),
  ], at, button);
}

async function folderMenu(s, at, button) {
  const folders = await call('folders');
  showMenu(folders.map(f => ({ label: f.title, small: f.path, checked: f.id === s.folder, run: () => act('linkFolder', { spaceId: s.id, folderId: f.id }) })), at, button);
}

function rowMenu(row, at) {
  const { item } = row;
  const spaceId = currentId();
  const rename = title => ({ label: 'Rename…', run: async () => {
    const v = await sheet({ title, name: item.title, max: 500 });
    if (v?.name) act('renamePin', { pinId: item.id, title: v.name });
  } });
  if (item.kind === 'folder') {
    return showMenu([rename('Rename folder'), { label: 'Remove folder, keep items', run: () => act('dissolveFolder', { spaceId, folderId: item.id }) }], at, row);
  }
  const moves = run => {
    const to = state.spaces.filter(s => s.id !== spaceId);
    if (to.length <= 4) return to.map(s => ({ label: `Move to ${s.name}`, icon: s.icon, run: () => run(s) }));
    return [{ label: 'Move to…', keep: true, run: () => showMenu(to.map(s => ({ label: s.name, icon: s.icon, run: () => run(s) })), at, row) }];
  };
  const copy = { label: 'Copy link', run: () => copyLink(item.tab?.url || item.url) };
  const shut = { label: 'Close tab', run: () => closeTab(item.tab.id) };
  if (item.kind === 'pin') {
    return showMenu([rename('Rename pinned item'), { label: here().bar ? 'Remove from bookmarks bar' : 'Unpin', run: () => unpin(item) }, copy,
      ...(item.tab?.strayed ? [{ label: 'Back to pinned page', run: () => goHome(item) }] : []),
      { label: 'Open another tab', small: navigator.platform.startsWith('Mac') ? '⌘ click' : 'Ctrl click', run: () => another(item) },
      null, { label: 'Move to favorites', run: () => act('addFavorite', { pinId: item.id, tabId: item.tab?.id, spaceId }) }, ...moves(s => sendPin(item, s)),
      ...(item.tab || item.kids ? [null] : []), ...(item.tab ? [shut] : []),
      ...(item.kids ? [{ label: item.kids === 1 ? 'Close the nested tab' : `Close the ${item.kids} nested tabs`, run: () => act('closeNested', { spaceId, pinId: item.id }) }] : [])], at, row);
  }
  showMenu([
    { label: 'Pin to this space', run: () => act('pin', { tabId: item.id, spaceId }) },
    { label: 'Add to favorites', run: () => act('addFavorite', { tabId: item.id }) },
    ...(item.kid ? [{ label: 'Move below the line', run: () => act('moveTab', { tabId: item.id, spaceId, aboveId: null }) }] : []),
    copy, { label: 'Duplicate', run: () => act('duplicate', { tabId: item.id }) },
    null, ...moves(s => sendTab(item, s)), null, shut,
  ], at, row);
}

const sendTab = (item, s) => act('moveTab', { tabId: item.id, spaceId: s.id });
const sendPin = (item, s) => act('sendPin', { pinId: item.id, tabId: item.tab?.id, from: currentId(), spaceId: s.id });
const dropFav = item => (item.fav
  ? act('removeFavorite', { favId: item.fav }, st => { st.everywhere = st.everywhere.filter(t => t.fav !== item.fav); })
  : act('loosen', { tabId: item.tab.id }));
function tileMenu(tile, at) {
  const { item } = tile;
  const s = here();
  showMenu([
    ...(item.fav ? [{ label: 'Rename…', run: async () => {
      const v = await sheet({ title: 'Rename favorite', name: item.title, max: 500 });
      if (v?.name) act('renamePin', { pinId: item.fav, title: v.name });
    } }] : [{ label: 'Keep in favorites', run: () => act('addFavorite', { tabId: item.tab.id }) }]),
    { label: 'Copy link', run: () => copyLink(item.tab?.url || item.url) },
    ...(item.fav && item.tab?.strayed ? [{ label: 'Back to saved page', run: () => goHome({ id: item.fav, tab: item.tab }) }] : []),
    null,
    ...(item.fav ? [{ label: `Move to ${s.name}`, icon: s.icon, run: () => act('pinFavorite', { favId: item.fav, tabId: item.tab?.id, spaceId: s.id }) }] : []),
    { label: item.fav ? 'Remove from favorites' : 'Keep only in this space', run: () => dropFav(item) },
    ...(item.tab ? [{ label: 'Close tab', run: () => closeTab(item.tab.id) }] : []),
    null, { label: 'Add a website…', run: () => addSite(true) },
  ], at, tile);
}
const goHome = item => act('resetPin', { pinId: item.id, tabId: item.tab.id }, st => setActive(st, item.tab.id));
const unpin = item => act('unpin', { spaceId: currentId(), pinId: item.id });

addEventListener('contextmenu', e => {
  if (e.target.closest('input')) return;
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  const row = e.target.closest('.row');
  const tile = e.target.closest('.tile');
  if (row?.item) rowMenu(row, at);
  else if (tile) tileMenu(tile, at);
  else if (e.target.closest('.dot')) {
    const d = e.target.closest('.dot');
    if (d.item.id !== state.current) go(state.spaces.findIndex(s => s.id === d.item.id));
    spaceMenu(d, at);
  }
  else if (e.target.closest('#everywhere')) showMenu([{ label: 'Add a website…', run: () => addSite(true) }], at);
  else if (e.target.closest('.title')) spaceMenu(e.target.closest('.title').querySelector('.more'));
});

// ---------- dialog and toast ----------

/** Open a dialog and wait for it. Resolves to read(), or null on cancel. */
function ask(d, read) {
  const from = document.activeElement, ring = byKeys;
  d.returnValue = 'cancel';
  d.showModal();
  const first = d.querySelector('input:not([hidden])');
  first.focus();
  first.select();
  first.scrollLeft = 0; // a long address shows its site, not its end
  d.querySelector('[value=cancel]').onclick = () => d.close('cancel');
  return new Promise(done => {
    d.onclose = () => {
      document.activeElement?.blur(); // the browser has already refocused it, with a ring
      if (from?.isConnected && from !== document.body) from.focus({ focusVisible: ring, preventScroll: true });
      done(d.returnValue === 'ok' ? read() : null);
    };
  });
}

/** Ask for a name; also for a web address and where to keep it, if those are given. */
function sheet({ title, name = '', ok = 'Save', max = 60, url: address, where }) {
  const d = $('#sheet');
  const [site, input] = d.querySelectorAll('input[type=text]');
  const oops = d.querySelector('.oops');
  d.querySelector('h2').textContent = title;
  d.querySelector('.primary').textContent = ok;
  input.maxLength = Math.max(max, name.length);
  input.value = name;
  input.placeholder = address === undefined ? 'Name' : 'Name (optional)';
  site.hidden = address === undefined;
  site.value = address || '';
  site.oninput = () => {
    oops.hidden = true;
    if (input.value === name) input.value = ''; // the name was for the page that was here
  };
  oops.hidden = true;
  const guess = () => (/^[a-z0-9-]+$/i.test(site.value.trim()) ? `Did you mean ${site.value.trim().toLowerCase()}.com?` : 'That does not look like a web address.');
  const place = d.querySelector('.where');
  place.hidden = !where;
  if (where) {
    place.querySelector('[value=here] + span').textContent = where.name;
    place.querySelector(`[value=${where.everywhere ? 'all' : 'here'}]`).checked = true;
  }
  d.querySelector('form').onsubmit = e => {
    if (site.hidden || toUrl(site.value)) return;
    e.preventDefault();
    setText(oops, guess());
    oops.hidden = false;
    site.focus();
  };
  return ask(d, () => ({ name: input.value.trim(), ...(address !== undefined && { url: site.value.trim(), everywhere: place.querySelector('[value=all]').checked }) }));
}

/** Name a space and choose its look, shown on the sidebar as you go. */
async function editLook({ title, name = '', theme, icon: glyph, ok = 'Save' }) {
  const d = $('#look');
  const field = d.querySelector('.field'), input = d.querySelector('input');
  let t = structuredClone(theme), at = 0;
  d.querySelector('h2').textContent = title;
  d.querySelector('.primary').textContent = ok;
  input.value = name;

  // The icon follows the name until you choose one.
  const pick = d.querySelector('.pick'), grid = d.querySelector('.icons');
  let chosen = glyph;
  const drawIcon = () => {
    const now = chosen || guessIcon(input.value.trim());
    pick.replaceChildren(spaceIcon(now));
    for (const b of grid.children) b.setAttribute('aria-checked', b.value === now);
  };
  const unfold = on => { grid.hidden = !on; pick.setAttribute('aria-expanded', on); };
  grid.replaceChildren(...Object.entries(ICONS).map(([k, [label]]) => {
    const b = el('button', '', { type: 'button', value: k, title: label });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', label);
    b.append(spaceIcon(k));
    b.onclick = () => { chosen = k; drawIcon(); unfold(false); input.focus(); };
    return b;
  }));
  pick.onclick = () => unfold(grid.hidden);
  input.oninput = drawIcon;
  unfold(false);
  drawIcon();

  const show = () => {
    const dark = isDark(t);
    d.style.colorScheme = dark ? 'dark' : 'light';
    reconcile(field, t.colors.map((c, i) => ({ c, i })), x => String(x.i), () => el('button', 'spot', { type: 'button' }), (n, { c, i }) => {
      n.style.left = `${(c.h / 360) * 100}%`;
      n.style.top = `${(1 - c.v) * 100}%`;
      n.style.background = `oklch(.76 ${0.125 * c.v} ${c.h})`;
      n.classList.toggle('on', i === at);
      n.setAttribute('aria-label', `Color ${i + 1}: hue ${Math.round(c.h)}, vividness ${Math.round(c.v * 100)}%. Arrow keys change it.`);
    });
    d.querySelector('.less').disabled = t.colors.length < 2;
    d.querySelector('.more').disabled = t.colors.length >= MAX_COLORS;
    d.querySelector('.depth').value = t.depth;
    d.querySelector('.amount').value = t.amount;
    d.querySelector('.amount').disabled = t.texture === 'none';
    d.querySelector(`[name=look][value=${t.look}]`).checked = true;
    for (const b of d.querySelectorAll('.textures button')) b.setAttribute('aria-checked', b.value === t.texture);
    setText(d.querySelector('.which'), textureName(t.texture));
    tryOut(cleanTheme(t));
  };

  const put = e => {
    const b = field.getBoundingClientRect();
    const part = (v, size) => Math.min(1, Math.max(0, v / size));
    t.colors[at] = { h: Math.min(359.9, part(e.clientX - b.x, b.width) * 360), v: 1 - part(e.clientY - b.y, b.height) };
    show();
  };
  field.onpointerdown = e => {
    const spot = e.target.closest('.spot');
    if (spot) at = spot.item.i;
    field.setPointerCapture(e.pointerId);
    field.moving = true;
    if (spot) show(); else put(e);
    e.preventDefault();
    field.children[at].focus({ focusVisible: false });
  };
  field.onpointermove = e => { if (field.moving) put(e); };
  field.onpointerup = field.onpointercancel = () => { field.moving = false; };
  field.onkeydown = e => {
    const i = e.target.item?.i;
    const [dh, dv] = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[e.key] || [];
    if (i === undefined || dh === undefined) return;
    e.preventDefault();
    at = i;
    const c = t.colors[i];
    t.colors[i] = { h: (c.h + dh + 360) % 360, v: Math.min(1, Math.max(0, c.v + dv)) };
    show();
  };
  d.onkeydown = e => { // Enter saves from anywhere; Space presses the control you are on
    if (e.key !== 'Enter' || e.target.closest('.buttons')) return;
    e.preventDefault();
    d.querySelector('.primary').click();
  };
  d.querySelector('.more').onclick = () => {
    const c = t.colors.at(-1);
    t.colors.push({ h: (c.h + 50) % 360, v: c.v });
    at = t.colors.length - 1;
    show();
  };
  d.querySelector('.less').onclick = () => { t.colors.splice(at, 1); at = Math.min(at, t.colors.length - 1); show(); };
  d.querySelector('.depth').oninput = e => { t.depth = Number(e.target.value); show(); };
  d.querySelector('.amount').oninput = e => { t.amount = Number(e.target.value); show(); };
  for (const r of d.querySelectorAll('[name=look]')) r.onchange = () => { t.look = r.value; show(); };

  const file = d.querySelector('[type=file]'), oops = d.querySelector('.oops');
  oops.hidden = true;
  d.querySelector('.textures').replaceChildren(...TEXTURES.map(x => {
    const b = el('button', x, { type: 'button', value: x, title: textureName(x) });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', textureName(x));
    if (x === 'picture') b.append(icon('picture'));
    else if (x !== 'none') { const s = el('span'); s.style.background = texture({ texture: x }, false)[0]; b.append(s); }
    b.onclick = () => {
      if (x === 'picture') { file.value = ''; file.click(); return; }
      t.texture = x;
      if (!t.amount) t.amount = 0.4;
      show();
    };
    return b;
  }));
  file.onchange = async () => {
    oops.hidden = true;
    try {
      const pic = await savePicture(file.files[0]);
      Object.assign(t, { texture: 'picture', pic, amount: Math.max(t.amount, 0.6) });
      show();
    } catch { oops.hidden = false; }
  };
  root.classList.add('trying'); // follow the pointer without easing
  show();
  const v = await ask(d, () => ({ name: input.value.trim(), theme: cleanTheme(t), icon: chosen || guessIcon(input.value.trim()) }));
  trial = null;
  requestAnimationFrame(() => root.classList.remove('trying'));
  if (!v) { drawLooks(); follow(); }
  return v;
}

/** Shrink a picture to what a sidebar needs and keep it on this computer. */
async function savePicture(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1100 / Math.max(img.width, img.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await c.convertToBlob({ type: 'image/webp', quality: 0.82 });
  const data = await new Promise((yes, no) => { const r = new FileReader(); r.onload = () => yes(r.result); r.onerror = no; r.readAsDataURL(blob); });
  const id = crypto.randomUUID().slice(0, 8);
  await chrome.storage.local.set({ [`pic:${id}`]: data });
  pics.set(id, data);
  return id;
}

// The background keeps what can be undone and says which one to offer, so an
// offer survives hiding the sidebar. A plain message covers it for a moment.
let toastTimer, plainUntil = 0, offered = null;

function say(text, withUndo, ms) {
  const t = $('#toast');
  setText(t.querySelector('span'), text);
  t.querySelector('button').hidden = !withUndo;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; offered = null; showOffer(); }, ms);
}
function toast(text, ms = 2500) {
  plainUntil = Date.now() + Math.min(ms, 2500); // a long message still makes way for an undo
  offered = null;
  say(text, false, ms);
}
function showOffer() {
  if (Date.now() < plainUntil - 20) return;
  const o = state?.offer;
  const left = o ? o.until - Date.now() : 0;
  if (left < 300) {
    if (offered) { clearTimeout(toastTimer); $('#toast').hidden = true; offered = null; }
  } else if (offered !== o.id + o.text) { offered = o.id + o.text; say(o.text, true, left); }
}
async function undo(any) {
  clearTimeout(toastTimer);
  $('#toast').hidden = true;
  offered = null;
  plainUntil = Date.now() + 700; // so a double click cannot undo two things
  setTimeout(showOffer, 720);
  const text = await act('undo', { any });
  if (any && text) toast(`Undone: ${text}`);
}
$('#toast button').onclick = () => undo(false);

// ---------- drag and drop ----------

let drop = null;
function clearMarks() {
  document.querySelectorAll('.before,.after,.into').forEach(n => n.classList.remove('before', 'after', 'into'));
  drop = null;
}
function mark(node, cls, run) { node.classList.add(cls); drop = run; }

track.addEventListener('dragstart', e => {
  const row = e.target.closest?.('.row');
  if (!row?.item) return e.preventDefault();
  drag = row.item;
  root.classList.add('grabbing');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', drag.url || drag.title);
  setTimeout(() => row.classList.add('dragged'));
});

$('#everywhere').addEventListener('dragstart', e => {
  const tile = e.target.closest?.('.tile');
  if (!tile?.item) return e.preventDefault();
  drag = tile.item;
  root.classList.add('grabbing');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', drag.url);
  setTimeout(() => tile.classList.add('dragged'));
});

/** Work out what a drop at this point would do. */
function aim(e) {
  const spaceId = currentId();
  const at = s => e.target.closest?.(s);
  const isTab = drag.kind === 'tab';
  const isFav = drag.kind === 'fav';
  if (at('#everywhere')) {
    if (drag.kind === 'folder' || (isFav && !drag.fav)) return;
    const keep = index => (isFav ? act('moveFavorite', { favId: drag.fav, index })
      : isTab ? act('addFavorite', { tabId: drag.id, index }) : act('addFavorite', { pinId: drag.id, tabId: drag.tab?.id, spaceId, index }));
    const tile = at('.tile');
    if (!tile?.item.fav) return mark($('#everywhere'), 'into', () => keep(undefined));
    if (tile.item.key === drag.key) return;
    const box = tile.getBoundingClientRect(), left = e.clientX < box.left + box.width / 2;
    return mark(tile, left ? 'before' : 'after', () => keep(tile.item.index + (left ? 0 : 1)));
  }
  if (isFav && !drag.fav) { // a tab Chrome has pinned
    const row = at('.tabs, .row.new');
    if (row) mark($('.page:not([inert]) .row.new'), 'after', () => dropFav(drag));
    return;
  }
  const placePin = where => (isTab
    ? act('pin', { tabId: drag.id, spaceId, ...where })
    : isFav ? act('pinFavorite', { favId: drag.fav, tabId: drag.tab?.id, spaceId, to: where })
    : act('movePin', { pinId: drag.id, spaceId, ...where }));
  if (at('.dot')) {
    const space = at('.dot').item, item = drag;
    if (isFav) mark(at('.dot'), 'into', () => act('pinFavorite', { favId: item.fav, tabId: item.tab?.id, spaceId: space.id }));
    else if (space.id !== spaceId && drag.kind !== 'folder') mark(at('.dot'), 'into', () => (isTab ? sendTab : sendPin)(item, space));
    return;
  }
  // The whole pinned area takes a drop: the space's name puts it first, the line
  // last, "Add a website" stands for an empty list, and a gap counts as the row nearest to it.
  const { pins } = here();
  const end = pin => (pin ? { parentId: pin.parentId, index: pin.index } : {});
  if (at('.title')) {
    const first = shown.querySelector('.pins .row');
    if (pins[0]?.id === drag.id) return;
    shown.querySelector('.pins').scrollTop = 0; // so the mark at the top is in sight
    return mark(first || shown.querySelector('.hint'), first ? 'before' : 'into', () => placePin(end(pins[0])));
  }
  if (at('.hint')) return mark(at('.hint'), 'into', () => placePin({}));
  if (at('.split')) {
    if (isTab || isFav) mark(at('.split'), 'into', () => placePin(pins.length ? { parentId: pins.at(-1).parentId, index: pins.at(-1).index + 1 } : {}));
    return;
  }
  const far = r => { const b = r.getBoundingClientRect(); return Math.max(b.top - e.clientY, e.clientY - b.bottom); };
  const row = at('.row') || (at('.pins') && [...at('.pins').querySelectorAll('.row')].sort((a, b) => far(a) - far(b))[0]);
  if (!row || row.item?.key === drag.key) return;
  if (row.closest('.tabs') || row.classList.contains('new')) {
    if (drag.kind === 'pin') return mark(row, 'after', () => unpin(drag));
    if (isFav) return mark(row, 'after', () => dropFav(drag));
    if (!isTab) return;
    if (!row.item) return mark(row, 'after', () => act('moveTab', { tabId: drag.id, spaceId, aboveId: null }));
    const box = row.getBoundingClientRect();
    const top = e.clientY < box.top + box.height / 2;
    const aboveId = top ? row.previousElementSibling?.item.id ?? null : row.item.id;
    return mark(row, top ? 'before' : 'after', () => aboveId !== drag.id && act('moveTab', { tabId: drag.id, spaceId, aboveId }));
  }
  const { item } = row;
  const box = row.getBoundingClientRect();
  if (isTab && (item.kid || item.kind === 'pin')) {
    const part = (e.clientY - box.top) / box.height;
    const nest = aboveId => act('nest', { tabId: drag.id, pinId: item.kid || item.id, spaceId, aboveId });
    const last = here().kids[item.id]?.findLast(t => t.id !== drag.id)?.id ?? null;
    if (item.kid) {
      const above = part < 0.5 ? row.previousElementSibling?.item : item;
      return mark(row, part < 0.5 ? 'before' : 'after', () => nest(above?.kid ? above.id : null));
    }
    if (part > 0.25 && part < 0.75) return mark(row, 'into', () => nest(last));
  }
  // Below a nested tab means below the pin it belongs to.
  const y = item.kid ? 1 : (e.clientY - box.top) / box.height;
  if (item.kind === 'folder' && y > 0.25 && (y < 0.75 || item.isOpen)) {
    mark(row, 'into', () => { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 600); return placePin({ parentId: item.id, index: 0 }); });
  } else {
    const { parentId, index: i } = item.node;
    mark(row, y < 0.5 ? 'before' : 'after', () => placePin({ parentId, index: y < 0.5 ? i : i + 1 }));
  }
}
addEventListener('dragover', e => {
  if (!drag) return;
  clearMarks();
  aim(e);
  if (drop) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
});
addEventListener('drop', e => {
  if (!drop) return;
  e.preventDefault();
  drop();
  endDrag(); // what was dragged may be gone already, and then no dragend comes
});
addEventListener('dragend', endDrag);
function endDrag() {
  root.classList.remove('grabbing');
  clearMarks();
  drag = null;
  document.querySelectorAll('.dragged').forEach(n => n.classList.remove('dragged'));
  refresh();
}

// ---------- start ----------

for (const [api, names] of [
  [chrome.tabs, ['onCreated', 'onUpdated', 'onRemoved', 'onActivated', 'onMoved', 'onAttached', 'onDetached', 'onReplaced']],
  [chrome.tabGroups, ['onCreated', 'onUpdated', 'onRemoved', 'onMoved']],
  [chrome.bookmarks, ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered']],
  [chrome.storage, ['onChanged']],
  [chrome.windows, ['onBoundsChanged']],
]) for (const n of names) api[n]?.addListener(n === 'onUpdated' && api === chrome.tabs ? (id, change, tab) => { if (tab.windowId === windowId) soon(); } : soon);
let sized;
addEventListener('resize', () => { sized ??= requestAnimationFrame(() => {
  sized = undefined;
  if (!track.children.length) return;
  shown?.querySelectorAll('.pins, .tabs').forEach(edges);
  measureUp();
  if (!moving) show(shown, shown);
  follow();
  fitDots();
  showCurrent(true);
  begin();
}); });

// The edge of the page asks whether this window already has the sidebar open.
if (!inPage) chrome.runtime.onMessage.addListener((m, from, reply) => { if (m?.type === 'here?' && m.windowId === windowId) reply(!document.hidden && (innerWidth || true)); });

// Chrome gives the keyboard to a sidebar it opens. When that only came back after
// full screen, your keys are still meant for the page, a video's shortcuts say.
// So pass them on until you click in here.
if (!inPage) chrome.storage.session.get('lend').then(({ lend }) => {
  if (lend?.windowId !== windowId || Date.now() - lend.at > 4000) return;
  const stop = new AbortController();
  addEventListener('pointerdown', () => stop.abort(), { capture: true, signal: stop.signal });
  for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
    if (e.key === 'Tab') return stop.abort(); // you are finding your way around in here
    if (document.activeElement !== document.body || e.metaKey || e.ctrlKey || !state?.active) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const { key, code, keyCode, shiftKey, altKey, repeat } = e;
    chrome.tabs.sendMessage(state.active.id, { key: { type, key, code, keyCode, which: keyCode, shiftKey, altKey, repeat } }).catch(() => {});
  }, { capture: true, signal: stop.signal });
});

// The menu on the extension's toolbar icon opens Chrome's own pages; say what to do there.
chrome.storage.session.onChanged.addListener(c => { if (c.hint?.newValue) toast(c.hint.newValue.text, 15000); });

/** Keep the last picture of this window, so opening the sidebar paints at once. */
const SHAPE = 3; // bump when the snapshot changes shape
function remember() { saved.last = JSON.stringify({ windowId, state, shape: SHAPE }); }

// Inside a web page this is the sidebar that slides out (edge.js). It needs a
// pass from the background worker, or any page could put it on show.
if (inPage) {
  parent.postMessage({ spaces: 'ready' }, '*'); // first of all, so it is there before the frame counts as loaded
  const ok = await chrome.runtime.sendMessage({ type: 'claim', token: location.hash.slice(1).split('|')[0] }).then(r => r?.value, () => false);
  if (!ok) { document.body.remove(); throw new Error('Not opened by the extension.'); }
  root.classList.add('inpage');
  // Standing in for the docked one after full screen: any click in it is enough for Chrome to open that again.
  if (location.hash.split('|')[3] === 'stay') addEventListener('click', () => { chrome.sidePanel.open({ windowId }).catch(() => {}); }, true);
  // Keep it out while something in it is open or being dragged.
  let told = 'free';
  const tell = () => {
    const now = drag || document.querySelector('dialog[open]') || !$('#menu').hidden ? 'hold' : 'free';
    if (now !== told) parent.postMessage({ spaces: told = now }, '*');
  };
  new MutationObserver(tell).observe(document.body, { subtree: true, attributeFilter: ['open', 'hidden', 'class'] });
}
windowId = (await chrome.windows.getCurrent()).id;
if (inPage) {
  // Drawn while still out of sight, as it will be once you get there. What was
  // on screen last time would flash first.
  const ahead = location.hash.split('|')[1];
  try {
    state = await call('state');
    const s = ahead && state.spaces.find(x => x.id === ahead);
    if (s) { state.current = s.id; setActive(state, s.last); }
    render();
    const file = $('#looks .seen i')?.style.background.match(/textures\/[a-z]+\.webp/)?.[0]; // its texture too
    if (file) await new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = file; }); // no timers here: they crawl in a hidden page
  } catch { /* already shown */ }
  document.addEventListener('visibilitychange', soon);
  parent.postMessage({ spaces: 'drawn' }, '*');
  // Two frames after it was asked, what we drew is really on screen.
  const painted = () => requestAnimationFrame(() => requestAnimationFrame(() => parent.postMessage({ spaces: 'painted' }, '*')));
  addEventListener('message', e => { if (e.source === parent && e.data?.spaces === 'painted?') painted(); });
  painted();
} else try {
  const last = JSON.parse(saved.last);
  if (last.windowId === windowId && last.shape === SHAPE) { state = last.state; render(); }
} catch { /* first time */ }
refresh();
