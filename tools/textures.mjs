// Makes the texture pictures in extension/textures: seamless tiles of see-through
// black (shade) and white (light), so they work on any color as a plain layer.
// Each one is a surface with height, lit from the top left.
//   node tools/textures.mjs [name ...]
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../tests/harness.mjs';

const N = 1024, OUT = path.resolve(import.meta.dirname, '../extension/textures');
const field = fn => { const a = new Float32Array(N * N); for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) a[i] = fn(x, y, i); return a; };
const wrap = v => (v + N * 8) & (N - 1);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const random = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Seamless noise, about -1 to 1. fx, fy: waves across the tile. */
function noise(fx, fy, seed) {
  const angle = new Float32Array(fx * fy * 2);
  for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) { const t = hash(i, j, seed) * 6.2832; angle[(j * fx + i) * 2] = Math.cos(t); angle[(j * fx + i) * 2 + 1] = Math.sin(t); }
  const ease = t => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const u = (x / N) * fx, v = (y / N) * fy, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const at = (p, q) => { const k = ((((j + q) % fy) + fy) % fy * fx + (((i + p) % fx) + fx) % fx) * 2; return angle[k] * (a - p) + angle[k + 1] * (b - q); };
    return 1.5 * mix(mix(at(0, 0), at(1, 0), ease(a)), mix(at(0, 1), at(1, 1), ease(a)), ease(b));
  };
}
function layers(fx, fy, octaves, seed, gain = 0.5) {
  const all = Array.from({ length: octaves }, (_, k) => noise(fx << k, fy << k, seed + k));
  return (x, y) => { let s = 0, w = 1, t = 0; for (const f of all) { s += f(x, y) * w; t += w; w *= gain; } return s / t; };
}
/** Scattered points: distance to the nearest two, in cells, and which they are. */
function cells(n, seed, jitter = 1) {
  const size = N / n;
  return (x, y) => {
    const u = x / size, v = y / size, i = Math.floor(u), j = Math.floor(v);
    let d1 = 9, d2 = 9, id = 0, id2 = 0, dx = 0, dy = 0;
    for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) {
      const ci = ((i + p) % n + n) % n, cj = ((j + q) % n + n) % n;
      const ex = i + p + 0.5 + (hash(ci, cj, seed) - 0.5) * jitter - u, ey = j + q + 0.5 + (hash(ci, cj, seed + 9) - 0.5) * jitter - v, d = Math.hypot(ex, ey);
      if (d < d1) { d2 = d1; id2 = id; d1 = d; id = cj * n + ci; dx = ex; dy = ey; } else if (d < d2) { d2 = d; id2 = cj * n + ci; }
    }
    return { d1, d2, id, id2, dx, dy };
  };
}
/** How bright each point of a height map is. */
function light(h, slope) {
  return field((x, y, i) => {
    const gx = (h[y * N + wrap(x + 1)] - h[y * N + wrap(x - 1)]) * slope, gy = (h[wrap(y + 1) * N + x] - h[wrap(y - 1) * N + x]) * slope;
    return (0.5 * gx + 0.62 * gy + 0.6) / Math.sqrt(gx * gx + gy * gy + 1);
  });
}
function blur(a, r) {
  let out = a;
  for (const [sx, sy] of [[1, 0], [0, 1], [1, 0], [0, 1]]) { const from = out; out = field((x, y) => { let s = 0; for (let k = -r; k <= r; k++) s += from[wrap(y + k * sy) * N + wrap(x + k * sx)]; return s / (2 * r + 1); }); }
  return out;
}
const sum = (...parts) => field((x, y, i) => parts.reduce((s, [a, w]) => s + a[i] * w, 0));

