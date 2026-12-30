import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { toUrl, uniqueName, matchPins, syncGroups, isBlankUrl, sameSite } from '../extension/lib.js';
import { HUE, cleanTheme, nearestColor, plainTheme, freshHue, shade, TEXTURES, textureName } from '../extension/theme.js';

test('address text becomes a URL or a search', () => {
  assert.equal(toUrl('github.com/a'), 'https://github.com/a');
  assert.equal(toUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(toUrl('https://x.y'), 'https://x.y');
  assert.equal(toUrl('chrome://settings'), 'chrome://settings');
  for (const t of ['hello', 'what is a.b c', 'javascript:alert(1)', '', 'node.js tips']) assert.equal(toUrl(t), null, t);
  assert.ok(isBlankUrl('chrome://newtab/') && !isBlankUrl('https://a.b'));
});

test('space names stay unique', () => {
  const s = [{ id: '1', name: 'Work' }, { id: '2', name: 'Work 2' }];
  assert.equal(uniqueName('Work', s), 'Work 3');
  assert.equal(uniqueName('Work', s, '1'), 'Work');
  assert.equal(uniqueName('  ', s), 'New space');
});

test('pins match by binding first, then by address, one tab each', () => {
  const pins = [{ id: 'a', url: 'https://a.com/' }, { id: 'b', url: 'https://b.com' }];
  const tabs = [{ id: 1, url: 'https://a.com' }, { id: 2, url: 'https://a.com/deep' }, { id: 3, url: 'https://a.com' }];
  assert.deepEqual(matchPins(pins, tabs, {}), { a: 1 });
  assert.deepEqual(matchPins(pins, tabs, { 2: 'a' }), { a: 2 });
});

test('groups: rename and recolour flow both ways, restart matches by name', () => {
  let n = 0, now = 0; const id = () => `n${++n}`;
  const spaces = [{ id: 'home', name: 'Home', color: 'purple' }, { id: 'w', name: 'Work', color: 'blue' }];
  const map = {}; const sync = (...g) => syncGroups(g.map(([id, title, color]) => ({ id, title, color })), spaces, map, id, now += 2000, true);
  assert.deepEqual(sync([5, 'Work', 'red']).push, [{ id: 5, title: 'Work', color: 'blue' }]);
  sync([5, 'Job', 'green']); assert.deepEqual(spaces[1], { id: 'w', name: 'Job', color: 'green' });
  spaces[1].name = 'Office'; assert.deepEqual(sync([5, 'Job', 'green']).push, [{ id: 5, title: 'Office', color: 'green' }]);
  sync(); assert.equal(spaces.length, 2); // a named space outlives its group
  sync([9, '', 'pink']); assert.equal(spaces[2].auto, true);
  sync([9, 'Office', 'pink']); sync([9, 'Office', 'pink']); // Chrome may set the title late on restore
  assert.equal(map[9].space, 'w'); assert.equal(spaces.length, 2);
});
test('typing a group name letter by letter never merges or renames another space', () => {
  let n = 0, now = 10000; const id = () => `n${++n}`;
  const spaces = [{ id: 'home', name: 'Home' }, { id: 'p', name: 'Play' }, { id: 'w', name: 'Work' }]; for (const s of spaces) s.color = 'blue';
  const map = {}; let g = [{ id: 1, title: 'Play', color: 'blue' }, { id: 2, title: 'Work', color: 'blue' }];
  syncGroups(g, spaces, map, id, now);
  for (const title of ['', 'P', 'Pl', 'Pla', 'Play', 'Play ', 'Play 2']) { g = [g[0], { id: 2, title, color: 'blue' }]; assert.deepEqual(syncGroups(g, spaces, map, id, now += 130).push, []); }
  now += 5000; syncGroups(g, spaces, map, id, now); assert.deepEqual(spaces.map(s => s.name), ['Home', 'Play', 'Play 2']); assert.equal(map[2].space, 'w');
  for (const title of ['', 'P', 'Play', 'Playt', 'Playtime']) { const x = [...g, { id: 3, title, color: 'red' }]; assert.deepEqual(syncGroups(x, spaces, map, id, now += 130).push, []); }
  assert.deepEqual(spaces.map(s => s.name), ['Home', 'Play', 'Play 2', 'Playtime']);
  // Even with a long pause on a name that is taken, the other space is left alone.
  const pause = [...g, { id: 3, title: 'Play', color: 'red' }]; syncGroups(pause, spaces, map, id, now += 100); syncGroups(pause, spaces, map, id, now += 9000);
  assert.deepEqual(spaces.map(s => s.name), ['Home', 'Play', 'Play 2', 'Play 3']); assert.notEqual(map[3].space, 'p');
});
test('sameSite: the pinned host and those below it', () => {
  const pin = 'https://www.makerworld.com/en';
  for (const u of ['https://makerworld.com/en/models/1', 'http://cdn.makerworld.com/x']) assert.ok(sameSite(u, pin), u);
  for (const u of ['https://notmakerworld.com/', 'https://bambulab.com/', 'about:blank', '', 'https://makerworld.com.evil.io/']) assert.ok(!sameSite(u, pin), u);
  assert.ok(!sameSite('https://mail.google.com/', 'https://docs.google.com/')); assert.ok(!sameSite('http://localhost:2/', 'http://localhost:1/'));
});
test('themes survive nonsense, and the nearest group color is sensible', () => {
  for (const bad of [null, 4, {}, { colors: [] }, { colors: 'x' }]) assert.equal(cleanTheme(bad), null);
  const t = cleanTheme({ colors: [{ h: -30, v: 9 }, { h: 'x' }, {}, {}], depth: NaN, look: 'neon', texture: 'picture', amount: -1 });
  assert.deepEqual(t, { colors: [{ h: 330, v: 1 }, { h: 0, v: 0.6 }, { h: 0, v: 0.6 }], depth: 0.4, look: 'auto', texture: 'none', amount: 0 });
  assert.equal(cleanTheme({ colors: [{ h: 1, v: 1 }], texture: 'waves', amount: 1 }).texture, 'none'); // patterns that were replaced
  assert.ok(TEXTURES.every(t => textureName(t))); for (const t of TEXTURES.slice(2, -1)) assert.ok(fs.statSync(new URL(`../extension/textures/${t}.webp`, import.meta.url)).size > 5000, t);
  for (const c of Object.keys(HUE)) assert.equal(nearestColor(plainTheme(c)), c);
  assert.ok([...Array(30)].reduce(l => [...l, { colors: [{ h: freshHue(l), v: 1 }] }], []).every(x => x.colors[0].h >= 0));
});
test('text stays readable on every color, at every strength', () => {
  const lin = ([L, C, h]) => { // oklch -> linear sRGB, clipped to what a screen can show
    const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180);
    const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map(x => x ** 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(x => Math.min(1, Math.max(0, x)));
  };
  const enc = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), dec = x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const over = (top, alpha, under) => top.map((x, i) => dec(enc(x) * alpha + enc(under[i]) * (1 - alpha)));
  let low = [99, 99];
  for (const dark of [false, true]) for (let h = 0; h < 360; h += 10) for (const v of [0, 0.5, 1]) for (const d of [0, 0.5, 1]) for (const shift of [-0.03, 0.03]) {
    const bg = lin(shade({ h, v }, d, dark, shift)); const text = lin(dark ? [0.95, 0.01, 290] : [0.27, 0.03, 290]);
    low = [Math.min(low[0], ratio(text, bg)), Math.min(low[1], ratio(over(text, dark ? 0.76 : 0.8, bg), bg))];
  }
  assert.ok(low[0] >= 7, `text ${low[0]}`); assert.ok(low[1] >= 4.5, `quiet text ${low[1]}`);
});

