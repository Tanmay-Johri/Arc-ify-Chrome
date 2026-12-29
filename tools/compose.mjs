// Puts the window captures of screenshots.mjs on their backgrounds, with labels. Nothing inside the windows is changed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../tests/harness.mjs';

const W = 1400, H = 850, TOP = 47, LEFT = 56; // the window, and where a page starts in it when the sidebar is hidden
const POINTER = (x, y, more = '') => `<svg style="position:absolute;left:${x}px;top:${y}px;filter:drop-shadow(0 3px 5px #000a);${more}" viewBox="0 0 24 34" width="26"><path d="M2 2v25l6-5.500 4 9.500 4.500-2-4-9h8z" fill="#000" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`;
const CSS = `
  * { box-sizing: border-box } body { margin: 0; background: transparent; font-family: -apple-system, system-ui; -webkit-font-smoothing: antialiased }
  #s { position: relative; width: 1600px; overflow: hidden; border-radius: 32px; color: #f5f5f7; background: #000 } img { display: block }
  h1 { font-size: 76px; line-height: 1.04; font-weight: 700; letter-spacing: -.034em; margin: 0; text-align: center } h2 { font-size: 26px; line-height: 1.4; font-weight: 450; letter-spacing: -.015em; margin: 16px 0 0; text-align: center; color: #a1a1a6 }
  .win { position: absolute; filter: drop-shadow(0 0 1px #fff6) drop-shadow(0 40px 60px #000c) } .win img { width: 100% }
  .crop { position: absolute; overflow: hidden; border-radius: 22px; box-shadow: 0 0 0 1px #ffffff1f, 0 30px 60px #0009 } .crop img { position: absolute }
  .n { position: absolute; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%; background: #0a84ff; color: #fff; font: 650 20px/38px system-ui; text-align: center; box-shadow: 0 0 0 4px #0a84ff40, 0 4px 14px #0008 }
  .ring { position: absolute; border: 3px solid #0a84ff; border-radius: 14px; box-shadow: 0 0 0 5px #0a84ff33 }
  .key { position: absolute; display: grid; gap: 30px 44px } .key div { padding-left: 54px; position: relative; font-size: 19px; line-height: 1.42; color: #a1a1a6; letter-spacing: -.01em } .key b { display: block; color: #f5f5f7; font-weight: 600; font-size: 21px } .key i { position: absolute; left: 19px; top: 19px; font-style: normal }`;
const glow = (...spots) => `background:${spots.map(([x, y, r, c]) => `radial-gradient(${r}% ${r * 1.2}% at ${x}% ${y}%, ${c}, transparent)`).join()}, #060608;`;
const ring = (x, y, w, h, pad = 8) => `<div class="ring" style="left:${x - pad}px;top:${y - pad}px;width:${w + pad * 2}px;height:${h + pad * 2}px"></div>`;
const num = (n, x, y) => `<div class="n" style="left:${x}px;top:${y}px">${n}</div>`;