const make = {
  paper() {
    // Fine tooth, with pressed fibres running every which way.
    const tooth = layers(230, 230, 2, 3, 0.8), soft = layers(60, 60, 3, 5, 0.6), mottle = layers(9, 9, 4, 8), bend = layers(9, 9, 2, 12), h = field((x, y) => tooth(x, y) * 0.42 + soft(x, y) * 0.9);
    const rnd = random(5);
    for (let k = 0; k < 2600; k++) {
      let x = rnd() * N, y = rnd() * N, a = rnd() * 6.28; const len = 14 + rnd() * 46, up = 0.35 + rnd() * 0.5;
      for (let t = 0; t < len; t++) { const e = Math.sin((t / len) * 3.14) * up; h[wrap(Math.round(y)) * N + wrap(Math.round(x))] += e; h[wrap(Math.round(y) + 1) * N + wrap(Math.round(x))] += e * 0.6; a += bend(wrap(x | 0), wrap(y | 0)) * 0.09; x += Math.cos(a); y += Math.sin(a); }
    }
    return sum([light(blur(h, 1), 1.5), 1], [field(mottle), 0.1]);
  },
  crumpled() {
    // Many straight folds, each showing only in places, so flat facets meet in sharp creases.
    const wx = layers(4, 4, 3, 61, 0.45), wy = layers(4, 4, 3, 67, 0.45), rnd = random(23), folds = [];
    for (let k = 0; k < 34; k++) { const f = 1.2 + 7.5 * (k / 34) ** 1.3, t = rnd() * 6.28, a = Math.round(Math.cos(t) * f), b = Math.round(Math.sin(t) * f); if (a || b) folds.push({ a, b, o: rnd(), w: (0.7 + rnd() * 0.6) / Math.hypot(a, b) ** 0.82, on: noise(2 + (k % 4), 2 + ((k * 3) % 4), 200 + k) }); }
    const h = field((x, y) => { let z = 0; const X = x + wx(x, y) * 46, Y = y + wy(x, y) * 46; for (const { a, b, o, w, on } of folds) { const t = (X * a + Y * b) / N + o; z += w * smooth(-0.12, 0.3, on(x, y)) * Math.abs((t - Math.floor(t)) * 2 - 1); } return z * 62; });
    return sum([light(blur(h, 1), 0.85), 1], [light(field(layers(170, 170, 2, 5, 0.7)), 1), 0.16]);
  },
  linen() {
    const T = 128, w = N / T, h = new Float32Array(N * N);
    const wob = layers(6, 40, 2, 31), wob2 = layers(40, 6, 2, 32), fluff = layers(200, 200, 2, 33, 0.8);
    const tone = field((x, y, i) => {
      const u = x / w + wob(x, y) * 0.32, v = y / w + wob2(x, y) * 0.32, a = Math.floor(u), b = Math.floor(v), over = ((a + b) & 1) === 0;
      const ia = ((a % T) + T) % T, ib = ((b % T) + T) % T, fu = u - a - 0.5, fv = v - b - 0.5;
      const across = over ? fu : fv, along = over ? fv : fu, id = over ? ia : ib + 500;
      const width = 0.40 + 0.16 * hash(id, over ? ib >> 3 : ia >> 3, 7);
      const round = Math.sqrt(Math.max(0, 1 - (across / width) ** 2)) * (0.55 + 0.45 * Math.cos(along * 3.1));
      h[i] = round * 1.1 + fluff(x, y) * 0.16;
      return (hash(id, 3, 7) - 0.5) * 0.7 + (hash(id, (over ? ib : ia) >> 4, 11) - 0.5) * 0.5 + round * 0.5;
    });
    return sum([light(h, 1.1), 0.8], [tone, 0.5]);
  },
  cement() {
    // Cast concrete: sandy, faintly stained, with a few air bubbles of all sizes.
    const sand = layers(210, 210, 2, 41, 0.8), rough = layers(40, 40, 4, 42, 0.6), swell = layers(4, 4, 5, 43, 0.6), stain = layers(4, 3, 6, 47, 0.6), streak = layers(26, 3, 3, 48), sets = [[17, 0.13, 0.13, 52], [44, 0.1, 0.2, 53], [100, 0.07, 0.3, 54]].map(([n, share, r, seed]) => ({ c: cells(n, seed), share, r, seed }));
    const hole = new Float32Array(N * N);
    const h = field((x, y, i) => {
      for (const { c, share, r, seed } of sets) { const p = c(x + rough(x, y) * 5, y + rough(y, x) * 5); if (hash(p.id, 1, seed) < share) hole[i] = Math.max(hole[i], 1 - smooth(0.55, 1, p.d1 / (r * (0.35 + 0.65 * hash(p.id, 2, seed))))); }
      return sand(x, y) * 0.75 + rough(x, y) * 1.5 + swell(x, y) * 5 - hole[i] * 2.6;
    });
    return sum([light(h, 0.9), 0.85], [field(stain), 0.42], [field(streak), 0.14], [hole, -0.3]);
  },
  brick() {
    const rows = 14, cols = 4, bh = N / rows, bw = N / cols, rough = layers(90, 90, 4, 71, 0.7), warp = layers(24, 24, 3, 73), dirt = layers(7, 9, 5, 75, 0.6), tone = new Float32Array(N * N);
    const h = field((x, y, i) => {
      const yy = y + warp(x, y) * 5, r = Math.floor(yy / bh), row = ((r % rows) + rows) % rows, xx = x + warp(y, x) * 5 + (row & 1 ? bw / 2 : 0), k = Math.floor(xx / bw), col = ((k % cols) + cols) % cols;
      const e = Math.min(xx - k * bw, (k + 1) * bw - xx, yy - r * bh, (r + 1) * bh - yy) + rough(x, y) * 2.5;
      const on = smooth(4, 9.5, e), id = row * 31 + col;
      tone[i] = on * ((hash(id, 1, 8) - 0.5) * 1.05 + dirt(x, y) * 0.75) + (1 - on) * 0.62;
      return on * 5.5 + rough(x, y) * mix(1.1, 1.5, on) + on * dirt(x * 2, y * 2) * 1.6 + on * (hash(id, 2, 8) - 0.5) * 0.02 * (yy - r * bh);
    });
    return sum([light(h, 0.62), 1], [tone, 0.6]);
  },
  gravel() {
    // Rounded pebbles of three sizes, small ones lying in the gaps.
    const wx = layers(22, 22, 3, 81), wy = layers(22, 22, 3, 83), rough = layers(120, 120, 3, 85, 0.7), tone = new Float32Array(N * N);
    const sets = [[24, 0.62, 87, 1], [40, 0.75, 88, 0.62], [70, 1, 89, 0.36]].map(([n, share, seed, size]) => ({ c: cells(n, seed, 0.85), share, seed, size }));
    const h = field((x, y, i) => {
      const X = x + wx(x, y) * 11, Y = y + wy(x, y) * 11; let best = -2;
      tone[i] = -2.4;
      for (const { c, share, seed, size } of sets) {
        const p = c(X, Y); if (hash(p.id, 1, seed) > share) continue;
        const t = hash(p.id, 7, seed) * 3.14, q = 0.72 + 0.28 * hash(p.id, 8, seed), u = p.dx * Math.cos(t) + p.dy * Math.sin(t), v = (p.dy * Math.cos(t) - p.dx * Math.sin(t)) / q;
        const inside = Math.min(1 - Math.hypot(u, v) / 0.62, (p.d2 - p.d1) * 1.6); if (inside <= 0) continue;
        const z = Math.sqrt(1 - (1 - Math.min(1, inside * 1.5)) ** 2) * 15 * size + size * 5; if (z <= best) continue;
        best = z; tone[i] = (hash(p.id, 2, seed) - 0.5) * 1.7 + rough(x, y) * 0.3 - (1 - smooth(0, 0.22, inside)) * 0.9;
      }
      return best + rough(x, y) * 0.7;
    });
    return sum([light(blur(h, 1), 0.5), 1], [tone, 0.42]);
  },
  knurled() {
    const a = 32, b = 18, fine = layers(180, 20, 2, 91, 0.8), wear = layers(3, 3, 4, 93), tri = t => 1 - Math.abs((t - Math.floor(t)) * 2 - 1);
    const h = field((x, y) => { const u = (x * a + y * b) / N, v = (x * a - y * b) / N; return Math.min(1, Math.min(tri(u), tri(v)) * 1.25) * 9; });
    const lit = light(blur(h, 1), 0.6);
    return field((x, y, i) => lit[i] * 1.0 + Math.max(0, lit[i] - 0.86) * 2.2 + fine(x, y) * 0.07 + wear(x, y) * 0.16);
  },
  brushed() {
    const a = layers(3, 330, 2, 95, 0.8), b = layers(9, 200, 2, 97, 0.8), sheen = layers(2, 3, 2, 99);
    return field((x, y) => a(x, y) + b(x, y) * 0.8 + sheen(x, y) * 0.7);
  },
  leather() {
    const wx = layers(20, 20, 3, 101), wy = layers(20, 20, 3, 103), fine = layers(160, 160, 2, 105, 0.7), sag = layers(4, 4, 3, 107), c = cells(58, 109), dark = new Float32Array(N * N);
    const h = field((x, y, i) => { const p = c(x + wx(x, y) * 14, y + wy(x, y) * 14), e = p.d2 - p.d1; dark[i] = 1 - smooth(0, 0.2, e); return smooth(0, 0.42, e) * 4.2 + (hash(p.id, 1, 2) - 0.5) * 0.8 + fine(x, y) * 0.35 + sag(x, y) * 6; });
    return sum([light(h, 0.6), 1], [dark, -0.32]);
  },
  wood() {
    const bend = layers(2, 1, 3, 111, 0.4), fibre = layers(280, 4, 3, 113, 0.75), pores = layers(190, 14, 2, 115, 0.8), tone = layers(5, 1, 3, 117), knotx = 700, knoty = 420;
    return field((x, y) => {
      const kx = ((x - knotx + N * 1.5) % N) - N / 2, ky = ((y - knoty + N * 1.5) % N) - N / 2, knot = Math.exp(-((kx / 95) ** 2 + (ky / 210) ** 2));
      const r = (x / N) * 24 + bend(x, y) * 1.5 + knot * 5.2 * Math.sign(kx || 1) * (1 - Math.exp(-Math.abs(kx) / 28)), ring = r - Math.floor(r), late = ring ** 2.4 * (1 - smooth(0.86, 1, ring)), band = 0.55 + 0.45 * hash(((Math.floor(r) % 24) + 24) % 24, 1, 4);
      return -late * 1.25 * band + fibre(x, y) * 0.8 - smooth(0.3, 0.62, pores(x, y)) * 0.5 + tone(x, y) * 0.5;
    });
  },
  grass: null, // drawn blade by blade in the browser, below
  marble() {
    const wx = layers(3, 3, 6, 121, 0.55), wy = layers(3, 3, 6, 123, 0.55), soft = layers(3, 3, 5, 129), keep = layers(4, 4, 3, 131);
    const vein = (x, y, a, b, k, w, o) => { const t = (x * a + y * b) / N + wx(x, y) * k + o, d = Math.abs(t - Math.round(t)); return (1 - smooth(0, w, d)) + 0.35 * (1 - smooth(0, w * 7, d)); };
    return field((x, y) => { const s = smooth(-0.25, 0.3, keep(x, y)); return soft(x, y) * 0.65 - vein(x, y, 2, 1, 0.75, 0.022, 0) * mix(0.25, 1, s) - vein(x + wy(x, y) * 90, y, 3, 3, 0.9, 0.018, 0.4) * 0.5 * (1 - s) - vein(x, y + wy(x, y) * 60, -1, 4, 1.1, 0.012, 0.2) * 0.3 * s; });
  },
  clouds() {
    const wx = layers(2, 2, 4, 131), wy = layers(2, 2, 4, 133), a = layers(2, 2, 8, 135, 0.58), fine = layers(6, 6, 6, 137, 0.6);
    return field((x, y) => { const v = a(x + wx(x, y) * 110, y + wy(x, y) * 110) + fine(x, y) * 0.16; return v + smooth(0, 0.35, v) * 0.35; });
  },
  smoke() {
    const a = layers(2, 2, 4, 141), b = layers(2, 2, 4, 143), c = layers(2, 2, 4, 145), d = layers(2, 2, 4, 147), e = layers(2, 2, 5, 149);
    const h = field((x, y) => { const p = a(x, y) * 260, q = b(x, y) * 260, r = c(x + p, y + q) * 330, s = d(x + p, y + q) * 330; return e(x + r, y + s); });
    return sum([h, 1.6], [light(field((x, y, i) => h[i] * 60), 0.5), 0.55]);
  },
};

