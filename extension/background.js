import { HOME, HOME_NAME, COLORS, SETTLE, uniqueName, sameUrl, sameSite, siteName, toUrl, isBlankUrl, isNewTab, isSpare, matchPins, syncGroups } from './lib.js';
import { ICONS, iconOf } from './icons.js';
import { cleanTheme, nearestColor, themeOf, plainTheme, freshHue, backdrop, texture } from './theme.js';

// How it maps onto Chrome:
//   space        = a tab group with the same name ("Unspaced", id HOME = tabs in no group)
//   pinned items = bookmarks in the space's folder (Unspaced = the bookmarks bar)
//   favorites    = bookmarks in the Favorites folder, opened as Chrome-pinned tabs
//   nested tabs  = tabs opened from a pinned item that are still on its site
// Spaces live in storage.local. Anything keyed by a tab, group or window id
// lives in storage.session, because Chrome changes those ids on restart.

const ROOT_FOLDER = 'Sidebar Spaces';
const FAVORITES = 'Favorites';
const newId = () => crypto.randomUUID().slice(0, 8);
const quiet = p => Promise.resolve(p).catch(() => undefined);

// ---------- state ----------

const emptySession = () => ({
  current: {},   // windowId -> space id
  active: {},    // windowId -> last active tab id
  lastTab: {},   // "windowId:spaceId" -> tab id
  groupMap: {},  // see lib.syncGroups
  pinTabs: {},   // tab id -> bookmark id
  kids: {},      // tab id -> bookmark it is nested under
  kin: {},       // tab id -> {pin, sites} it was opened from, until its address is known
  past: [],      // pinned and nested tabs of the last session, waiting for their tabs
  pastUntil: 0,
  blank: [],     // new-tab pages we opened just to fill an empty space
  windowAt: {},  // windowId -> when it opened
  home: {},      // tab id -> address a pinned tab first settled on, after any redirect
  naming: {},    // tab id -> bookmark waiting for the page's title
  loose: {},     // fresh tabs that belong at the top
  undos: [],     // what can be undone, newest last
  alias: {},     // ids of closed tabs and removed bookmarks -> ids they came back with
  closing: {},   // tab id -> what to remember if it really closes
  made: {},      // tabs we opened and filed ourselves, until Chrome has announced them
  fresh: {},     // tab id -> space it was opened from, until it is filed there
});

let queue = Promise.resolve();

/** Run fn with loaded state, one at a time, and save whatever it changed. */
function withState(fn) {
  const run = queue.then(async () => {
    const [{ spaces: saved, retired = [], favId = null, nest = {} }, { live }] = await Promise.all([
      chrome.storage.local.get(['spaces', 'retired', 'favId', 'nest']), chrome.storage.session.get('live')]);
    const st = { spaces: saved || [{ id: HOME, name: HOME_NAME, color: 'grey' }], retired, favId, nest, ...emptySession(), ...live };
    if (!live) Object.assign(st, { past: Object.values(nest), pastUntil: Date.now() + 60000, nest: {} });
    const before = JSON.stringify(st);
    const wasSaved = !!saved;
    try {
      await syncSpaces(st);
      if (st.past.length) await rejoin(st);
      settleHome(st);
      if (!wasSaved) { // first run: keep the groups you already have
        for (const s of st.spaces) if (!s.unnamed) delete s.auto;
        await adoptFolders(st);
      }
      return await fn(st);
    } finally {
      if (!wasSaved || JSON.stringify(st) !== before) {
        const { spaces, retired, favId, nest, ...rest } = st;
        const nested = st.past.length ? { ...nest, ...Object.fromEntries(st.past.map((p, i) => [`past${i}`, p])) } : nest;
        await Promise.all([chrome.storage.local.set({ spaces, retired, favId, nest: nested }), chrome.storage.session.set({ live: { ...rest, nest } })]);
      }
    }
  });
  queue = run.catch(() => {});
  return run;
}

/** Unspaced is always the leftmost, under its own name. */
function settleHome(st) {
  const s = space(st, HOME);
  if (s.name !== HOME_NAME) s.name = uniqueName(HOME_NAME, st.spaces, HOME);
  if (st.spaces[0] !== s) st.spaces = [s, ...st.spaces.filter(x => x !== s)];
}

async function syncSpaces(st) {
  const groups = await chrome.tabGroups.query({});
  const names = new Map(st.spaces.map(s => [s.id, s.name]));
  const { push, again } = syncGroups(groups, st.spaces, st.groupMap, newId, Date.now(), Date.now() - startedAt < 15000);
  for (const u of push) await quiet(chrome.tabGroups.update(u.id, { title: u.title, color: u.color }));
  for (const s of st.spaces) if (names.has(s.id) && names.get(s.id) !== s.name) await renameFolder(s);
  if (again) {
    clearTimeout(resync);
    resync = setTimeout(() => run(async () => {}), SETTLE + 50);
  }
}
let resync;
let startedAt = 0;

/** Tab ids change on restart, so find last session's pinned and nested tabs by address. */
async function rejoin(st) {
  if (Date.now() > st.pastUntil) { st.past = []; return; }
  for (const t of await chrome.tabs.query({})) {
    if (st.kids[t.id] || st.pinTabs[t.id]) continue;
    const i = st.past.findIndex(p => p.url === (t.url || t.pendingUrl));
    if (i < 0) continue;
    const [p] = st.past.splice(i, 1);
    st[p.kid ? 'kids' : 'pinTabs'][t.id] = p.pin;
    if (p.home) st.home[t.id] = p.home;
    note(st, t);
  }
}
/** Remember what a tab belongs to, for the next start. */
function note(st, tab) {
  const kid = st.kids[tab.id], pin = now(st, kid || st.pinTabs[tab.id]);
  const home = st.home[tab.id];
  const url = tab.url || tab.pendingUrl;
  if (pin && url) st.nest[tab.id] = { pin, url, ...(kid && { kid: true }), ...(home && { home }) }; else delete st.nest[tab.id];
}

/** Bookmark folders that came from another computer, or from before, become spaces. */
async function adoptFolders(st) {
  const root = await rootFolder(false);
  if (!root) return;
  await favFolder(st, false);
  const taken = new Set([...st.retired, st.favId, ...st.spaces.map(s => s.folderId)]);
  for (const n of await chrome.bookmarks.getChildren(root)) {
    if (n.url || !n.title || taken.has(n.id) || st.spaces.some(s => s.name === n.title && !s.folderId)) continue;
    const theme = { ...plainTheme('blue'), colors: [{ h: freshHue(st.spaces.map(themeOf)), v: 0.6 }] };
    st.spaces.push({ id: newId(), name: uniqueName(n.title, st.spaces), color: nearestColor(theme), theme, folderId: n.id });
  }
}

const space = (st, id) => st.spaces.find(s => s.id === id);

function need(st, id) {
  const s = space(st, id);
  if (!s) throw new Error('That space no longer exists.');
  return s;
}

/** Space id of a tab, or null for Chrome-pinned tabs, which show in every space. */
function spaceOf(st, tab) {
  if (tab.pinned) return null;
  if (st.fresh[tab.id]) return st.fresh[tab.id];
  if (tab.groupId === -1) return HOME;
  return st.groupMap[tab.groupId]?.space ?? HOME;
}

async function currentSpace(st, windowId) {
  if (space(st, st.current[windowId])) return st.current[windowId];
  const [tab] = await chrome.tabs.query({ windowId, active: true });
  return (st.current[windowId] = (tab && spaceOf(st, tab)) || HOME);
}

// ---------- tabs and spaces ----------

/** Chrome refuses edits while the user is dragging a tab, so try a few times. */
async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 5 || !/cannot be edited|dragging/i.test(e.message)) throw e;
      await new Promise(r => setTimeout(r, 120));
    }
  }
}

async function assign(st, tab, spaceId) {
  delete st.fresh[tab.id];
  if (tab.pinned) tab = await chrome.tabs.update(tab.id, { pinned: false });
  if (spaceOf(st, tab) === spaceId) return;
  if (spaceId === HOME) { await retry(() => chrome.tabs.ungroup(tab.id)); return; }
  const s = need(st, spaceId);
  const groups = await chrome.tabGroups.query({ windowId: tab.windowId });
  const mine = groups.find(g => st.groupMap[g.id]?.space === spaceId);
  if (mine) { await retry(() => chrome.tabs.group({ groupId: mine.id, tabIds: [tab.id] })); return; }
  const id = await retry(() => chrome.tabs.group({ createProperties: { windowId: tab.windowId }, tabIds: [tab.id] }));
  st.groupMap[id] = { space: spaceId, title: s.name, color: s.color, at: 0 };
  await chrome.tabGroups.update(id, { title: s.name, color: s.color });
}

const spare = t => isSpare(t.url || t.pendingUrl);
const inSpace = async (st, windowId, spaceId) =>
  (await chrome.tabs.query({ windowId })).filter(t => spaceOf(st, t) === spaceId && !spare(t));

/**
 * Keep one spare tab ready in the space on screen: our own light page (spare.html).
 * An empty space shows it at once, where Google's new tab page took a while and
 * hundreds of MB. And closing the last tab never empties the group (Chrome would
 * ask whether to delete it) or the window (Chrome would close). It sits first,
 * where Chrome only goes when nothing else is left.
 */
let hurry = 0; // until when: a spare tab itself was closed a moment ago
async function keepSpare(st, windowId) {
  if (!await isNormal(windowId)) return;
  const id = st.current[windowId];
  if (!space(st, id)) return;
  const all = (await chrome.tabs.query({ windowId })).filter(t => spaceOf(st, t) === id);
  if (!all.length) return;
  // One on screen is in use, so it needs another behind it. While tabs are being closed in a hurry, two.
  const waiting = all.filter(t => spare(t) && !t.active), want = Date.now() < hurry ? 2 : 1;
  for (const t of waiting.slice(want)) quiet(chrome.tabs.remove(t.id));
  for (let n = waiting.length; n < want; n++) await makeSpare(st, windowId, id, false);
  const mine = waiting[0];
  if (!mine) return;
  if (mine.index === all[0].index) return;
  await quiet(chrome.tabs.move(mine.id, { index: all[0].index }));
  const t = await quiet(chrome.tabs.get(mine.id));
  if (t && spaceOf(st, t) !== id) await assign(st, t, id);
}
/**
 * Chrome closes our own pages when the extension is reloaded, updated or turned
 * off, the spare tabs among them. Without this, closing the last tab after that
 * would close the window.
 */
