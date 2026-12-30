// What an empty space shows: nothing but its own colors and texture. One is
// always kept ready in the space on screen, so it is there at once. While you
// swipe to another empty space it changes along with the sidebar.
import { themeOf, backdrop, texture } from './theme.js';

const night = matchMedia('(prefers-color-scheme: dark)');
const box = document.querySelector('#look');
const layers = new Map(); // space id -> its look, stacked in order, and only their opacity ever changes
let mine = null, windowId, spaces = [];

function put(n, s, pic) {
  const theme = themeOf(s), dark = theme.look === 'auto' ? night.matches : theme.look === 'dark';
  const sig = JSON.stringify([theme, dark, !!pic]);
  if (n.sig === sig) return;
  n.sig = sig;
  n.dark = dark;
  const [css, most] = texture(theme, dark, pic) || ['none', 0];
  n.style.background = backdrop(theme, dark);
  n.firstChild.style.background = css;
  n.firstChild.style.opacity = most * theme.amount;
}
/** Show the look of space a, with b's laid over it by p. */
function show(a, b, p) {
  if (!layers.has(a)) return;
  for (const [id, n] of layers) {
    const o = id === a ? 1 : id === b ? p : 0;
    n.style.opacity = o;
    n.classList.toggle('seen', o > 0);
    n.style.zIndex = id === b ? 1 : 0;
  }
}
async function draw() {
  const tab = await chrome.tabs.getCurrent();
  windowId = tab.windowId;
  const [s, saved] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'spaceOfTab', tabId: tab.id }).then(r => r?.value, () => null),
    chrome.storage.local.get('spaces'),
  ]);
  if (!s) return;
  spaces = (saved.spaces || []).some(x => x.id === s.id) ? saved.spaces : [...(saved.spaces || []), s];
  if (!spaces.some(x => x.id === 'home')) spaces = [{ id: 'home' }, ...spaces];
  const names = spaces.map(x => x.theme?.pic).filter(Boolean).map(id => `pic:${id}`);
  const pics = names.length ? await chrome.storage.local.get(names) : {};
  for (const x of spaces) {
    let n = layers.get(x.id);
    if (!n) { n = document.createElement('div'); n.append(document.createElement('i')); layers.set(x.id, n); }
    box.append(n); // in the order of the spaces, as in the sidebar
    put(n, x.id === s.id ? s : x, x.theme?.pic && pics[`pic:${x.theme.pic}`]);
  }
  for (const [id, n] of layers) if (!spaces.some(x => x.id === id)) { n.remove(); layers.delete(id); }
  mine = s.id;
  document.documentElement.style.colorScheme = layers.get(mine).dark ? 'dark' : 'light';
  show(mine);
}
// It waits in the background undrawn, and catches up when it comes on screen.
const onShow = () => { if (!document.hidden) draw(); else show(mine); };
document.addEventListener('visibilitychange', onShow);
night.addEventListener('change', onShow);
chrome.storage.onChanged.addListener(c => { if (c.spaces) onShow(); });
new BroadcastChannel('blend').onmessage = ({ data: m }) => { if (!document.hidden && m.windowId === windowId) show(m.a, m.b, m.p); };
draw();