make.grain = () => { const r = random(3); return field(() => r() + r() - 1); };

/** Stretch to the same strength for all: mid grey on average, soft at both ends. */
function level(a) {
  let m = 0, s = 0;
  for (const v of a) m += v; m /= a.length;
  for (const v of a) s += (v - m) ** 2; s = Math.sqrt(s / a.length);
  return Uint8Array.from(a, v => Math.round(127.5 + 127 * Math.tanh(((v - m) / s) * 0.42)));
}

make.grain = () => { const r = random(3); return field(() => r() + r() - 1); };

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(make);
const b = await launch();
try {
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
  const page = await b.attach(targetId);
  for (const name of wanted) {
    let grey = null;
    if (make[name]) grey = level(make[name]());
    else {
      const raw = await page.run(N => { // grass, seen from above: thousands of curved blades, lighter towards the top
        let seed = 7; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#141414'; g.fillRect(0, 0, N, N);
        const total = 15000;
        for (let i = 0; i < total; i++) {
          const k = i / total, x = rnd() * N, y = rnd() * N, len = 46 + rnd() * 62, a = -Math.PI / 2 + (rnd() - 0.5) * 2.3, bend = (rnd() - 0.5) * 1.3, w = 2.4 + rnd() * 3.2, tone = 40 + k * 125 + (rnd() - 0.5) * 80;
          const mx = Math.cos(a) * len * 0.5, my = Math.sin(a) * len * 0.5, tx = mx + Math.cos(a + bend) * len * 0.5, ty = my + Math.sin(a + bend) * len * 0.5, nx = -Math.sin(a) * w / 2, ny = Math.cos(a) * w / 2;
          for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
            const X = x + ox, Y = y + oy; if (X < -120 || X > N + 120 || Y < -120 || Y > N + 120) continue;
            const f = g.createLinearGradient(X, Y, X + tx, Y + ty), lo = Math.max(0, tone * 0.45), hi = Math.min(255, tone * 1.15);
            f.addColorStop(0, `rgb(${lo},${lo},${lo})`); f.addColorStop(1, `rgb(${hi},${hi},${hi})`); g.fillStyle = f;
            g.beginPath(); g.moveTo(X - nx, Y - ny); g.quadraticCurveTo(X + mx - nx, Y + my - ny, X + tx, Y + ty); g.quadraticCurveTo(X + mx + nx, Y + my + ny, X + nx, Y + ny); g.fill();
            g.strokeStyle = `rgba(0,0,0,.28)`; g.lineWidth = 0.7; g.beginPath(); g.moveTo(X + nx, Y + ny); g.quadraticCurveTo(X + mx + nx, Y + my + ny, X + tx, Y + ty); g.stroke();
          }
        }
        const d = g.getImageData(0, 0, N, N).data; let s = ''; for (let i = 0; i < N * N; i++) s += String.fromCharCode(d[i * 4]); return btoa(s);
      }, N);
      grey = level(Buffer.from(raw, 'base64'));
    }
    const data = await page.run(async (s, N, q) => {
      const a = atob(s), im = new ImageData(N, N); for (let i = 0; i < N * N; i++) { const v = a.charCodeAt(i) * 2 - 255, c = v > 0 ? 255 : 0; im.data.set([c, c, c, Math.round(Math.abs(v) / 6) * 6], i * 4); }
      const c = new OffscreenCanvas(N, N); c.getContext('2d').putImageData(im, 0, 0); const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
      let t = ''; for (const x of u) t += String.fromCharCode(x); return btoa(t);
    }, (name === 'grain' ? Buffer.concat(Array.from({ length: 256 }, (_, y) => Buffer.from(grey.slice(y * N, y * N + 256)))) : Buffer.from(grey)).toString('base64'), name === 'grain' ? 256 : N, 0.72);
    fs.writeFileSync(path.join(OUT, `${name}.webp`), Buffer.from(data, 'base64'));
    console.log(name, `${Math.round(data.length * 0.75 / 1024)} KB`);
  }
} finally { await b.close(); }