const spareEverywhere = () => run(async st => {
  for (const { id } of await chrome.windows.getAll({ windowTypes: ['normal'] })) {
    await currentSpace(st, id);
    await keepSpare(st, id);
  }
});
async function makeSpare(st, windowId, spaceId, active) {
  const first = (await chrome.tabs.query({ windowId })).find(t => spaceOf(st, t) === spaceId);
  const t = await chrome.tabs.create({ windowId, url: chrome.runtime.getURL('spare.html'), active, ...(first && { index: first.index }) });
  st.made[t.id] = true;
  await assign(st, t, spaceId);
  return t;
}

/** Move a tab within its space; `to` is the strip index it should end up at. */
async function place(st, tabId, spaceId, to) {
  const tab = await chrome.tabs.get(tabId);
  if (to !== tab.index) await retry(() => chrome.tabs.move(tabId, { index: to }));
  await assign(st, await chrome.tabs.get(tabId), spaceId); // a move can knock a tab out of its group
}

/** New tabs go first, like Arc. */
async function toTop(st, tabId, spaceId) {
  const first = (await inSpace(st, (await chrome.tabs.get(tabId)).windowId, spaceId))[0];
  if (first && first.id !== tabId) await place(st, tabId, spaceId, first.index);
}

/** Put a tab directly under another one in the space, or at the top. */
async function under(st, tabId, spaceId, aboveId) {
  const tab = await chrome.tabs.get(tabId);
  const above = aboveId && (await inSpace(st, tab.windowId, spaceId)).find(t => t.id === aboveId);
  if (above) await place(st, tabId, spaceId, above.index + (tab.index > above.index ? 1 : 0));
  else await toTop(st, tabId, spaceId);
}

/** Expand the current space's group and fold the others away. */
async function fold(st, windowId) {
  const groups = await chrome.tabGroups.query({ windowId });
  for (const g of groups) {
    const collapsed = st.groupMap[g.id]?.space !== st.current[windowId];
    if (g.collapsed !== collapsed) await quiet(chrome.tabGroups.update(g.id, { collapsed }));
  }
}

async function openTab(st, windowId, spaceId, url, active = true) {
  const tab = await chrome.tabs.create({ windowId, active, ...(url && { url }) });
  st.made[tab.id] = true;
  await assign(st, tab, spaceId);
  await toTop(st, tab.id, spaceId);
  st.lastTab[`${windowId}:${spaceId}`] = tab.id;
  if (active) st.active[windowId] = tab.id;
  return tab;
}

/**
 * Put the spare tab of a space on screen. `from`: the tab that was there when
 * this began; if another has come up since, you are ahead of us, so leave it.
 */
async function enterEmpty(st, windowId, spaceId, from) {
  const ready = (await chrome.tabs.query({ windowId })).find(t => spare(t) && spaceOf(st, t) === spaceId) || await makeSpare(st, windowId, spaceId, false);
  const [now] = await chrome.tabs.query({ windowId, active: true });
  if (from === undefined || now?.id === from) {
    st.active[windowId] = ready.id;
    await quiet(chrome.tabs.update(ready.id, { active: true }));
  }
  tidySoon(windowId);
}

/** The tab a space returns to: the last one used there. */
function lastUsed(st, windowId, spaceId, mine) {
  mine = mine.filter(t => !isBlankUrl(t.pendingUrl || t.url) || t.pinned); // an unused new tab is not worth going back to
  return mine.find(t => t.id === st.lastTab[`${windowId}:${spaceId}`])
    || [...mine].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}

/** Show a space's most recent tab, or the spare one if it has none. */
async function enter(st, windowId, spaceId, from) {
  const mine = await inSpace(st, windowId, spaceId);
  const target = lastUsed(st, windowId, spaceId, mine);
  if (target) {
    await chrome.tabs.update(target.id, { active: true });
    st.active[windowId] = target.id;
    st.lastTab[`${windowId}:${spaceId}`] = target.id;
  } else {
    await enterEmpty(st, windowId, spaceId, from);
  }
}

/**
 * Close tabs without waiting on any that ask "Leave site?": if the answer is
 * Stay, Chrome never reports back. Returns the ids that really closed.
 */
async function shut(ids) {
  const each = ids.map(id => quiet(chrome.tabs.remove(id)));
  await Promise.race([Promise.all(each), new Promise(r => setTimeout(r, 400))]);
  const left = new Set((await chrome.tabs.query({})).map(t => t.id));
  return ids.filter(id => !left.has(id));
}

/** You did something with this space here, so it is no longer just a mirror of a Chrome group. */
function adopt(s) {
  if (s.unnamed) s.name = s.label || s.name;
  delete s.unnamed; delete s.label; delete s.auto;
}

/** Close new-tab pages that were left without being used. */
async function sweep(st) {
  const keep = [], drop = [], extra = [], have = new Set();
  for (const tab of await chrome.tabs.query({})) {
    if (spare(tab) && !tab.active) { // one waiting in each space is enough
      const id = spaceOf(st, tab), at = `${tab.windowId}:${id}`;
      if (st.current[tab.windowId] === id) continue; // keepSpare sees to the one on screen
      if (have.has(at)) extra.push(tab.id); else have.add(at);
      continue;
    }
    if (tab.pinned || !isNewTab(tab.pendingUrl || tab.url) || st.fresh[tab.id]) continue;
    if (tab.active) keep.push(tab.id); else drop.push(tab.id);
  }
  st.blank = keep;
  if (drop.length) await shut(drop);
  if (extra.length) quiet(chrome.tabs.remove(extra));
}

const isNormal = async windowId => (await quiet(chrome.windows.get(windowId)))?.type === 'normal';

async function switchTo(st, windowId, spaceId) {
  need(st, spaceId);
  if (await currentSpace(st, windowId) === spaceId) return;
  delete st.windowAt[windowId]; // someone is using this window, so it is not being restored
  st.current[windowId] = spaceId;
  const [from] = await chrome.tabs.query({ windowId, active: true });
  await enter(st, windowId, spaceId, from?.id);
  await sweep(st);
  tidySoon(windowId);
}

/**
 * Folding groups makes Chrome animate its own tab strip, and that made our
 * slide stutter. Nothing depends on it, so wait until the slide is over.
 */
const tidying = new Map();
function tidySoon(windowId) {
  clearTimeout(tidying.get(windowId));
  tidying.set(windowId, setTimeout(() => {
    tidying.delete(windowId);
    run(async st => { await fold(st, windowId); await keepSpare(st, windowId); });
  }, 420));
}

async function step(st, windowId, dir) {
  const i = st.spaces.findIndex(s => s.id === st.current[windowId]);
  const next = st.spaces[i + dir];
  if (next) await switchTo(st, windowId, next.id);
}

/** prevClosed: whether the tab that was active is known to have closed first. */
async function onActivated(st, { tabId, windowId }, prevClosed = () => false) {
  const tab = await quiet(chrome.tabs.get(tabId));
  if (!tab?.active || tab.windowId !== windowId || !await isNormal(windowId)) return;
  if (st.fresh[tabId]) return; // about to be filed into the current space, then handled
  const prev = st.active[windowId];
  st.active[windowId] = tabId;
  const here = spaceOf(st, tab);
  if (spare(tab)) {
    const cur = st.current[windowId];
    // Chrome came here because a tab was closed: go to one of your tabs instead, if any are left.
    if (prev && prev !== tabId && prevClosed(prev) && space(st, cur)) {
      hurry = Date.now() + 2500;
      setTimeout(() => run(st => keepSpare(st, windowId)), 2700); // then back to one
      if (cur !== here || (await inSpace(st, windowId, cur)).length) await enter(st, windowId, cur);
    } else st.current[windowId] = here || HOME;
    await keepSpare(st, windowId); // at once: the next Command-W may be on its way
    await sweep(st);
    tidySoon(windowId);
    return;
  }
  const cur = st.current[windowId];
  if (!here) {
    // Closing a tab made Chrome jump to a favorite. Go back to the space instead.
    if (space(st, cur) && prev && prev !== tabId && prevClosed(prev)) await enter(st, windowId, cur);
    else await sweep(st);
    return;
  }
  if (cur && cur !== here && space(st, cur) && prev && prev !== tabId) {
    if (prevClosed(prev)) {
      // Closing a tab made Chrome jump to a neighbour in another space. Stay put.
      await enter(st, windowId, cur);
      await fold(st, windowId);
      return;
    }
  }
  st.current[windowId] = here;
  st.lastTab[`${windowId}:${here}`] = tabId;
  await sweep(st);
  tidySoon(windowId);
}

/** Tabs opened with Chrome's own buttons and shortcuts join the current space. */
async function onCreated(st, { id: tabId, active }, at) {
  if (st.made[tabId]) { delete st.made[tabId]; return; }
  const tab = await quiet(chrome.tabs.get(tabId));
  if (!tab || tab.pinned) return;
  await fromPin(st, tab);
  if (tab.groupId !== -1) return;
  if (at - (st.windowAt[tab.windowId] || 0) < 3000) return; // Chrome is restoring this window
  if (!await isNormal(tab.windowId)) return;
  const cur = st.current[tab.windowId];
  if (!cur || !space(st, cur)) return;
  const loose = await isLoose(tab, active);
  if (cur !== HOME || loose) st.fresh[tabId] = cur;
  if (loose) st.loose[tabId] = true;
}

