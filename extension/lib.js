// Pure helpers: no chrome.* calls here, so they can be unit tested in Node.

export const HOME = 'home'; // tabs in no space
export const HOME_NAME = 'Unspaced';
export const COLORS = ['purple', 'blue', 'cyan', 'green', 'yellow', 'orange', 'red', 'pink', 'grey'];

export function uniqueName(name, spaces, exceptId) {
  const base = (name || '').trim().slice(0, 60) || 'New space';
  const taken = new Set(spaces.filter(s => s.id !== exceptId).map(s => s.name));
  let out = base;
  for (let n = 2; taken.has(out); n++) out = `${base} ${n}`;
  return out;
}

/** Text typed in the address pill -> a URL to open, or null when it should be a search. */
export function toUrl(text) {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^(https?|file|chrome|chrome-extension|about|view-source):/i.test(t)) return t;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#].*)?$/i.test(t)) return `http://${t}`;
  if (/^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(t)) return `https://${t}`;
  return null;
}

export const isNewTab = url => /^chrome:\/\/(newtab|new-tab-page)\/?$/.test(url || '');
/** The empty tab we keep in each space, so Chrome never finds a group, or a window, with nothing left in it. */
export const isSpare = url => /^chrome-extension:\/\/[a-z]+\/spare\.html$/.test(url || '');
export const isBlankUrl = url => !url || url === 'about:blank' || isNewTab(url) || isSpare(url);

const bare = u => (u || '').replace(/#.*$/, '').replace(/\/$/, '');
export const sameUrl = (a, b) => bare(a) === bare(b);

export function siteName(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') || url; } catch { return url; }
}
/** Is this address on the pinned site: the same host, or one below it? */
export function sameSite(url, pinned) {
  try {
    const [a, b] = [new URL(url), new URL(pinned)];
    if (!/^https?:$/.test(a.protocol) || !/^https?:$/.test(b.protocol)) return a.protocol === b.protocol && a.host === b.host && a.host !== '';
    const [x, y] = [a, b].map(u => u.host.replace(/^www\./, ''));
    return x === y || x.endsWith(`.${y}`);
  } catch { return false; }
}

/**
 * Decide which open tab belongs to which pinned bookmark.
 * An explicit binding wins, so a pin keeps its tab after you browse away from
 * the pinned page. Otherwise (e.g. after a restart) match on the address.
 */
export function matchPins(pins, tabs, bindings) {
  const out = {};
  const used = new Set();
  const ids = new Set(pins.map(p => p.id));
  for (const t of tabs) {
    const pin = bindings[t.id];
    if (pin && ids.has(pin) && !out[pin]) { out[pin] = t.id; used.add(t.id); }
  }
  for (const p of pins) {
    if (out[p.id]) continue;
    const t = tabs.find(x => !used.has(x.id) && sameUrl(x.url, p.url));
    if (t) { out[p.id] = t.id; used.add(t.id); }
  }
  return out;
}

/** How long a group title must hold still before we act on it: Chrome reports every keystroke. */
export const SETTLE = 1500;

/**
 * Reconcile Chrome's tab groups with our spaces. Mutates `spaces` and `map`
 * (groupId -> {space, title, color, at} as last seen). Returns the group
 * updates that make Chrome match, and whether to look again after SETTLE.
 * `starting`: Chrome is restoring groups, whose titles can arrive late.
 */
export function syncGroups(groups, spaces, map, newId, now, starting = false) {
  const live = new Set(groups.map(g => String(g.id)));
  const left = new Set(); // spaces whose group has just gone
  for (const id of Object.keys(map)) if (!live.has(id)) { left.add(map[id].space); delete map[id]; }
  // Spaces that only mirror a Chrome group go when it does. At startup the
  // groups may not be back yet, so one we have not seen this session stays.
  const dropEmpty = () => {
    const used = new Set(Object.values(map).map(m => m.space));
    for (let i = spaces.length - 1; i >= 0; i--) {
      const s = spaces[i];
      if (s.auto && !used.has(s.id) && (s.unnamed || left.has(s.id))) spaces.splice(i, 1);
    }
  };
  dropEmpty();
  const byId = id => spaces.find(s => s.id === id);
  let again = false;

  for (const g of groups) {
    const seen = map[g.id];
    const space = seen && byId(seen.space);
    const twin = g.title ? spaces.find(s => s.id !== HOME && s !== space && s.name === g.title) : null;
    if (!space) {
      const s = twin || { id: newId(), name: uniqueName(g.title || 'Unnamed group', spaces), color: g.color, auto: true, ...(!g.title && { unnamed: true }) };
      if (!twin) spaces.push(s);
      map[g.id] = { space: s.id, title: g.title, color: g.color, at: twin ? 0 : now };
      continue;
    }
    if (g.color !== seen.color) { space.color = g.color; seen.color = g.color; }
    if (g.title !== seen.title) {
      seen.title = g.title;
      seen.at = now;
      if (g.title && g.title !== space.name) { space.name = uniqueName(g.title, spaces, space.id); delete space.unnamed; }
    }
    if (twin && space.auto && starting) { left.add(space.id); seen.space = twin.id; }
  }

  const push = [];
  for (const g of groups) {
    const seen = map[g.id];
    const space = byId(seen.space);
    const settled = now - seen.at >= SETTLE;
    const title = !settled || (space.unnamed && !g.title) ? g.title : space.name;
    if (!settled && g.title !== space.name) again = true;
    if (g.title !== title || g.color !== space.color) {
      push.push({ id: g.id, title, color: space.color });
      seen.title = title;
      seen.color = space.color;
    }
  }
  dropEmpty();
  return { push, again };
}