import { landing, snap, give, pullFor, FULL } from '../extension/swipe.js';
test('a swipe moves one space at most, however fast, and only if it was meant', () => {
  const at = (gone, speed, travel = gone, width = 360) => landing({ gone, travel, speed, width });
  for (const speed of [1, 3, 10, 50]) for (const gone of [40, 200, 360, 2000]) { assert.equal(at(gone, speed), 1); assert.equal(at(-gone, -speed), -1); }
  assert.equal(at(60, 0), 0); assert.equal(at(-60, 0), 0); // too little, at rest
  assert.equal(at(200, 0), 1); // far enough, however slow
  assert.equal(at(250, -3), 0); // flicked back
  assert.equal(at(3, 5), 0); // hardly touched
  assert.equal(at(-150, 0, 4), 0); // caught hold of while it was sliding in
  assert.equal(at(-150, 2, 40), 1); // and flicked on
});
test('the snap starts at the speed of the fingers, never overshoots and is brisk', () => {
  for (const [from, to] of [[0.2, 1], [0.8, 0], [2.9, 3], [1, 2]]) for (const speed of [-0.05, -0.002, 0, 0.002, 0.05]) {
    const x = snap(from, to, speed), side = Math.sign(from - to);
    assert.ok(Math.abs(x(0) - from) < 1e-9);
    for (let t = 0; t < 900; t += 4) assert.ok((x(t) - to) * side >= -1e-9, `${from} to ${to} at ${speed}: past it after ${t} ms`);
    assert.ok(Math.abs(x(260) - to) < 0.02, `${from} to ${to} at ${speed}: ${x(260)} after 260 ms`);
  }
  assert.ok(Math.abs(snap(0, 1, 0)(60)) < 0.6, 'not at once either');
});
test('pulling stays with the fingers for half a page and then eases into the next, never past it', () => {
  for (const p of [0, 0.1, 0.3, 0.5]) assert.equal(give(p), p);
  let last = 0; for (let p = 0; p <= FULL; p += 0.01) { assert.ok(give(p) >= last && give(p) < 1); last = give(p); assert.ok(Math.abs(give(-p) + give(p)) < 1e-12); }
  for (const x of [-0.9, -0.4, 0, 0.45, 0.7, 0.95]) assert.ok(Math.abs(give(pullFor(x)) - x) < 1e-9);
});