/** A tab opened from a pinned item, or from one nested under it, nests there while it is on the same site. */
async function fromPin(st, tab) {
  const from = tab.openerTabId;
  const pin = from && now(st, st.kids[from] || st.pinTabs[from]);
  if (!pin || isNewTab(tab.pendingUrl || tab.url)) return;
  const opener = await quiet(chrome.tabs.get(from));
  if (opener?.pinned) return; // favorites are in no space, so nothing nests there
  // A saved address may forward to another one (gmail.com does), so its real home counts too.
  const own = Object.keys(st.pinTabs).find(t => now(st, st.pinTabs[t]) === pin);
  st.kin[tab.id] = { pin, sites: [st.home[own], st.kids[from] && opener?.url].filter(Boolean) };
  await settleKin(st, tab, true);
}
async function settleKin(st, tab, guess) {
  const { pin: was, sites } = st.kin[tab.id] || {};
  const pin = now(st, was);
  const url = (guess && tab.pendingUrl) || tab.url;
  if (!pin || isBlankUrl(url)) return;
  if (!guess) delete st.kin[tab.id];
  const [node] = await quiet(chrome.bookmarks.get(pin)) || [];
  if (node?.url && [node.url, ...sites].some(u => sameSite(url, u))) st.kids[tab.id] = pin;
  else {
    delete st.kids[tab.id];
    if (!guess && !tab.pinned && !st.fresh[tab.id]) await toTop(st, tab.id, spaceOf(st, tab));
  }
  note(st, tab);
}

/** A tab you opened to use now, rather than one a page put next to itself or in the background. */
async function isLoose(tab, active) {
  if (!active) return false;
  const from = tab.openerTabId && await quiet(chrome.tabs.get(tab.openerTabId));
  return !from || isBlankUrl(tab.pendingUrl || tab.url) || from.index !== tab.index - 1;
}

async function fileFresh(st, tabId) {
  const to = st.fresh[tabId];
  if (!to) return;
  delete st.fresh[tabId];
  const tab = await quiet(chrome.tabs.get(tabId));
  if (!tab) return;
  if (!tab.pinned && tab.groupId === -1 && space(st, to)) {
    await assign(st, tab, to);
    if (st.loose[tabId]) await toTop(st, tabId, to);
    if (tab.active && isNewTab(tab.pendingUrl || tab.url)) st.blank.push(tabId);
  }
  delete st.loose[tabId];
  if (tab.active) await onActivated(st, { tabId, windowId: tab.windowId });
  else tidySoon(tab.windowId);
}

// ---------- pinned items (bookmarks) ----------

async function rootOf(type) {
  const roots = (await chrome.bookmarks.getChildren('0')).filter(n => n.folderType === type);
  for (const r of roots) if ((await chrome.bookmarks.getChildren(r.id)).length) return r;
  return roots[0] || { id: type === 'bookmarks-bar' ? '1' : '2' };
}

/** The bookmark folder behind a space. Created only when something is pinned. */
async function folderOf(st, s, create) {
  if (s.folderId) {
    const found = await quiet(chrome.bookmarks.get(s.folderId));
    if (found?.[0] && !found[0].url) return found[0].id;
  }
  if (s.id === HOME) return (await rootOf('bookmarks-bar')).id;
  const id = await ownFolder(st, s.name, create, s.name === FAVORITES && !st.favId ? await favFolder(st, false) : null);
  if (id) s.folderId = id;
  return id;
}
async function rootFolder(create) {
  const other = (await rootOf('other')).id;
  const root = (await chrome.bookmarks.getChildren(other)).find(n => !n.url && n.title === ROOT_FOLDER);
  return root?.id ?? (create ? (await chrome.bookmarks.create({ parentId: other, title: ROOT_FOLDER })).id : null);
}
/** Find or make one of our folders by name, leaving alone those of other and deleted spaces. */
async function ownFolder(st, title, create, not) {
  const root = await rootFolder(create);
  if (!root) return null;
  const taken = new Set([...st.retired, st.favId, not, ...st.spaces.map(x => x.folderId)]);
  const found = (await chrome.bookmarks.getChildren(root)).find(n => !n.url && n.title === title && !taken.has(n.id));
  return found?.id ?? (create ? (await chrome.bookmarks.create({ parentId: root, title })).id : null);
}
async function favFolder(st, create) {
  const found = st.favId && (await quiet(chrome.bookmarks.get(st.favId)))?.[0];
  if (found && !found.url) return found.id;
  st.favId = null;
  return (st.favId = await ownFolder(st, FAVORITES, create));
}
async function favorites(st) {
  const id = await favFolder(st, false);
  const tree = id && await quiet(chrome.bookmarks.getSubTree(id));
  return tree ? links(pinTree(tree[0].children || [])) : [];
}

function pinTree(nodes) {
  return nodes.filter(n => !n.url || !/^javascript:/i.test(n.url)).map(n => ({
    id: n.id, title: n.title, url: n.url, parentId: n.parentId, index: n.index,
    ...(n.children && { children: pinTree(n.children) }),
  }));
}
const links = nodes => nodes.flatMap(n => (n.children ? links(n.children) : [n]));

async function pinsOf(st, s) {
  const id = await folderOf(st, s, false);
  const tree = id && await quiet(chrome.bookmarks.getSubTree(id));
  return { folder: id, pins: tree ? pinTree(tree[0].children || []) : [] };
}

/** Sort a space's tabs: each pin's own tab, the tabs nested under it, and the rest. */
function arrange(st, pins, mine) {
  const flat = new Map(links(pins).map(p => [p.id, p]));
  const kids = {};
  const rest = mine.filter(t => {
    const pin = now(st, st.kids[t.id]);
    if (!flat.has(pin)) return true;
    (kids[pin] ??= []).push(t);
    return false;
  });
  const open = matchPins([...flat.values()], rest, st.pinTabs);
  const used = new Set(Object.values(open));
  return { flat, open, kids, loose: rest.filter(t => !used.has(t.id)) };
}
/** A pin's own tab and those nested under it, in every window. */
const tabsOfPin = async (st, pinId, own) => (await chrome.tabs.query({})).filter(t => now(st, st.pinTabs[t.id]) === pinId || (!own && now(st, st.kids[t.id]) === pinId));

/** Our own folders follow the space's name. Folders you linked are left alone. */
async function renameFolder(s) {
  if (!s.folderId) return;
  const node = (await quiet(chrome.bookmarks.get(s.folderId)))?.[0];
  const parent = node && (await quiet(chrome.bookmarks.get(node.parentId)))?.[0];
  if (parent?.title === ROOT_FOLDER) await quiet(chrome.bookmarks.update(node.id, { title: s.name }));
}

/** Move a bookmark, tolerating positions that have changed since they were read. */
async function movePinTo(id, parentId, index, exact) {
  if (exact) { // `index` is where it should end up; Chrome counts before taking it out
    const at = (await chrome.bookmarks.get(id))[0];
    if (at.parentId === parentId && at.index < index) index++;
  }
  const room = (await chrome.bookmarks.getChildren(parentId)).length;
  await chrome.bookmarks.move(id, { parentId, ...(index !== undefined && { index: Math.min(index, room) }) });
}

/** Undo a bookmark removal even if its folder or neighbours have changed since. */
async function putBack(st, spaceId, node) {
  const parent = (await quiet(chrome.bookmarks.get(now(st, node.parentId))))?.[0];
  const parentId = parent && !parent.url ? parent.id : await folderOf(st, space(st, spaceId) || st.spaces[0], true);
  const room = (await chrome.bookmarks.getChildren(parentId)).length;
  return chrome.bookmarks.create({ ...node, parentId, index: parent ? Math.min(node.index, room) : room });
}

/** A short stand-in for an icon's address, so the panel knows when to load it again. */
function iconKey(u = '') {
  let h = u.length;
  for (let i = 0; i < u.length; i += 1 + (u.length >> 8)) h = (h * 31 + u.charCodeAt(i)) | 0;
  return u ? h.toString(36) : '';
}

/** Send a pinned item, and its open tab, to another space. */
async function sendPin(st, { windowId, pinId, tabId, spaceId, to }) {
  const s = need(st, spaceId);
  adopt(s);
  await movePinTo(pinId, to?.parentId || await folderOf(st, s, true), to?.index);
  if (tabId > 0) st.pinTabs[tabId] = pinId;
  const tabs = await tabsOfPin(st, pinId);
  for (const t of tabs) {
    await assign(st, t, spaceId);
    if (t.active) { st.current[t.windowId] = spaceId; st.lastTab[`${t.windowId}:${spaceId}`] = t.id; }
  }
  for (const w of new Set([windowId, ...tabs.map(t => t.windowId)])) await fold(st, w);
}

/** Make a bookmark a favorite; its tab, if open, becomes a Chrome-pinned one. */
async function keepFavorite(st, { pinId, tabId, index }) {
  await movePinTo(pinId, await favFolder(st, true), index);
  if (tabId > 0) st.pinTabs[tabId] = pinId;
  for (const t of await tabsOfPin(st, pinId, true)) await toFavorite(st, t.id, pinId);
}
async function toFavorite(st, tabId, favId) {
  delete st.kids[tabId]; delete st.kin[tabId]; delete st.fresh[tabId];
  st.blank = st.blank.filter(id => id !== tabId);
  st.pinTabs[tabId] = favId;
  note(st, await chrome.tabs.update(tabId, { pinned: true }));
}

/**
 * aboveId: the tab to sit under, null for the very top, undefined for no
 * preference. Returns where the tab was (space null: shown in every space).
 */
