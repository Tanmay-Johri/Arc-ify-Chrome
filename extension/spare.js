// What an empty space shows: nothing but its own colors and texture. One is
// always kept ready in the space on screen, so it is there at once.
import { themeOf, backdrop, texture } from './theme.js';

const night = matchMedia('(prefers-color-scheme: dark)');

async function draw() {
  const tab = await chrome.tabs.getCurrent();
  const s = await chrome.runtime.sendMessage({ type: 'spaceOfTab', tabId: tab.id }).then(r => r?.value, () => null);
  if (!s) return;
  const theme = themeOf(s), dark = theme.look === 'auto' ? night.matches : theme.look === 'dark';
  const pic = theme.pic && (await chrome.storage.local.get(`pic:${theme.pic}`))[`pic:${theme.pic}`];
  const [css, most] = texture(theme, dark, pic) || ['none', 0];
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.body.style.background = `${backdrop(theme, dark)} fixed`;
  const look = document.querySelector('#look');
  look.style.background = css;
  look.style.opacity = most * theme.amount;
}
// It waits in the background undrawn, and catches up when it comes on screen.
const onShow = () => { if (!document.hidden) draw(); };
document.addEventListener('visibilitychange', onShow);
night.addEventListener('change', onShow);
chrome.storage.onChanged.addListener(c => { if (c.spaces) onShow(); });
draw();