/** name: html, or a list of [html, milliseconds] for a moving one. `img` gives the address of a capture. */
export function sheets(at, img) {
  const win = (name, x, y, w, more = '', style = '') => `<div class="win" style="left:${x}px;top:${y}px;width:${w}px;height:${w * H / W}px;${style}"><img src="${img(name)}">${more}</div>`;
  /** Part of a window, enlarged: x, y, w, h of the window shown in a box of this width. */
  const crop = (name, [x, y, w, h], left, top, width, more = '') => { const k = width / w; return `<div class="crop" style="left:${left}px;top:${top}px;width:${width}px;height:${h * k}px"><img style="width:${W * k}px;left:${-x * k}px;top:${-y * k}px" src="${img(name)}">${more}</div>`; };
  const page = (height, look, title, line, inside) => `<div id="s" style="${look}height:${height}px"><div style="padding-top:84px"><h1>${title}</h1><h2>${line}</h2></div>${inside}</div>`;
  const names = ['explore', 'relax', 'learn', 'work'], side = [65, 86, 360, 755]; // the sidebar in the window
  at.icon = { open: 1214.5, 'toggle-0': 1214.5, 'toggle-1': 1250.5 }; // our button in the toolbar, all at 23 from the top
  const out = {};

  out.sidebar = page(1190, glow([20, 20, 60, '#2b2f55'], [85, 60, 65, '#5a2f5f'], [50, 110, 60, '#7a3d4a']), 'Every tab in its place.', 'Favorites on top. This space’s sites below. Everything else under the line.', win('open', 120, 296, 1360));

  const card = i => { const w = 356; return crop(`empty-${names[i]}`, side, 58 + i * (w + 20), 290, w); };
  out.spaces = page(1090, glow([15, 100, 60, '#26262b'], [85, 100, 60, '#1b2740'], [45, 100, 50, '#3a1f22']), 'A space for everything.', 'Each with its own sites, colors and texture.', names.map((n, i) => card(i)).join(''));

  const swipes = fs.readdirSync(at.dir).filter(f => /^swipe-\d+\.png$/.test(f)).sort().map(f => f.slice(0, -4)), each = (swipes.length - 1) / 3;
  const stage = inside => `<div id="s" style="width:1500px;height:960px;${glow([10, 0, 70, '#2a2a30'], [90, 100, 70, '#22242e'])}">${inside}</div>`;
  out.swipe = swipes.map((n, i) => [stage(win(n, 50, 50, 1400)), i % each === 0 ? 1100 : 34]);

  const hovers = fs.readdirSync(at.dir).filter(f => /^hover-\d+\.png$/.test(f)).sort().map(f => f.slice(0, -4)), last = hovers.at(-1);
  const at2 = (n, x, ms) => [stage(win(n, 50, 50, 1400, POINTER(x, 380))), ms], ease = t => (t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
  out.hover = [at2(hovers[0], 640, 700), ...Array.from({ length: 14 }, (_, i) => at2(hovers[0], 640 - 583 * ease((i + 1) / 14), 34)), at2(hovers[0], 57, 90),
    ...hovers.slice(1, -1).map(n => at2(n, 57, 26)), at2(last, 57, 250), ...Array.from({ length: 8 }, (_, i) => at2(last, 57 + 110 * ease((i + 1) / 8), 34)), at2(last, 167, 1500), ...Array.from({ length: 12 }, (_, i) => at2(last, 167 + 473 * ease((i + 1) / 12), 34)),
    ...hovers.slice(1, -1).reverse().map(n => at2(n, 640, 26))];

  const near = (n, click) => [stage(`${win(n, 50, 50, 1400, `<div class="ring" style="border-radius:50%;left:${at.icon[n] - 21}px;top:2px;width:42px;height:42px;${click ? 'background:#0a84ff66' : ''}"></div>${POINTER(at.icon[n] + 2, 26)}`)}`), click ? 160 : 1500];
  out.toggle = [near('toggle-0'), near('toggle-0', true), near('toggle-1'), near('toggle-1', true)];

  const [ex, ey, ew, eh] = at.editor, looks = ['leather', 'clouds', 'grass', 'smoke', 'marble', 'knurled'], k = 440 / ew;
  out.look = page(300 + eh * k + 80, glow([10, 100, 60, '#3a2030'], [90, 20, 60, '#1d2f3a']), 'Make it yours.', 'Any color. Fourteen textures, film grain, or your own picture.',
    `${crop('editor', [side[0] + ex, side[1] + ey, ew, eh], 80, 300, 440)}${looks.map((n, i) => crop(`look-${n}`, [side[0], side[1], 360, 360 * ((eh * k - 24) / 2) / 312], 560 + (i % 3) * 332, 300 + Math.floor(i / 3) * ((eh * k - 24) / 2 + 24), 312)).join('')}`);

  // The guide.
  const plain = (height, inside) => `<div id="s" style="height:${height}px;${glow([8, 0, 60, '#23263a'], [95, 100, 60, '#2c2233'])}">${inside}</div>`;
  const dev = at.install.dev, load = at.install.load, inPage = ([x, y, w, h]) => [x + LEFT, y + TOP, w, h];
  const mark = (box, f, n, where = 'left') => { const [x, y, w, h] = inPage(box).map(v => v * f); return ring(x, y, w, h) + (where === 'left' ? num(n, x - 38, y + h / 2) : num(n, x - 8, y + h + 8)); };
  out.install = plain(660, win('install', 80, 60, 1440, mark([dev[0], dev[1], 144, dev[3]], 1440 / W, 3) + mark(load, 1440 / W, 4, 'corner')));

  const f = 1440 / W, s = at.settings, row = ([x, y, w, h], n, wide = 440) => { const [bx, by, bw, bh] = inPage([x - (wide - w), y, wide, h]).map(v => v * f); return ring(bx - 10, by, bw + 16, bh, 6) + num(n, bx - 50, by + bh / 2); };
  out.settings = plain(930, win('settings', 80, 60, 1440, row([s.tabs[0], s.tabs[1], 200, 36], 1, 640) + row([s.expand[0], s.expand[1] - 6, 600, 32], 2, 600) + row(s.panels, 3, 600)));

  const y = at.pin.pin[1] + TOP - 14, q = 1240 / 680, t = 1240 / 560;
  out.pin = plain(440, `${crop('pin', [414, y, 680, 44], 180, 70, 1240, num(1, 1240 - 130, 22 * q))}${crop('toggle-1', [W - 560, 0, 560, 47], 180, 246, 1240, `<div class="ring" style="border-radius:50%;left:${(at.icon['toggle-1'] - W + 560) * t - 34}px;top:${23 * t - 34}px;width:68px;height:68px"></div>`)}${num(2, 180 + (at.icon['toggle-1'] - W + 560) * t, 246 + 47 * t + 32)}`);

  const g = 1080 / W, m = (n, x, y) => num(n, x * g, y * g), z = at.rows, sy = v => 86 + v; // window points to picture points
  out.setup = `<div id="s" style="height:1130px;${glow([12, 0, 60, '#2a2d4a'], [92, 90, 60, '#4a2a4a'])}">${win('open', 260, 70, 1080, m(1, -26, 420) + m(2, -26, 183) + m(3, 246, -22) + m(4, 700, -22) + m(5, at.icon.open, -22)
    + ring(8 * g, 47 * g + 4, 42 * g, 500 * g, 2) + [183, 323].map(y => `<div class="ring" style="border-radius:50%;border-color:#ffd60a;box-shadow:none;left:${28 * g - 11}px;top:${y * g - 11}px;width:22px;height:22px;border-width:2px"></div>`).join('') + ring(at.icon.open * g - 13, 23 * g - 13, 26, 26, 4) + ring(66 * g, 88 * g, 358 * g, 745 * g, 2) + m(6, 246, 872))}
    <div class="key" style="left:90px;top:838px;width:1420px;grid-template-columns:repeat(3,1fr)">${[
    ['Chrome’s tabs, as thin icons', 'Vertical, collapsed, and not opening on hover. The sidebar shows them with names, so these can stay small.'],
    ['Small gray dots', 'The empty page that waits in each space. Leave them alone; they keep the window open.'],
    ['Back, forward, reload', 'Where Chrome keeps them. The sidebar has no copy of its own.'],
    ['Address bar', 'Type here as always. ⌘T opens Google’s new tab page in the space you are in.'],
    ['The sidebar’s button', 'Pinned, so one click hides the sidebar or brings it back. So does ⇧⌘S.'],
    ['The sidebar, on the left', 'Next to the tabs. Gemini and Google Search open on the right, so they never swap places.'],
  ].map(([t, d], i) => `<div><i class="n">${i + 1}</i><b>${t}</b>${d}</div>`).join('')}</div></div>`;
  return out;
}

export async function compose(dir, OUT, only) {
  const at = { ...JSON.parse(fs.readFileSync(path.join(dir, 'at.json'), 'utf8')), dir };
  const b = await launch({ args: ['--window-size=1700,1400', '--allow-file-access-from-files'] });
  try {
    const all = Object.entries(sheets(at, n => `file://${path.join(dir, `${n}.png`)}`)).filter(([n]) => !only || only.split(',').includes(n));
    fs.writeFileSync(path.join(dir, 'blank.html'), '<!doctype html><meta charset="utf-8">');
    await Promise.all(all.map(async ([name, what]) => {
      const p = await b.attach((await b.send('Target.createTarget', { url: `file://${dir}/blank.html`, newWindow: true })).targetId);
      await new Promise(r => setTimeout(r, 500)); await p.cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      await p.run(css => { document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`); }, CSS);
      const draw = async (html, format, scale) => {
        await p.run(html => { document.body.innerHTML = html; return Promise.all([...document.images].map(i => i.decode())); }, html);
        const [width, height] = await p.run(() => { const r = document.querySelector('#s'); return [r.offsetWidth, r.offsetHeight]; });
        return Buffer.from((await p.cdp('Page.captureScreenshot', { format, ...(format === 'webp' && { quality: 90 }), captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale } })).data, 'base64');
      };
      if (typeof what === 'string') return fs.writeFileSync(path.join(OUT, `${name}.webp`), await draw(what, 'webp', 1.25));
      const args = ['-loop', '0', '-lossy', '-q', '72', '-m', '4'], tmp = path.join(dir, `frames-${name}`); fs.mkdirSync(tmp, { recursive: true });
      for (const [i, [html, ms]] of what.entries()) { const f = path.join(tmp, `${String(i).padStart(3, '0')}.png`); fs.writeFileSync(f, await draw(html, 'png', 0.8)); args.push('-d', String(ms), f); }
      execFileSync('img2webp', [...args, '-o', path.join(OUT, `${name}.webp`)], { stdio: 'ignore' });
    }));
  } finally { await b.close(); }
}