async function moveTab(st, { tabId, spaceId, aboveId }) {
  const tab = await chrome.tabs.get(tabId);
  const from = spaceOf(st, tab);
  const old = from ? await inSpace(st, tab.windowId, from) : [];
  const back = { spaceId: from, aboveId: old[old.findIndex(t => t.id === tabId) - 1]?.id ?? null, kid: st.kids[tabId] };
  delete st.pinTabs[tabId]; delete st.kids[tabId]; delete st.kin[tabId]; delete st.nest[tabId];
  await assign(st, tab, spaceId);
  if (aboveId && !(await inSpace(st, tab.windowId, spaceId)).some(t => t.id === aboveId)) return back; // it has gone, so stay here
  await under(st, tabId, spaceId, aboveId);
  if (tab.active) {
    st.current[tab.windowId] = spaceId;
    st.lastTab[`${tab.windowId}:${spaceId}`] = tabId;
  }
  await fold(st, tab.windowId);
  return back;
}

async function editSpace(st, { spaceId, name, color, theme, icon }) {
  const s = need(st, spaceId);
  if (spaceId === HOME) return; // its name and look are fixed
  if (name?.trim() && name.trim() !== s.name) {
    adopt(s);
    s.name = uniqueName(name, st.spaces, s.id);
    await renameFolder(s);
  }
  if (Object.hasOwn(ICONS, icon || '')) s.icon = icon;
  if (COLORS.includes(color)) s.color = color;
  if (theme !== undefined) {
    s.theme = cleanTheme(theme) || undefined;
    if (s.theme && !color) s.color = nearestColor(s.theme);
  }
  if (!s.unnamed) delete s.auto;
  await syncSpaces(st);
}

// ---------- undo ----------

const OFFER = 10000; // ms a message with an Undo button stays

/** `silent` steps show no message; Cmd+Z in the sidebar still reaches them. */
let asking = null; // the window whose sidebar asked for the current change
function record(st, text, how, args, silent = false, win = asking) {
  st.undos.push({ id: newId(), win, text, how, args, silent, until: Date.now() + OFFER });
  st.undos = st.undos.slice(-40);
}

/** Restored tabs and bookmarks get new ids; follow them. Tabs are numbers, bookmarks strings. */
function now(st, id) {
  while (id != null && st.alias[`${typeof id}${id}`] !== undefined) id = st.alias[`${typeof id}${id}`];
  return id;
}
const alias = (st, from, to) => { if (from != null && from !== to) st.alias[`${typeof from}${from}`] = to; };

/** Close tabs and be ready to bring them back. Never waits: a page may ask "Leave site?". */
function close(st, tabs, all, spaceId, { batch, back } = {}) {
  tabs.forEach(t => {
    const url = t.url || t.pendingUrl || '';
    if (!isBlankUrl(url)) {
      st.closing[t.id] = {
        id: t.id, url, title: t.title || url, windowId: t.windowId, spaceId, batch, at: Date.now(), pinned: t.pinned,
        pinId: st.pinTabs[t.id], kid: st.kids[t.id], home: st.home[t.id], active: back ? t.id === back : t.active, aboveId: all[all.indexOf(t) - 1]?.id ?? null, order: all.indexOf(t),
      };
    }
    quiet(chrome.tabs.remove(t.id));
  });
}

/** A tab we were asked to close has gone. */
async function onClosed(st, tabId) {
  const c = st.closing[tabId];
  if (!c) return;
  delete st.closing[tabId];
  const past = (await quiet(chrome.sessions.getRecentlyClosed({ maxResults: 5 })))?.find(s => s.tab?.url === c.url);
  c.sessionId = past?.tab.sessionId;
  const group = c.batch && st.undos.find(u => u.batch === c.batch);
  if (group) {
    group.args.tabs.push(c);
    group.args.tabs.sort((a, b) => a.order - b.order);
    group.text = `Closed ${group.args.tabs.length} tabs`;
  } else {
    record(st, c.batch ? 'Closed 1 tab' : `Closed “${c.title}”`, 'reopen', { tabs: [c] }, !c.batch, c.windowId);
    if (c.batch) st.undos.at(-1).batch = c.batch;
  }
}

const undoers = {
  /** Bring closed tabs back to where they were, with their history where Chrome still has it. */
  async reopen(st, { windowId, tabs }) {
    const [before] = await chrome.tabs.query({ windowId, active: true });
    let show = null;
    for (const c of tabs) {
      const tab = (c.sessionId && (await quiet(chrome.sessions.restore(c.sessionId)))?.tab)
        || await quiet(chrome.tabs.create({ windowId, url: c.url, active: false }));
      if (!tab) continue;
      st.made[tab.id] = true;
      alias(st, c.id, tab.id);
      const to = space(st, c.spaceId) ? c.spaceId : await currentSpace(st, windowId);
      if (tab.windowId !== windowId) await quiet(chrome.tabs.move(tab.id, { windowId, index: -1 }));
      const pinId = now(st, c.pinId), kid = now(st, c.kid);
      const known = async id => id && await quiet(chrome.bookmarks.get(id));
      const pinned = await known(pinId);
      // Kept even if the bookmark is gone for now: the next undo may bring it back.
      if (pinId) st.pinTabs[tab.id] = pinId;
      if (kid) st.kids[tab.id] = kid;
      if (c.home) st.home[tab.id] = c.home;
      if (c.pinned) { await quiet(chrome.tabs.update(tab.id, { pinned: true })); if (c.active) show = { id: tab.id }; continue; }
      await assign(st, await chrome.tabs.get(tab.id), to);
      if (pinned) { /* it sits with its pin */ }
      else await under(st, tab.id, to, now(st, c.aboveId));
      if (c.active) show = { id: tab.id, to };
    }
    const next = show?.id || before?.id;
    if (show?.to) { st.current[windowId] = show.to; st.lastTab[`${windowId}:${show.to}`] = show.id; }
    if (next) { st.active[windowId] = next; await quiet(chrome.tabs.update(next, { active: true })); }
    await fold(st, windowId);
    await sweep(st);
  },
  async moveTab(st, { tabId, spaceId, aboveId, kid }) {
    const id = now(st, tabId);
    if (!await quiet(chrome.tabs.get(id))) throw new Error('That tab is no longer open.');
    if (spaceId) {
      await moveTab(st, { tabId: id, spaceId: space(st, spaceId) ? spaceId : HOME, aboveId: now(st, aboveId) });
      if (kid) st.kids[id] = kid;
      return;
    }
    await chrome.tabs.update(id, { pinned: true });
  },
  async sendPin(st, { windowId, pinId, tabId, spaceId, to }) {
    const id = now(st, pinId);
    if (!await quiet(chrome.bookmarks.get(id))) throw new Error('That pinned item is gone.');
    await sendPin(st, { windowId, pinId: id, tabId: await openTabId(st, tabId), spaceId: space(st, spaceId) ? spaceId : HOME, to: { parentId: now(st, to.parentId), index: to.index } });
  },
  async keepFavorite(st, { pinId, tabId, index }) {
    const id = now(st, pinId);
    if (!await quiet(chrome.bookmarks.get(id))) throw new Error('That favorite is gone.');
    await keepFavorite(st, { pinId: id, tabId: await openTabId(st, tabId), index });
  },
  async restoreFavorite(st, { was, node, tabIds }) {
    const f = await chrome.bookmarks.create({ title: node.title, url: node.url, parentId: await favFolder(st, true) });
    await movePinTo(f.id, f.parentId, node.index);
    alias(st, was, f.id);
    for (const t of tabIds) { const open = await openTabId(st, t); if (open) await toFavorite(st, open, f.id); }
  },
  async dropFavorite(st, { favId, tabId, made, back }) {
    const id = now(st, favId);
    if (made) await quiet(chrome.bookmarks.remove(id));
    const open = await openTabId(st, tabId);
    if (!open) return;
    delete st.pinTabs[open];
    if (back.spaceId) await undoers.moveTab(st, { tabId: open, ...back });
  },
  async movePin(st, { pinId, parentId, index }) {
    const id = now(st, pinId);
    if (!await quiet(chrome.bookmarks.get(id))) throw new Error('That pinned item is gone.');
    await movePinTo(id, now(st, parentId), index, true);
  },
  async restorePin(st, { spaceId, node, tabIds, was }) {
    const { id } = await putBack(st, spaceId, node);
    alias(st, was, id);
    const s = space(st, spaceId);
    if (s) adopt(s);
    for (const t of tabIds) { const open = await openTabId(st, t); if (open) st.pinTabs[open] = id; }
  },
  async renamePin(st, { pinId, title }) {
    const id = now(st, pinId);
    if (!await quiet(chrome.bookmarks.get(id))) throw new Error('That pinned item is gone.');
    await chrome.bookmarks.update(id, { title });
  },
  async removePin(st, { pinId, tabId, kid }) {
    const id = now(st, pinId);
    await quiet(chrome.bookmarks.remove(id));
    for (const t of Object.keys(st.pinTabs)) if (st.pinTabs[t] === id) delete st.pinTabs[t];
    if (kid && await openTabId(st, tabId)) st.kids[now(st, tabId)] = kid;
  },
  async restoreFolder(st, { spaceId, node, inside, linked, was }) {
    const f = await putBack(st, spaceId, node);
    alias(st, was, f.id);
    for (const old of inside) { // leave anything that has since gone elsewhere
      const id = now(st, old);
      const at = (await quiet(chrome.bookmarks.get(id)))?.[0];
      if (at?.parentId === now(st, node.parentId)) await quiet(chrome.bookmarks.move(id, { parentId: f.id }));
    }
    for (const id of linked) { const s = space(st, id); if (s) s.folderId = f.id; }
  },
  async restoreSpace(st, { windowId, was, index, back, tabs }) {
    const s = { ...was, name: uniqueName(was.name, st.spaces) };
    delete s.auto;
    st.retired = st.retired.filter(id => id !== s.folderId);
    st.spaces.splice(Math.max(1, Math.min(index, st.spaces.length)), 0, s);
    for (const old of tabs) {
      const tab = await quiet(chrome.tabs.get(now(st, old)));
      if (tab && !tab.pinned) await assign(st, tab, s.id);
    }
    if (back) await switchTo(st, windowId, s.id);
    for (const win of Object.keys(st.current)) await fold(st, Number(win));
  },
  async editSpace(st, { spaceId, name, color, theme, icon }) { await editSpace(st, { spaceId, name, color, theme: theme ?? null, icon }); },
  async linkFolder(st, { spaceId, folderId }) { need(st, spaceId).folderId = now(st, folderId); },
  async removeFolder(st, { folderId }) {
    const id = now(st, folderId);
    if ((await chrome.bookmarks.getChildren(id)).length) throw new Error('That folder has things in it now.');
    await chrome.bookmarks.remove(id);
  },
  async moveSpace(st, { spaceId, dir }) { shift(st, spaceId, dir); },
  async dropSpace(st, { windowId, spaceId, from }) {
    const s = need(st, spaceId);
    const used = (await chrome.tabs.query({})).some(t => spaceOf(st, t) === spaceId && !isBlankUrl(t.pendingUrl || t.url));
    if (used || (await pinsOf(st, s)).pins.length) throw new Error(`Nothing more to undo. ${s.name} is in use, so it stays.`);
    if (st.current[windowId] === spaceId) await switchTo(st, windowId, space(st, from) ? from : HOME);
    await removeSpace(st, spaceId);
  },
};

function shift(st, spaceId, dir) {
  const i = st.spaces.indexOf(need(st, spaceId));
  const j = i + dir;
  if (i < 1 || j < 1 || j >= st.spaces.length) return false; // Unspaced stays first
  [st.spaces[i], st.spaces[j]] = [st.spaces[j], st.spaces[i]];
  return true;
}

/** A tab that was in every space joins the current one, on top. */
async function loosen(st, windowId, tabId) {
  delete st.pinTabs[tabId];
  const tab = await chrome.tabs.get(tabId);
  const to = await currentSpace(st, windowId);
  await assign(st, tab, to);
  await toTop(st, tabId, to);
  if (tab.active) st.lastTab[`${windowId}:${to}`] = tabId;
  await fold(st, windowId);
}
/** A pin saved with only its site's name takes the page's title the first time it opens. */
function nameLater(st, tab, node) {
  if (node.title === siteName(node.url)) st.naming[tab.id] = { id: node.id, title: node.title, url: node.url };
}

/** Remove a space; its tabs move to Unspaced. Returns them. */
async function removeSpace(st, spaceId) {
  const s = need(st, spaceId);
  if (s.folderId) st.retired = [...st.retired.filter(id => id !== s.folderId), s.folderId].slice(-50);
  const every = (await chrome.tabs.query({})).filter(t => spaceOf(st, t) === spaceId);
  const tabs = every.filter(t => !spare(t));
  for (const t of tabs) await retry(() => chrome.tabs.ungroup(t.id));
  for (const t of every) if (spare(t)) quiet(chrome.tabs.remove(t.id));
  for (const id of Object.keys(st.groupMap)) if (st.groupMap[id].space === spaceId) delete st.groupMap[id];
  st.spaces = st.spaces.filter(x => x.id !== spaceId);
  for (const [win, cur] of Object.entries(st.current)) {
    if (cur !== spaceId) continue;
    st.current[win] = HOME;
    await fold(st, Number(win));
  }
  return tabs;
}
const openTabId = async (st, tabId) => { const id = now(st, tabId); return id && await quiet(chrome.tabs.get(id)) ? id : undefined; };

// ---------- what the panel can ask for ----------

const actions = {
  async state(st, { windowId }) {
    const current = await currentSpace(st, windowId);
    const tabs = (await chrome.tabs.query({ windowId })).filter(t => !spare(t)); // an empty space simply lists nothing
    // Tabs asked to close are hidden at once; one that stays ("Leave site?") comes back.
    const hidden = t => Math.max(0, (st.closing[t.id]?.at || 0) + 1500 - Date.now());
    const gone = t => hidden(t) > 0;
    const offer = st.undos.findLast(u => !u.silent && u.until > Date.now() && u.win === windowId);
    const slim = t => ({
      id: t.id, title: t.title || t.pendingUrl || t.url || 'New Tab', url: t.url || t.pendingUrl || '',
      active: t.active, loading: t.status === 'loading', audible: !!t.audible, muted: !!t.mutedInfo?.muted,
      icon: iconKey(t.favIconUrl),
    });
    /** Pins and their open tabs, noting which have wandered off the pinned page. */
    const bind = (open, pinned, byId) => Object.fromEntries(Object.entries(open).map(([pin, id]) => {
      const t = byId.get(id);
      if (st.pinTabs[id] !== pin) { st.pinTabs[id] = pin; st.home[id] ??= t.url; }
      return [pin, { ...slim(t), home: st.home[id], away: !!t.url && !isBlankUrl(t.url) && ![pinned.get(pin).url, st.home[id]].some(u => u && sameSite(t.url, u)), strayed: !!t.url && !sameUrl(t.url, pinned.get(pin).url) && !!st.home[id] && !sameUrl(t.url, st.home[id]) }];
    }));
    const spaces = [];
    for (const s of st.spaces) {
      const { folder, pins } = await pinsOf(st, s);
      // Show tabs where they are about to be: new ones on top, abandoned new-tab pages gone.
      const mine = tabs.filter(t => spaceOf(st, t) === s.id && !gone(t) && (t.active || st.fresh[t.id] || !isNewTab(t.pendingUrl || t.url)))
        .sort((a, b) => !!st.loose[b.id] - !!st.loose[a.id] || (st.loose[a.id] ? b.index - a.index : 0));
      const byId = new Map(mine.map(t => [t.id, t]));
      const { flat, open, kids, loose } = arrange(st, pins, mine);
      if (s.unnamed && mine.length) s.label ??= slim(mine[0]).title;
      spaces.push({
        id: s.id, name: (s.unnamed && s.label) || s.name, theme: themeOf(s), icon: iconOf(s), folder, bar: s.id === HOME && !s.folderId, pins, last: lastUsed(st, windowId, s.id, mine)?.id,
        open: bind(open, flat, byId),
        kids: Object.fromEntries(Object.entries(kids).map(([pin, list]) => [pin, list.map(slim)])),
        tabs: loose.map(slim),
      });
    }
    // Favorites first, then any other tab pinned with Chrome's own menu.
    const global = tabs.filter(t => t.pinned && !gone(t));
    const favs = await favorites(st);
    const open = bind(matchPins(favs, global, st.pinTabs), new Map(favs.map(f => [f.id, f])), new Map(global.map(t => [t.id, t])));
    const used = new Set(Object.values(open).map(t => t.id));
    const everywhere = [
      ...favs.map(f => ({ fav: f.id, title: f.title || siteName(f.url), url: f.url, parentId: f.parentId, index: f.index, tab: open[f.id] })),
      ...global.filter(t => !used.has(t.id)).map(t => ({ title: slim(t).title, url: slim(t).url, tab: slim(t) })),
    ];
    for (const t of tabs) note(st, t);
    const active = tabs.find(t => t.active);
    return {
      current, spaces, everywhere,
      offer: offer && { id: offer.id, text: offer.text, until: offer.until },
      again: Math.max(0, ...tabs.map(hidden)), // look again when a hidden tab may have to reappear
      active: active ? slim(active) : null,
    };
  },

  /** What spare.html should look like. */
  async spaceOfTab(st, { tabId }) {
    const s = space(st, spaceOf(st, await chrome.tabs.get(tabId)));
    return s && { id: s.id, name: s.name, theme: s.theme, color: s.color };
  },

  async switch(st, { windowId, spaceId }) { await switchTo(st, windowId, spaceId); },

  /** Google's new tab page, as Command-T opens it. One left unused is closed. */
  async newTab(st, { windowId }) {
    st.blank.push((await openTab(st, windowId, await currentSpace(st, windowId))).id);
    await sweep(st);
  },

  /** Go to a pinned item's tab, or open it. `another`: open one more, nested under it. `behind`: open it, but do not go there yet. */
  async openPin(st, { windowId, spaceId, pinId, another, behind }) {
    const [node] = await chrome.bookmarks.get(pinId);
    if (another) {
      const tab = await chrome.tabs.create({ windowId, url: node.url, active: false });
      st.made[tab.id] = true;
      st.kids[tab.id] = pinId;
      await assign(st, tab, spaceId);
      note(st, tab);
      await fold(st, windowId);
      return;
    }
    const { pins } = await pinsOf(st, need(st, spaceId));
    const id = arrange(st, pins, await inSpace(st, windowId, spaceId)).open[pinId];
    if (id) { st.pinTabs[id] = pinId; await chrome.tabs.update(id, { active: true }); return; }
    const tab = await openTab(st, windowId, spaceId, node.url, !behind);
    nameLater(st, tab, node);
    st.pinTabs[tab.id] = pinId;
    note(st, tab);
    await sweep(st);
    return tab.id;
  },

  async openFavorite(st, { windowId, favId, behind }) {
    const favs = await favorites(st);
    const node = favs.find(f => f.id === favId);
    if (!node) throw new Error('That favorite is gone.');
    const id = matchPins(favs, await chrome.tabs.query({ windowId, pinned: true }), st.pinTabs)[favId];
    if (id) { st.pinTabs[id] = favId; await chrome.tabs.update(id, { active: true }); return; }
    const tab = await chrome.tabs.create({ windowId, url: node.url, pinned: true, active: !behind });
    nameLater(st, tab, node);
    st.pinTabs[tab.id] = favId;
    if (!behind) st.active[windowId] = tab.id;
    note(st, tab);
    await sweep(st);
    return tab.id;
  },

  /** Save a website without opening it: to a space, or to the favorites every space shows. */
  async addSite(st, { spaceId, url, title }) {
    const to = toUrl(url || '');
    if (!to) throw new Error('That does not look like a web address.');
    if (spaceId) adopt(need(st, spaceId));
    else if ((await favorites(st)).some(f => sameUrl(f.url, to))) throw new Error('That is already a favorite.');
    const parentId = spaceId ? await folderOf(st, need(st, spaceId), true) : await favFolder(st, true);
    const node = await chrome.bookmarks.create({ parentId, title: title || siteName(to), url: to });
    record(st, `Added “${node.title}”`, 'removePin', { pinId: node.id }, true);
    return node.id;
  },

  /** Put a tab under a pinned item, below `aboveId` or first. */
  async nest(st, { tabId, pinId, spaceId, aboveId }) {
    const tab = await chrome.tabs.get(tabId);
    const back = await moveTab(st, { tabId, spaceId, aboveId });
    st.kids[tabId] = pinId;
    note(st, await chrome.tabs.get(tabId));
    record(st, `Moved “${tab.title}”`, 'moveTab', { tabId, ...back }, true);
  },

  /** Keep an open tab, or a pinned item, in the favorites. */
  async addFavorite(st, { windowId, tabId, pinId, spaceId, index }) {
    if (pinId) {
      const [n] = await chrome.bookmarks.get(pinId);
      await keepFavorite(st, { pinId, tabId, index });
      record(st, `Moved “${n.title || n.url}” to favorites`, 'sendPin', { pinId, tabId, spaceId, to: { parentId: n.parentId, index: n.index } });
      return;
    }
    const tab = await chrome.tabs.get(tabId);
    const url = tab.url || tab.pendingUrl;
    if (isBlankUrl(url)) throw new Error('Open a page first, then add it.');
    const favs = await favorites(st);
    const same = favs.find(f => sameUrl(f.url, url));
    if (same && matchPins(favs, await chrome.tabs.query({ windowId, pinned: true }), st.pinTabs)[same.id]) throw new Error('That is already a favorite.');
    const from = spaceOf(st, tab);
    const all = from ? await inSpace(st, tab.windowId, from) : [];
    const back = { spaceId: from, aboveId: all[all.findIndex(t => t.id === tabId) - 1]?.id ?? null, kid: st.kids[tabId] };
    const node = same || await chrome.bookmarks.create({ parentId: await favFolder(st, true), title: tab.title || siteName(url), url, ...(index !== undefined && { index: Math.min(index, favs.length) }) });
    if (tab.url) st.home[tabId] = tab.url;
    if (!same && tab.status !== 'complete') st.naming[tabId] = { id: node.id, title: node.title, url };
    await toFavorite(st, tabId, node.id);
    record(st, `Added “${node.title}” to favorites`, 'dropFavorite', { favId: node.id, tabId, made: !same, back }, true);
  },

  async moveFavorite(st, { favId, index }) {
    const [n] = await chrome.bookmarks.get(favId);
    await movePinTo(favId, n.parentId, index);
    record(st, `Moved “${n.title}”`, 'movePin', { pinId: favId, parentId: n.parentId, index: n.index }, true);
  },

  /** Its tab, if open, stays open in the current space. */
  async removeFavorite(st, { favId }) {
    const [n] = await chrome.bookmarks.get(favId);
    await chrome.bookmarks.remove(favId);
    const tabs = await tabsOfPin(st, favId, true);
    for (const t of tabs) await quiet(loosen(st, t.windowId, t.id));
    record(st, `Removed “${n.title || n.url}” from favorites`, 'restoreFavorite', { was: favId, tabIds: tabs.map(t => t.id), node: { index: n.index, title: n.title, url: n.url } });
  },

  /** Move a favorite into one space's pinned items. */
  async pinFavorite(st, { windowId, favId, tabId, spaceId, to }) {
    const [n] = await chrome.bookmarks.get(favId);
    await sendPin(st, { windowId, pinId: favId, tabId, spaceId, to });
    record(st, `Moved “${n.title || n.url}” to ${need(st, spaceId).name}`, 'keepFavorite', { pinId: favId, tabId, index: n.index });
  },

  /** Put a tab that Chrome had pinned back among the current space's tabs. */
  async loosen(st, { windowId, tabId }) {
    const t = await chrome.tabs.get(tabId);
    await loosen(st, windowId, tabId);
    record(st, `Moved “${t.title}”`, 'moveTab', { tabId, spaceId: null }, true);
  },

  async pin(st, { tabId, spaceId, parentId, index }) {
    const s = need(st, spaceId);
    const tab = await chrome.tabs.get(tabId);
    const url = tab.url || tab.pendingUrl;
    if (isBlankUrl(url)) throw new Error('Open a page first, then pin it.');
    const node = await chrome.bookmarks.create({
      parentId: parentId || await folderOf(st, s, true), title: tab.title || url, url,
      ...(index !== undefined && { index }),
    });
    adopt(s);
    const kid = st.kids[tabId];
    delete st.kids[tabId]; delete st.kin[tabId];
    await assign(st, tab, spaceId);
    st.pinTabs[tabId] = node.id;
    note(st, tab);
    if (tab.url) st.home[tabId] = tab.url;
    if (tab.status !== 'complete') st.naming[tabId] = { id: node.id, title: node.title, url };
    record(st, `Pinned “${node.title}”`, 'removePin', { pinId: node.id, tabId, kid }, true);
  },

  async unpin(st, { pinId, spaceId }) {
    const [n] = await chrome.bookmarks.get(pinId);
    await chrome.bookmarks.remove(pinId);
    const tabIds = (await tabsOfPin(st, pinId, true)).map(t => t.id);
    for (const t of tabIds) delete st.pinTabs[t];
    const s = space(st, spaceId);
    const name = n.title || n.url;
    record(st, s?.id === HOME && !s.folderId ? `Removed “${name}” from your bookmarks bar` : `Unpinned “${name}”`, 'restorePin', { spaceId, was: pinId, tabIds, node: { parentId: n.parentId, index: n.index, title: n.title, url: n.url } });
  },

  async sendPin(st, msg) {
    const [n] = await chrome.bookmarks.get(msg.pinId);
    await sendPin(st, msg);
    record(st, `Moved “${n.title || n.url}” to ${need(st, msg.spaceId).name}`, 'sendPin', { pinId: msg.pinId, tabId: msg.tabId, spaceId: msg.from, to: { parentId: n.parentId, index: n.index } });
  },

  /** Take a pinned tab back to the page that was pinned. */
  async resetPin(st, { pinId, tabId }) {
    const [n] = await chrome.bookmarks.get(pinId);
    delete st.home[tabId];
    await chrome.tabs.update(tabId, { url: n.url, active: true });
  },
  async movePin(st, { pinId, parentId, index, spaceId }) {
    const s = need(st, spaceId);
    adopt(s);
    const [n] = await chrome.bookmarks.get(pinId);
    await movePinTo(pinId, parentId || await folderOf(st, s, true), index);
    record(st, `Moved “${n.title}”`, 'movePin', { pinId, parentId: n.parentId, index: n.index }, true);
  },
  async renamePin(st, { pinId, title }) {
    const [n] = await chrome.bookmarks.get(pinId);
    await chrome.bookmarks.update(pinId, { title });
    record(st, `Renamed “${n.title}”`, 'renamePin', { pinId, title: n.title }, true);
  },

  async newFolder(st, { spaceId, title }) {
    const s = need(st, spaceId);
    adopt(s);
    const { id } = await chrome.bookmarks.create({ parentId: await folderOf(st, s, true), title, index: 0 });
    record(st, `Made the folder “${title}”`, 'removeFolder', { folderId: id }, true);
  },

  /** Remove a folder but keep everything that was inside it. */
  async dissolveFolder(st, { spaceId, folderId }) {
    const [f] = await chrome.bookmarks.get(folderId);
    const inside = await chrome.bookmarks.getChildren(folderId);
    let at = f.index;
    for (const c of inside) await chrome.bookmarks.move(c.id, { parentId: f.parentId, index: at++ });
    await chrome.bookmarks.remove(folderId);
    record(st, `Removed the folder “${f.title}”`, 'restoreFolder', {
      spaceId, was: folderId, node: { parentId: f.parentId, index: f.index, title: f.title }, inside: inside.map(c => c.id),
      linked: st.spaces.filter(s => s.folderId === folderId).map(s => s.id),
    });
  },

  async moveTab(st, msg) {
    const tab = await chrome.tabs.get(msg.tabId);
    const back = await moveTab(st, msg);
    const far = back.spaceId !== msg.spaceId;
    record(st, `Moved “${tab.title}”${far ? ` to ${need(st, msg.spaceId).name}` : ''}`, 'moveTab', { tabId: tab.id, ...back }, !far);
  },

  /** A copy sits right under the original, nested if it is. */
  async duplicate(st, { tabId }) {
    const tab = await chrome.tabs.duplicate(tabId);
    st.made[tab.id] = true;
    if (st.kids[tabId]) st.kids[tab.id] = st.kids[tabId];
    if (!tab.pinned) await assign(st, tab, spaceOf(st, await chrome.tabs.get(tabId)));
    note(st, tab);
  },

  async close(st, { tabId, spaceId }) {
    const tab = await chrome.tabs.get(tabId);
    const all = spaceId ? await inSpace(st, tab.windowId, spaceId) : [tab];
    close(st, [all.find(t => t.id === tabId) || tab], all, spaceId);
  },

  /** Close the tabs nested under a pinned item. */
  async closeNested(st, { windowId, spaceId, pinId }) {
    const all = await inSpace(st, windowId, spaceId);
    close(st, all.filter(t => now(st, st.kids[t.id]) === pinId), all, spaceId, { batch: newId() });
  },

  /** Close a space's unpinned tabs. */
  async clear(st, { windowId, spaceId }) {
    adopt(need(st, spaceId));
    const mine = await inSpace(st, windowId, spaceId);
    const { loose } = arrange(st, (await pinsOf(st, need(st, spaceId))).pins, mine);
    const keep = new Set(mine.filter(t => !loose.includes(t)).map(t => t.id));
    const drop = loose.filter(t => !(t.active && isBlankUrl(t.url || t.pendingUrl)));
    const back = drop.find(t => t.active)?.id;
    if (back) {
      const next = lastUsed(st, windowId, spaceId, mine.filter(t => keep.has(t.id)));
      if (next) { await chrome.tabs.update(next.id, { active: true }); st.active[windowId] = next.id; st.lastTab[`${windowId}:${spaceId}`] = next.id; }
      else await enterEmpty(st, windowId, spaceId);
    }
    close(st, drop, loose, spaceId, { batch: newId(), back: back || -1 });
  },

  /** `any`: also step back through silent changes; otherwise undo what the message offers. */
  async undo(st, { windowId, any }) {
    // Each window undoes its own changes, plus those of windows that have since closed.
    const open = new Set((await chrome.windows.getAll()).map(w => w.id));
    const mine = u => u.win === windowId || !open.has(u.win);
    const i = st.undos.findLastIndex(u => mine(u) && (any || (!u.silent && u.until > Date.now() - 2000)));
    if (i < 0) return null;
    const [u] = st.undos.splice(i, 1);
    await undoers[u.how](st, { windowId, ...u.args });
    return u.text;
  },

  async createSpace(st, { windowId, id, name, color, theme, icon }) {
    const s = { id: id && !space(st, id) ? id : newId(), name: uniqueName(name, st.spaces), color: COLORS.includes(color) ? color : 'blue' };
    s.theme = cleanTheme(theme) || undefined;
    if (s.theme) s.color = nearestColor(s.theme);
    if (Object.hasOwn(ICONS, icon || '')) s.icon = icon;
    st.spaces.push(s);
    record(st, `Made ${s.name}`, 'dropSpace', { spaceId: s.id, from: await currentSpace(st, windowId) }, true);
    await switchTo(st, windowId, s.id);
  },

  async updateSpace(st, msg) {
    const before = need(st, msg.spaceId), { name, color, theme } = before, icon = iconOf(before);
    await editSpace(st, msg);
    record(st, `Edited ${name}`, 'editSpace', { spaceId: msg.spaceId, name: msg.name && name, color, theme, icon }, true);
  },

  async moveSpace(st, { spaceId, dir }) {
    if (shift(st, spaceId, dir)) record(st, `Moved ${need(st, spaceId).name}`, 'moveSpace', { spaceId, dir: -dir }, true);
  },

  /** Tabs move to Unspaced and pinned items stay in Chrome's bookmarks. */
  async deleteSpace(st, { windowId, spaceId }) {
    if (spaceId === HOME) throw new Error(`${HOME_NAME} cannot be deleted.`);
    const s = need(st, spaceId);
    const undo = { was: { ...s }, index: st.spaces.indexOf(s), back: st.current[windowId] === spaceId };
    const pins = links((await pinsOf(st, s)).pins).length;
    const tabs = await removeSpace(st, spaceId);
    const kept = [tabs.length && `Its tabs are in ${HOME_NAME}.`, pins && 'Its pins are still in your bookmarks.'].filter(Boolean);
    record(st, [`Deleted ${s.name}.`, ...kept].join(' '), 'restoreSpace', { ...undo, tabs: tabs.map(t => t.id) });
  },

  async folders() {
    const out = [];
    const walk = (nodes, path) => {
      for (const n of nodes) {
        if (n.url || n.title === ROOT_FOLDER) continue;
        const here = n.title ? [...path, n.title] : path;
        if (n.title) out.push({ id: n.id, title: n.title, path: path.join(' / ') });
        walk(n.children || [], here);
      }
    };
    walk(await chrome.bookmarks.getTree(), []);
    return out;
  },

  async linkFolder(st, { spaceId, folderId }) {
    const s = need(st, spaceId);
    const before = await folderOf(st, s, false);
    adopt(s);
    s.folderId = folderId;
    const [f] = await chrome.bookmarks.get(folderId);
    if (before !== folderId) record(st, `${s.name} now shows “${f.title}”`, 'linkFolder', { spaceId, folderId: before || undefined });
  },
};

// ---------- settings: right-click the extension's icon in the toolbar ----------

const menu = {
  side: ['Sidebar on the left or right…', async windowId => {
    const now = (await quiet(chrome.sidePanel.getLayout?.()))?.side || 'right';
    // Chrome keeps the side to itself: the most an extension can do is open its setting, marked in yellow.
    await chrome.tabs.create({ windowId, url: 'chrome://settings/?search=side+panel+position' });
    await chrome.storage.session.set({ hint: { at: Date.now(), text: `The sidebar is on the ${now}. To move it, set “Chrome panels” to ${now === 'left' ? 'Right' : 'Left'}.` } });
  }],
  keys: ['Keyboard shortcuts…', windowId => chrome.tabs.create({ windowId, url: 'chrome://extensions/shortcuts' })],
};
actions.settings = async (st, { windowId, item }) => { await menu[item][1](windowId); };
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'chrome_update') spareEverywhere(); // that one comes while Chrome is still bringing windows back
  const { hover = true } = await chrome.storage.local.get('hover');
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'hover', type: 'checkbox', checked: hover, title: 'Open on hover at the edge', contexts: ['action'] });
    for (const [id, [title]] of Object.entries(menu)) chrome.contextMenus.create({ id, title, contexts: ['action'] });
  });
  // Pages that were open before the extension was installed or updated.
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) if (!t.discarded) quiet(chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['edge.js'], injectImmediately: true }));
});
chrome.storage.onChanged.addListener(c => { if (c.hover) quiet(chrome.contextMenus.update('hover', { checked: c.hover.newValue !== false })); });
chrome.contextMenus.onClicked.addListener(({ menuItemId, checked }, tab) => {
  if (menuItemId === 'hover') chrome.storage.local.set({ hover: checked });
  else quiet(menu[menuItemId]?.[1](tab?.windowId));
});

// ---------- the sidebar that slides out at the edge (see edge.js) ----------

/** Windows where it is out. Kept where our blank pages can see it too. */
const peeking = new (class extends Set {
  add(id) { const had = this.has(id); super.add(id); if (!had) this.tell(); return this; }
  delete(id) { const had = super.delete(id); if (had) this.tell(); return had; }
  tell() { clearTimeout(this.timer); this.timer = setTimeout(() => quiet(chrome.storage.session.set({ out: [...this] })), 0); }
})();
const passes = new Set();  // one per frame, so no web page can open the sidebar by itself
const PEEK_WIDTH = 260;
/** Is Chrome's side panel showing us in this window, and how wide? Chrome only says whether it is anywhere, so ask it which. */
async function panelOpen(windowId) {
  if (!(await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length) return false;
  return Promise.race([quiet(chrome.runtime.sendMessage({ type: 'here?', windowId })), new Promise(r => setTimeout(r, 500, false))]); // one on screen answers at once
}

/**
 * While something fills the screen, a docked sidebar makes room for it. Chrome
 * lets us close it, but opens it again only upon a click or a key. Leaving with
 * Escape is neither, and then a stand-in takes its place, drawn by the page at
 * the same spot and size, until you next click or press something.
 *   away: windowId -> { tabId, width, standing: the stand-in is needed }
 */
const awayNow = async () => (await chrome.storage.session.get('away')).away || {};
let awayLast = Promise.resolve();
const setAway = change => (awayLast = awayLast.then(async () => { const away = await awayNow(); change(away); await chrome.storage.session.set({ away }); }).catch(() => {}));
async function stand(windowId) {
  await setAway(away => { if (away[windowId]) away[windowId].standing = true; });
  return peek(windowId);
}

async function peek(windowId, side, spaceId) {
  const { hover = true, peekWidth = PEEK_WIDTH, spaces = [] } = await chrome.storage.local.get(['hover', 'peekWidth', 'spaces']);
  const away = (await awayNow())[windowId], stay = !!away?.standing;
  if ((!hover && !stay) || !await isNormal(windowId)) { peeking.delete(windowId); return null; }
  const [open, layout] = await Promise.all([panelOpen(windowId), quiet(chrome.sidePanel.getLayout?.())]);
  const at = layout?.side || 'right';
  if (open || (side && side !== at)) return null;
  const { live } = await chrome.storage.session.get('live');
  const s = spaces.find(x => x.id === (spaceId || live?.current?.[windowId])) || { id: HOME };
  const theme = themeOf(s), token = crypto.randomUUID();
  passes.add(token);
  peeking.add(windowId);
  return { side: at, width: stay ? away.width : peekWidth, stay, token, look: { light: lookOf(theme, theme.look === 'dark'), dark: lookOf(theme, theme.look !== 'light') } };
}
const isOurs = from => new URL(from.url || 'about:blank').protocol === 'chrome-extension:';
const dock = windowId => {
  quiet(chrome.storage.session.set({ lend: { windowId, at: Date.now() } })); // see panel.js
  return chrome.sidePanel.open({ windowId }).then(() => true, () => panelOpen(windowId).then(Boolean));
};
const edgeActions = {
  carried: async (msg, tab) => {
    if (!(await chrome.tabs.get(tab.id)).active) return null;
    if ((await awayNow())[tab.windowId]) return stand(tab.windowId); // a page that has just arrived is not full screen, so whatever was has gone
    return peeking.has(tab.windowId) ? peek(tab.windowId) : null;
  },
  /** Something in this tab fills the screen. Answers whether there was a docked sidebar to put away. */
  makeRoom: async (msg, { id: tabId, windowId }) => {
    const width = await panelOpen(windowId);
    if (!width) return false;
    await setAway(away => { away[windowId] = { tabId, width }; });
    await quiet(chrome.sidePanel.close({ windowId }));
    return true;
  },
  /** It no longer does. (Chrome allows opening it only in the very first moment of answering a click.) */
  comeBack: (msg, tab) => dock(tab.windowId).then(ok => (ok ? null : stand(tab.windowId))),
  dock: (msg, tab) => dock(tab.windowId),
  /** For a blank page that waits: what it will need if it comes on screen while the sidebar is out. */
  peekHere: async (msg, tab) => {
    const was = peeking.has(tab.windowId), { live } = await chrome.storage.session.get('live');
    const p = await peek(tab.windowId, undefined, live?.groupMap?.[tab.groupId]?.space || HOME);
    if (!was) peeking.delete(tab.windowId);
    return p;
  },
  peek: (msg, tab) => peek(tab.windowId, msg.side),
  prepare: (msg, tab) => prepare(tab.windowId, msg),
  unpeek: async (msg, tab) => { peeking.delete(tab.windowId); },
  peekWidth: async msg => { await chrome.storage.local.set({ peekWidth: Math.min(420, Math.max(200, Number(msg.width) || PEEK_WIDTH)) }); },
};
/** You picked another tab in it: have it out there too, without sliding in again. */
/** The page's own copy of a space's background, for the instant before the sidebar has drawn itself. */
const lookOf = (theme, dark) => { const [css, most] = texture(theme, dark) || ['none', 0]; return { base: backdrop(theme, dark), top: css, strength: most * theme.amount }; };
/** Get the sidebar of another page drawn while it is out of sight, then say so. */
async function prepare(windowId, { tabId, spaceId }) {
  const p = await peek(windowId, undefined, spaceId);
  const tab = p && await quiet(chrome.tabs.get(tabId));
  if (!tab || /^chrome/.test(tab.url || tab.pendingUrl || '')) return; // Chrome's own pages cannot have it
  if (tab.discarded) await quiet(chrome.tabs.reload(tabId)); // asleep: wake it before going there
  // A page still loading may not be listening yet. Give it a moment, as going there now would show a blank page.
  for (const end = Date.now() + 800; Date.now() < end;) {
    const told = await Promise.race([chrome.tabs.sendMessage(tabId, { prepare: { ...p, spaceId } }).then(() => true, () => false), new Promise(r => setTimeout(r, end - Date.now(), true))]);
    if (told || (await quiet(chrome.tabs.get(tabId)))?.status === 'complete') return;
    await new Promise(r => setTimeout(r, 25));
  }
}
async function carryPeek(tabId, windowId) {
  const away = (await awayNow())[windowId];
  if (away && !away.standing && away.tabId !== tabId) await stand(windowId); // you left the full-screen tab for another
  else if (away?.standing) peeking.add(windowId); // we may have been asleep since
  if (!peeking.has(windowId)) return;
  const tab = await quiet(chrome.tabs.get(tabId));
  if (!tab || spare(tab)) return; // our blank page asks for it itself
  const p = await peek(windowId);
  for (const wait of [0, 120]) {
    await new Promise(r => setTimeout(r, wait));
    if (!p || !peeking.has(windowId)) return;
    try { await chrome.tabs.sendMessage(tabId, { peek: p }); return; } catch { /* the page is not ready, or is one of Chrome's own */ }
  }
  if (/^chrome/.test(tab.url || '')) peeking.delete(windowId); // a page that is still loading asks for it itself
}
chrome.sidePanel.onOpened?.addListener(async ({ windowId }) => {
  if ((await awayNow())[windowId]) await setAway(away => { delete away[windowId]; }); else if (!peeking.has(windowId)) return;
  peeking.delete(windowId);
  await chrome.storage.session.set({ opened: Date.now() });
  const [t] = await chrome.tabs.query({ windowId, active: true });
  if (t) quiet(chrome.tabs.sendMessage(t.id, { unpeek: true }));
});

// ---------- wiring (must register synchronously) ----------

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (sender.tab && Object.hasOwn(edgeActions, msg?.type)) { // from edge.js
    edgeActions[msg.type](msg, sender.tab).then(value => reply({ value }), () => reply({ value: null }));
    return true;
  }
  if (msg?.type === 'claim') { reply({ value: passes.delete(msg.token) }); return false; }
  if (sender.tab && !isOurs(sender)) return false; // web pages get no further than that
  const act = Object.hasOwn(actions, msg?.type) && actions[msg.type];
  if (!act || sender.id !== chrome.runtime.id) return false;
  withState(st => { asking = msg.windowId; return act(st, msg); }).then(value => reply({ value }), e => reply({ error: e.message }));
  return true;
});

const run = fn => withState(fn).catch(e => console.warn('Spaces Sidebar:', e.message));

// Closing the active tab makes Chrome report the removal first and the jump
// second. When you switch tabs yourself, the switch comes first.
const closed = new Set();
chrome.tabs.onActivated.addListener(info => {
  carryPeek(info.tabId, info.windowId);
  const before = new Set(closed);
  run(st => onActivated(st, info, id => before.has(id)));
});
chrome.tabs.onCreated.addListener(tab => {
  const at = Date.now();
  run(st => onCreated(st, tab, at));
  // A beat, so Chrome or another extension can put the tab in its own group first.
  setTimeout(() => run(st => fileFresh(st, tab.id)), 60);
});
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url || change.status === 'complete') run(async st => {
    if (st.kin[tabId]) { const t = await quiet(chrome.tabs.get(tabId)); if (t) await settleKin(st, t); }
    if (st.kids[tabId] || st.pinTabs[tabId]) note(st, tab);
  });
  if (change.status === 'complete') run(async st => {
    if (st.pinTabs[tabId]) st.home[tabId] ??= tab.url;
    if (!st.naming[tabId]) return;
    const was = st.naming[tabId];
    delete st.naming[tabId];
    const [node] = await quiet(chrome.bookmarks.get(was.id)) || [];
    // Only if it still has the stand-in name, and this is still the pinned page.
    if (node?.title === was.title && sameUrl(tab.url, was.url) && tab.title) await chrome.bookmarks.update(was.id, { title: tab.title });
  });
  // Once a filler tab is used, it is a normal tab.
  if (change.url && !isNewTab(change.url)) run(async st => { st.blank = st.blank.filter(id => id !== tabId); });
  // The active tab was put in another group with Chrome's own menus: go with it.
  if (tab.active && (change.groupId !== undefined || change.pinned !== undefined)) run(st => onActivated(st, { tabId, windowId: tab.windowId }));
});
/** Chrome gives a tab a new id when it puts it to sleep to save memory. Carry over what we know about it. */
chrome.tabs.onReplaced.addListener((to, from) => run(async st => {
  for (const k of ['pinTabs', 'kids', 'kin', 'home', 'naming', 'fresh', 'loose', 'closing', 'nest']) {
    if (st[k][from] !== undefined) { st[k][to] = st[k][from]; delete st[k][from]; }
  }
  for (const k of ['active', 'lastTab']) for (const x of Object.keys(st[k])) if (st[k][x] === from) st[k][x] = to;
  st.blank = st.blank.map(id => (id === from ? to : id));
  alias(st, from, to);
}));
chrome.tabs.onRemoved.addListener((tabId, { isWindowClosing }) => {
  closed.add(tabId);
  setTimeout(() => closed.delete(tabId), 5000);
  run(async st => {
    await onClosed(st, tabId);
    for (const k of ['made', 'pinTabs', 'kids', 'kin', 'home', 'naming', 'fresh', 'loose']) delete st[k][tabId];
    if (!isWindowClosing) delete st.nest[tabId]; // when Chrome quits, keep it for the next start
    st.blank = st.blank.filter(id => id !== tabId);
    for (const k of Object.keys(st.lastTab)) if (st.lastTab[k] === tabId) delete st.lastTab[k];
  });
});
chrome.tabGroups.onCreated.addListener(() => run(async () => {}));
chrome.tabGroups.onUpdated.addListener(() => run(async () => {}));
chrome.tabGroups.onRemoved.addListener(() => run(async () => {}));
chrome.windows.onCreated.addListener(w => {
  const at = Date.now();
  run(async st => { st.windowAt[w.id] = at; });
});
chrome.windows.onRemoved.addListener(id => run(async st => {
  await setAway(away => { delete away[id]; });
  delete st.current[id]; delete st.active[id]; delete st.windowAt[id];
  for (const k of Object.keys(st.lastTab)) if (k.startsWith(`${id}:`)) delete st.lastTab[k];
  const left = new Set((await chrome.tabs.query({})).map(t => String(t.id)));
  if (left.size) for (const k of Object.keys(st.nest)) if (!left.has(k)) delete st.nest[k];
}));
chrome.commands.onCommand.addListener((command, tab) => {
  const dir = { 'next-space': 1, 'previous-space': -1 }[command];
  if (dir) run(async st => {
    const windowId = tab?.windowId ?? (await chrome.windows.getLastFocused()).id;
    if (!await isNormal(windowId)) return;
    await currentSpace(st, windowId);
    await step(st, windowId, dir);
  });
});

// Turned on again, or Chrome has started. Nothing tells us which, so allow for windows still being restored.
chrome.storage.session.get('live').then(({ live }) => { if (!live) setTimeout(spareEverywhere, 4000); });

// Finish filing any tab the worker was stopped in the middle of.
run(async st => { for (const id of Object.keys(st.fresh)) await fileFresh(st, Number(id)); });

chrome.bookmarks.onCreated.addListener((id, node) => {
  if (!node.url) run(async st => { if (node.parentId === await rootFolder(false)) await adoptFolders(st); });
});
chrome.bookmarks.onMoved.addListener((id, { parentId, oldParentId }) => {
  if (parentId !== oldParentId) run(async st => { if (parentId === await rootFolder(false)) await adoptFolders(st); });
});

/** A space's folder was renamed, here or on another computer. */
chrome.bookmarks.onChanged.addListener((id, { title, url }) => {
  if (!url && title) run(async st => {
    const s = st.spaces.find(x => x.folderId === id);
    if (!s || s.name === title || (await quiet(chrome.bookmarks.get(id)))?.[0]?.parentId !== await rootFolder(false)) return;
    s.name = uniqueName(title, st.spaces, s.id);
    await syncSpaces(st);
  });
});

chrome.runtime.onStartup.addListener(() => {
  startedAt = Date.now();
  run(async st => { // pictures no space uses any more; kept until now so a change of look can be undone
    const used = new Set(st.spaces.map(s => `pic:${s.theme?.pic}`));
    const old = (await chrome.storage.local.getKeys()).filter(k => k.startsWith('pic:') && !used.has(k));
    if (old.length) await chrome.storage.local.remove(old);
  });
});

quiet(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }));
