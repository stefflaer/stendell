// Prozedural erzeugte Texturen und Materialien (keine Bilddateien nötig)
import * as THREE from './three.module.min.js';
import { mulberry32, clamp } from './util.js';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// kachelbares Wert-Rauschen (fbm), Werte 0..1
function fbm(w, h, { cells = 4, oct = 4, seed = 1, gain = 0.5 } = {}) {
  const out = new Float32Array(w * h);
  const rnd = mulberry32(seed * 9973 + 13);
  let amp = 1, total = 0;
  for (let o = 0; o < oct; o++) {
    const n = cells << o;
    const lat = new Float32Array(n * n);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * n, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % n) * n, yb = ((y0 + 1) % n) * n;
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * n, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % n, xb = (x0 + 1) % n;
        const a = lat[ya + xa], b = lat[ya + xb], c = lat[yb + xa], d = lat[yb + xb];
        const top = a + (b - a) * sx, bot = c + (d - c) * sx;
        out[y * w + x] += (top + (bot - top) * sy) * amp;
      }
    }
    total += amp; amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function lattice1D(n, rnd) { const a = []; for (let i = 0; i < n; i++) a.push(rnd()); return a; }
function sample1D(lat, f) { const n = lat.length; const i0 = Math.floor(f), t = f - i0; const s = t * t * (3 - 2 * t); return lat[((i0 % n) + n) % n] * (1 - s) + lat[(((i0 + 1) % n) + n) % n] * s; }

function newImg(w, h) { const c = cv(w, h), g = c.getContext('2d'); const img = g.createImageData(w, h); return { c, g, img, d: img.data, w, h }; }
function done(o) { o.g.putImageData(o.img, 0, 0); return o.c; }
function put(d, i, r, g, b, a = 255) { d[i] = clamp(r, 0, 255); d[i + 1] = clamp(g, 0, 255); d[i + 2] = clamp(b, 0, 255); d[i + 3] = a; }

function bumpFrom(w, h, fn) {
  const o = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = clamp(fn(x, y) * 255, 0, 255); put(o.d, (y * w + x) * 4, v, v, v); }
  return done(o);
}

// ---------------------------------------------------------------- Wände
function wallpaper(seed, { base = [206, 186, 94], stain = 0.4, grime = 0.5 } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 4, oct: 4, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 20, oct: 2, seed: seed + 2 });
  const lat = lattice1D(40, rnd);
  const streak = new Float32Array(w);
  for (let x = 0; x < w; x++) streak[x] = sample1D(lat, (x / w) * 40);
  for (let y = 0; y < h; y++) {
    const fy = y / h;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = base[0], g = base[1], b = base[2];
      const band = ((x >> 6) & 1) ? -6 : 5;
      const edge = (x % 64 < 2) ? -16 : 0;
      const nz = (nLow[y * w + x] - 0.5) * 38 + (nMid[y * w + x] - 0.5) * 16 + (rnd() - 0.5) * 12;
      r += band + edge + nz; g += band + edge + nz; b += band + edge + nz * 0.7;
      let dark = 0;
      const s = streak[x];
      if (s > 0.48) {
        const len = 0.1 + 0.75 * s * s;
        const f = clamp(1 - fy / len, 0, 1);
        dark += stain * f * f * (s - 0.4) * 2.2;
      }
      if (fy > 0.7) dark += (fy - 0.7) * grime * 1.0;
      dark += (nLow[y * w + x] > 0.62 ? (nLow[y * w + x] - 0.62) * 1.6 * stain : 0);
      r = r * (1 - dark) + 70 * dark; g = g * (1 - dark) + 48 * dark; b = b * (1 - dark) + 14 * dark;
      // Sockelleiste
      if (fy > 0.945) {
        const k = 0.65 + (nMid[y * w + x] - 0.5) * 0.3;
        r = 92 * k; g = 70 * k; b = 36 * k;
        if (fy < 0.952) { r *= 0.55; g *= 0.55; b *= 0.55; }
      } else if (fy > 0.938) { r *= 0.78; g *= 0.78; b *= 0.78; }
      if (fy < 0.016) { r += 12; g += 12; b += 8; }
      put(d, i, r, g, b);
    }
  }
  done(o);
  // Rautenmuster
  const gx = o.g;
  gx.fillStyle = 'rgba(120,96,28,0.075)';
  for (let yy = 0; yy < 15; yy++) for (let xx = 0; xx < 8; xx++) {
    const cx = xx * 64 + 32 + ((yy & 1) ? 0 : 0), cy = yy * 32 + 16;
    gx.beginPath(); gx.moveTo(cx, cy - 11); gx.lineTo(cx + 7, cy); gx.lineTo(cx, cy + 11); gx.lineTo(cx - 7, cy); gx.closePath(); gx.fill();
  }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5 + (nMid[y * w + x] - 0.5) * 0.5 + ((x % 64 < 2) ? -0.2 : 0)) };
}

function drywall(seed) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 3, oct: 5, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 16, oct: 3, seed: seed + 3 });
  for (let y = 0; y < h; y++) {
    const fy = y / h;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = nLow[y * w + x], m = nMid[y * w + x];
      let k = 1 + (n - 0.5) * 0.5 + (m - 0.5) * 0.15 + (rnd() - 0.5) * 0.05;
      let r = 150 * k, g = 142 * k, b = 118 * k;
      if (fy > 0.55) { r *= 0.86; g *= 0.86; b *= 0.84; }
      if (Math.abs(fy - 0.55) < 0.008) { r *= 0.55; g *= 0.55; b *= 0.5; }
      const wet = n > 0.6 ? (n - 0.6) * 2.5 : 0;
      r = r * (1 - wet * 0.6) + 60 * wet * 0.6; g = g * (1 - wet * 0.6) + 48 * wet * 0.6; b = b * (1 - wet * 0.6) + 30 * wet * 0.6;
      if (fy > 0.95) { r = 30 + m * 14; g = 28 + m * 12; b = 26 + m * 10; }
      put(d, i, r, g, b);
    }
  }
  done(o);
  // Risse
  o.g.strokeStyle = 'rgba(40,34,26,0.55)'; o.g.lineWidth = 1.2;
  for (let k = 0; k < 6; k++) {
    let x = rnd() * w, y = rnd() * h * 0.7; o.g.beginPath(); o.g.moveTo(x, y);
    for (let s = 0; s < 18; s++) { x += (rnd() - 0.5) * 26; y += rnd() * 14; o.g.lineTo(x, y); }
    o.g.stroke();
  }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5 + (nMid[y * w + x] - 0.5) * 0.6) };
}

function concrete(seed, { tint = [118, 118, 112], kind = 'wall', dark = 1 } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 3, oct: 5, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 24, oct: 2, seed: seed + 2 });
  const lat = lattice1D(36, rnd);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = nLow[y * w + x], m = nMid[y * w + x];
      let k = (0.78 + (n - 0.5) * 0.7 + (m - 0.5) * 0.28 + (rnd() - 0.5) * 0.1) * dark;
      let r = tint[0] * k, g = tint[1] * k, b = tint[2] * k;
      if (kind === 'wall') {
        const s = sample1D(lat, (x / w) * 36);
        const f = clamp(1 - (y / h) / (0.15 + s * 0.7), 0, 1);
        const dk = f * f * 0.35 * (s > 0.5 ? 1 : 0.3);
        r *= 1 - dk; g *= 1 - dk; b *= 1 - dk * 0.9;
      }
      put(d, i, r, g, b);
    }
  }
  done(o);
  const g2 = o.g;
  g2.lineWidth = 2;
  g2.strokeStyle = 'rgba(30,30,28,0.55)';
  if (kind === 'wall') {
    // Schalungsfugen & Ankerlöcher
    for (let k = 0; k < 4; k++) { g2.beginPath(); g2.moveTo(0, k * 128 + 0.5); g2.lineTo(w, k * 128 + 0.5); g2.stroke(); }
    for (let k = 0; k < 2; k++) { g2.beginPath(); g2.moveTo(k * 256 + 0.5, 0); g2.lineTo(k * 256 + 0.5, h); g2.stroke(); }
    g2.fillStyle = 'rgba(25,25,24,0.7)';
    for (let a = 0; a < 2; a++) for (let b = 0; b < 4; b++) { g2.beginPath(); g2.arc(a * 256 + 64, b * 128 + 32, 3.2, 0, 7); g2.fill(); g2.beginPath(); g2.arc(a * 256 + 192, b * 128 + 32, 3.2, 0, 7); g2.fill(); }
  } else {
    g2.strokeRect(0.5, 0.5, w - 1, h - 1);
    g2.strokeStyle = 'rgba(30,30,28,0.28)'; g2.beginPath(); g2.moveTo(w / 2, 0); g2.lineTo(w / 2, h); g2.moveTo(0, h / 2); g2.lineTo(w, h / 2); g2.stroke();
  }
  // Risse
  g2.lineWidth = 1.3; g2.strokeStyle = 'rgba(20,20,18,0.6)';
  for (let k = 0; k < 5; k++) {
    let x = rnd() * w, y = rnd() * h; g2.beginPath(); g2.moveTo(x, y);
    for (let s = 0; s < 14; s++) { x += (rnd() - 0.5) * 30; y += (rnd() - 0.4) * 24; g2.lineTo(x, y); }
    g2.stroke();
  }
  // Flecken / Pfützen
  if (kind === 'floor') {
    for (let k = 0; k < 6; k++) {
      const gr = g2.createRadialGradient(rnd() * w, rnd() * h, 2, rnd() * w, rnd() * h, 60 + rnd() * 60);
      const px = rnd() * w, py = rnd() * h, rad = 40 + rnd() * 70;
      const rg = g2.createRadialGradient(px, py, 2, px, py, rad); rg.addColorStop(0, 'rgba(20,24,24,0.4)'); rg.addColorStop(1, 'rgba(20,24,24,0)');
      g2.fillStyle = rg; g2.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
  }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5 + (nMid[y * w + x] - 0.5) * 0.9 + (nLow[y * w + x] - 0.5) * 0.4) };
}

function paintGreen(seed) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 3, oct: 4, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 28, oct: 2, seed: seed + 2 });
  const lat = lattice1D(30, rnd);
  for (let y = 0; y < h; y++) {
    const fy = y / h;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = nLow[y * w + x], m = nMid[y * w + x];
      let r, g, b;
      if (fy > 0.45) { r = 64; g = 92; b = 84; } else { r = 160; g = 164; b = 144; }
      const k = 0.85 + (n - 0.5) * 0.55 + (m - 0.5) * 0.18 + (rnd() - 0.5) * 0.06;
      r *= k; g *= k; b *= k;
      if (Math.abs(fy - 0.45) < 0.012) { r *= 0.5; g *= 0.5; b *= 0.5; }
      const s = sample1D(lat, (x / w) * 30);
      if (s > 0.55) { const f = clamp(1 - Math.abs(fy - 0.3) / (0.1 + s * 0.5), 0, 1) * (s - 0.5) * 1.8; r = r * (1 - f) + 120 * f; g = g * (1 - f) + 66 * f; b = b * (1 - f) + 30 * f; }
      if (fy > 0.92) { const f = (fy - 0.92) * 6; r *= 1 - f * 0.5; g *= 1 - f * 0.5; b *= 1 - f * 0.5; }
      put(d, i, r, g, b);
    }
  }
  done(o);
  o.g.strokeStyle = 'rgba(15,20,18,0.55)'; o.g.lineWidth = 2;
  for (let k = 0; k <= 4; k++) { o.g.beginPath(); o.g.moveTo(k * 128 + 0.5, 0); o.g.lineTo(k * 128 + 0.5, h); o.g.stroke(); }
  o.g.fillStyle = 'rgba(30,34,30,0.8)';
  for (let k = 0; k < 4; k++) for (let j = 0; j < 12; j++) { o.g.beginPath(); o.g.arc(k * 128 + 8, j * 43 + 10, 2.4, 0, 7); o.g.fill(); o.g.beginPath(); o.g.arc(k * 128 + 120, j * 43 + 10, 2.4, 0, 7); o.g.fill(); }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5 + (nMid[y * w + x] - 0.5) * 0.5 + ((x % 128) < 3 ? -0.3 : 0)) };
}

function poolTile(seed, { tint = [228, 242, 244], size = 128 } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 4, oct: 3, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 32, oct: 2, seed: seed + 2 });
  const per = w / size;
  const tv = []; for (let i = 0; i < per * per; i++) tv.push((rnd() - 0.5) * 10 + (rnd() < 0.08 ? -14 : 0));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const tx = Math.floor(x / size), ty = Math.floor(y / size);
      const lx = x % size, ly = y % size;
      const grout = lx < 3 || ly < 3;
      const v = tv[ty * per + tx];
      let r, g, b;
      if (grout) { r = 150; g = 172; b = 176; }
      else {
        const edge = Math.min(lx - 3, ly - 3, size - 1 - lx, size - 1 - ly);
        const bevel = edge < 4 ? -8 + edge * 2 : 0;
        r = tint[0] + v + bevel; g = tint[1] + v + bevel; b = tint[2] + v * 0.8 + bevel;
        const gl = (nLow[y * w + x] - 0.5) * 18 + (nMid[y * w + x] - 0.5) * 8;
        r += gl; g += gl; b += gl;
      }
      const dirt = nLow[y * w + x] > 0.66 ? (nLow[y * w + x] - 0.66) * 70 : 0;
      put(d, i, r - dirt, g - dirt * 0.7, b - dirt * 0.5);
    }
  }
  done(o);
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => ((x % size) < 3 || (y % size) < 3) ? 0.1 : 0.7) };
}

function carpet(seed, { base = [138, 122, 66], dark = 1 } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 3, oct: 4, seed: seed + 1 });
  const nMid = fbm(w, h, { cells: 40, oct: 2, seed: seed + 2 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const n = nLow[y * w + x], m = nMid[y * w + x];
    const f = (rnd() - 0.5) * 38 + (m - 0.5) * 30;
    let k = (0.9 + (n - 0.5) * 0.45) * dark;
    let stain = n > 0.64 ? (n - 0.64) * 1.8 : 0;
    k *= 1 - stain * 0.6;
    put(d, i, (base[0] + f) * k, (base[1] + f) * k, (base[2] + f * 0.7) * k);
  }
  done(o);
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5 + (nMid[y * w + x] - 0.5) * 1.2 + (rnd() - 0.5) * 0.3) };
}

function ceilTile(seed, { dirty = 0, dark = 1 } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 4, oct: 4, seed: seed + 1 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const n = nLow[y * w + x];
    let k = (0.92 + (n - 0.5) * 0.25 + (rnd() - 0.5) * 0.08) * dark;
    let r = 214 * k, g = 208 * k, b = 188 * k;
    const gx = x % 256, gy = y % 256;
    if (gx < 4 || gy < 4) { r *= 0.62; g *= 0.62; b *= 0.6; }
    else if (gx < 6 || gy < 6) { r *= 1.08; g *= 1.08; b *= 1.06; }
    const st = n > 0.62 ? (n - 0.62) * (1.5 + dirty * 2.5) : 0;
    r = r * (1 - st) + 110 * st; g = g * (1 - st) + 84 * st; b = b * (1 - st) + 44 * st;
    put(d, i, r, g, b);
  }
  done(o);
  o.g.fillStyle = 'rgba(70,64,52,0.55)';
  for (let k = 0; k < 420; k++) { o.g.beginPath(); o.g.arc(rnd() * w, rnd() * h, 0.9 + rnd() * 0.8, 0, 7); o.g.fill(); }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => ((x % 256) < 5 || (y % 256) < 5) ? 0.1 : 0.6) };
}

function metalFloor(seed) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 4, oct: 4, seed: seed + 1 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const n = nLow[y * w + x];
    let k = 0.8 + (n - 0.5) * 0.7 + (rnd() - 0.5) * 0.06;
    let r = 78 * k, g = 80 * k, b = 78 * k;
    if (n > 0.64) { const f = (n - 0.64) * 3.2; r = r * (1 - f) + 128 * f * 0.8; g = g * (1 - f) + 66 * f * 0.8; b = b * (1 - f) + 30 * f * 0.8; }
    put(d, i, r, g, b);
  }
  done(o);
  o.g.strokeStyle = 'rgba(210,214,208,0.42)'; o.g.lineWidth = 3; o.g.lineCap = 'round';
  for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
    const x = a * 64, y = b * 64, f = (a + b) & 1;
    o.g.beginPath();
    if (f) { o.g.moveTo(x + 14, y + 18); o.g.lineTo(x + 30, y + 6); o.g.moveTo(x + 36, y + 58); o.g.lineTo(x + 52, y + 44); }
    else { o.g.moveTo(x + 14, y + 6); o.g.lineTo(x + 30, y + 18); o.g.moveTo(x + 36, y + 44); o.g.lineTo(x + 52, y + 58); }
    o.g.stroke();
  }
  return { color: o.c, bump: bumpFrom(w, h, (x, y) => 0.5) };
}

function plaster(seed, { tint = [232, 234, 230] } = {}) {
  const w = 512, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const nLow = fbm(w, h, { cells: 3, oct: 4, seed: seed + 1 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const k = 0.94 + (nLow[y * w + x] - 0.5) * 0.18 + (rnd() - 0.5) * 0.03;
    put(d, i, tint[0] * k, tint[1] * k, tint[2] * k);
  }
  done(o);
  o.g.strokeStyle = 'rgba(120,130,130,0.25)'; o.g.lineWidth = 2;
  for (let k = 0; k <= 3; k++) { o.g.beginPath(); o.g.moveTo(k * 170.6, 0); o.g.lineTo(k * 170.6, h); o.g.moveTo(0, k * 170.6); o.g.lineTo(w, k * 170.6); o.g.stroke(); }
  return { color: o.c, bump: null };
}

function crateTex(seed) {
  const w = 256, h = 256, o = newImg(w, h), d = o.d, rnd = mulberry32(seed);
  const n = fbm(w, h, { cells: 6, oct: 3, seed: seed + 1 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const plank = Math.floor(y / 51); const pv = ((plank * 37) % 11) / 11 * 0.2;
    const grain = Math.sin(x * 0.18 + n[y * w + x] * 12) * 0.06;
    const k = 0.78 + pv + grain + (n[y * w + x] - 0.5) * 0.3;
    put(d, i, 150 * k, 112 * k, 66 * k);
  }
  done(o);
  o.g.strokeStyle = 'rgba(30,18,8,0.8)'; o.g.lineWidth = 5; o.g.strokeRect(2.5, 2.5, w - 5, h - 5);
  o.g.lineWidth = 3; for (let k = 1; k < 5; k++) { o.g.beginPath(); o.g.moveTo(0, k * 51); o.g.lineTo(w, k * 51); o.g.stroke(); }
  return { color: o.c, bump: null };
}

function shutterTex() {
  const w = 256, h = 512, o = newImg(w, h), d = o.d, rnd = mulberry32(5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const rib = (y % 32); const k = 0.55 + (rib < 4 ? -0.25 : rib < 12 ? 0.18 : 0) + (rnd() - 0.5) * 0.06;
    put(d, i, 120 * k, 124 * k, 118 * k);
  }
  return { color: done(o), bump: null };
}

// ---------------------------------------------------------------- Effekte & Sprites
function caustic() {
  const w = 256, h = 256, o = newImg(w, h), d = o.d;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x / w) * Math.PI * 2, v = (y / h) * Math.PI * 2;
    const l1 = 1 - Math.abs(Math.sin(u * 2 + Math.sin(v * 3) * 1.4) * Math.cos(v * 2 + Math.sin(u * 3 + 1) * 1.4));
    const l2 = 1 - Math.abs(Math.sin(u * 3 + Math.cos(v * 2 + 2) * 1.2) * Math.cos(v * 3 + Math.sin(u * 2) * 1.2));
    const val = Math.pow(l1, 6) * 0.9 + Math.pow(l2, 8) * 0.8;
    const c = clamp(val * 255, 0, 255);
    put(d, (y * w + x) * 4, c, c, c);
  }
  return done(o);
}

function radial(size, stops) {
  const c = cv(size, size), g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, col] of stops) gr.addColorStop(t, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}

function rift() {
  const w = 256, h = 512, c = cv(w, h), g = c.getContext('2d'), rnd = mulberry32(77);
  g.clearRect(0, 0, w, h);
  const glow = g.createLinearGradient(0, 0, w, 0);
  glow.addColorStop(0, 'rgba(180,220,255,0)'); glow.addColorStop(0.5, 'rgba(210,235,255,0.5)'); glow.addColorStop(1, 'rgba(180,220,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  const pts = []; let x = 128;
  for (let y = 0; y <= h; y += 16) { x += (rnd() - 0.5) * 30; x = clamp(x, 92, 164); pts.push([x, y]); }
  g.shadowColor = 'rgba(190,230,255,1)'; g.shadowBlur = 28; g.fillStyle = '#fff';
  g.beginPath();
  pts.forEach(([px, py], i) => { const wd = 3 + Math.sin(py / h * Math.PI) * 11 + rnd() * 3; i ? g.lineTo(px - wd, py) : g.moveTo(px - wd, py); });
  for (let i = pts.length - 1; i >= 0; i--) { const [px, py] = pts[i]; const wd = 3 + Math.sin(py / h * Math.PI) * 11 + rnd() * 3; g.lineTo(px + wd, py); }
  g.closePath(); g.fill();
  return c;
}

function exitSign() {
  const c = cv(256, 128), g = c.getContext('2d');
  g.fillStyle = '#0f7a3c'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#d8ffe4'; g.lineWidth = 6; g.strokeRect(6, 6, 244, 116);
  g.fillStyle = '#f2fff6'; g.font = 'bold 38px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('AUSGANG', 150, 64);
  // Laufmännchen
  g.lineWidth = 7; g.lineCap = 'round'; g.strokeStyle = '#f2fff6'; g.fillStyle = '#f2fff6';
  g.beginPath(); g.arc(46, 36, 8, 0, 7); g.fill();
  g.beginPath(); g.moveTo(44, 48); g.lineTo(36, 74); g.lineTo(22, 92); g.moveTo(36, 74); g.lineTo(48, 94); g.moveTo(42, 56); g.lineTo(60, 66); g.moveTo(42, 56); g.lineTo(26, 62); g.stroke();
  return c;
}

function entityThin() {
  const w = 256, h = 512, c = cv(w, h), g = c.getContext('2d'), rnd = mulberry32(3);
  g.clearRect(0, 0, w, h);
  g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = 14;
  g.fillStyle = '#060607'; g.strokeStyle = '#060607'; g.lineCap = 'round';
  g.beginPath(); g.ellipse(128, 62, 21, 33, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(112, 92); g.lineTo(144, 92); g.lineTo(162, 128); g.lineTo(150, 300); g.lineTo(106, 300); g.lineTo(94, 128); g.closePath(); g.fill();
  g.lineWidth = 9;
  g.beginPath(); g.moveTo(98, 126); g.quadraticCurveTo(58, 220, 72, 330); g.quadraticCurveTo(76, 380, 66, 420); g.stroke();
  g.beginPath(); g.moveTo(158, 126); g.quadraticCurveTo(198, 220, 184, 330); g.quadraticCurveTo(180, 380, 192, 420); g.stroke();
  g.lineWidth = 11;
  g.beginPath(); g.moveTo(116, 296); g.quadraticCurveTo(104, 400, 108, 500); g.stroke();
  g.beginPath(); g.moveTo(140, 296); g.quadraticCurveTo(152, 400, 148, 500); g.stroke();
  g.lineWidth = 2.5;
  for (const sx of [66, 192]) for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(sx, 420); g.lineTo(sx + (k - 1) * 9, 450); g.stroke(); }
  g.shadowBlur = 0;
  g.fillStyle = '#f4f4ff'; g.shadowColor = 'rgba(200,210,255,1)'; g.shadowBlur = 10;
  g.beginPath(); g.ellipse(119, 58, 4.8, 2.8, 0.15, 0, 7); g.fill();
  g.beginPath(); g.ellipse(137, 58, 4.8, 2.8, -0.15, 0, 7); g.fill();
  return c;
}

function entityBig() {
  const w = 384, h = 512, c = cv(w, h), g = c.getContext('2d'), rnd = mulberry32(9);
  g.clearRect(0, 0, w, h);
  g.shadowColor = 'rgba(0,0,0,0.95)'; g.shadowBlur = 18;
  g.fillStyle = '#050405'; g.strokeStyle = '#050405'; g.lineCap = 'round';
  g.beginPath(); g.ellipse(192, 150, 74, 62, 0, 0, 7); g.fill();               // Kopf
  g.beginPath(); g.moveTo(110, 190); g.quadraticCurveTo(70, 300, 118, 420); g.lineTo(266, 420); g.quadraticCurveTo(318, 300, 274, 190); g.closePath(); g.fill();
  g.lineWidth = 20;
  g.beginPath(); g.moveTo(112, 210); g.quadraticCurveTo(24, 320, 40, 500); g.stroke();
  g.beginPath(); g.moveTo(272, 210); g.quadraticCurveTo(360, 320, 344, 500); g.stroke();
  g.lineWidth = 16;
  g.beginPath(); g.moveTo(150, 410); g.lineTo(140, 505); g.stroke();
  g.beginPath(); g.moveTo(234, 410); g.lineTo(244, 505); g.stroke();
  g.lineWidth = 4;
  for (const [sx, dir] of [[40, 1], [344, -1]]) for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(sx, 498); g.lineTo(sx + dir * (6 + k * 7), 512); g.stroke(); }
  g.shadowBlur = 0;
  g.shadowColor = 'rgba(255,40,30,1)'; g.shadowBlur = 16; g.fillStyle = '#ff3a2a';
  for (const [ex, ey, r] of [[160, 140, 8], [224, 140, 8], [192, 122, 5], [140, 160, 4], [244, 160, 4]]) { g.beginPath(); g.ellipse(ex, ey, r * 1.3, r * 0.75, 0, 0, 7); g.fill(); }
  g.shadowBlur = 0; g.strokeStyle = '#e8e0d0'; g.lineWidth = 3; g.beginPath(); g.moveTo(142, 182);
  for (let k = 0; k < 14; k++) g.lineTo(142 + k * 7.6, 182 + (k % 2 ? 10 : -2)); g.stroke();
  return c;
}

function entityChaser() {
  const w = 512, h = 512, c = cv(w, h), g = c.getContext('2d'), rnd = mulberry32(21);
  g.clearRect(0, 0, w, h);
  g.shadowColor = 'rgba(0,0,0,1)'; g.shadowBlur = 24;
  g.fillStyle = '#030203'; g.strokeStyle = '#030203'; g.lineCap = 'round';
  g.beginPath(); g.ellipse(256, 270, 190, 215, 0, 0, 7); g.fill();
  g.lineWidth = 16;
  for (let k = 0; k < 14; k++) {
    const a = rnd() * Math.PI * 2, r0 = 150 + rnd() * 40, x0 = 256 + Math.cos(a) * r0, y0 = 270 + Math.sin(a) * r0;
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + Math.cos(a + 0.8) * 90, y0 + Math.sin(a + 0.8) * 90, x0 + Math.cos(a) * (60 + rnd() * 70), y0 + Math.sin(a) * (60 + rnd() * 70)); g.stroke();
  }
  g.shadowBlur = 0; g.shadowColor = 'rgba(255,30,20,1)'; g.shadowBlur = 20; g.fillStyle = '#ff2a1a';
  for (let k = 0; k < 9; k++) { const ex = 170 + rnd() * 172, ey = 160 + rnd() * 120, r = 5 + rnd() * 9; g.beginPath(); g.ellipse(ex, ey, r * 1.4, r * 0.7, (rnd() - 0.5) * 0.6, 0, 7); g.fill(); }
  return c;
}

function noteTex() {
  const c = cv(128, 160), g = c.getContext('2d');
  g.fillStyle = '#e6dfc4'; g.fillRect(0, 0, 128, 160);
  g.strokeStyle = 'rgba(60,50,40,0.55)'; g.lineWidth = 2;
  for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(12, 20 + k * 15); g.lineTo(100 + (k % 3) * 8, 20 + k * 15 + (k % 2)); g.stroke(); }
  g.fillStyle = 'rgba(120,90,50,0.18)'; g.fillRect(0, 0, 128, 12);
  return c;
}

// ---------------------------------------------------------------- Bibliothek
export class TexLib {
  constructor(renderer) {
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.cache = new Map();
    this.sprites = new Map();
  }

  _t(canvas, { srgb = true, repeatT = true } = {}) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = repeatT ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.aniso;
    return t;
  }

  // Materialdefinition: { material, uvMode: 'norm'|'meters', tile }
  mat(name) {
    if (this.cache.has(name)) return this.cache.get(name);
    const def = this._build(name);
    this.cache.set(name, def);
    return def;
  }

  _std(pair, { rough = 0.9, metal = 0, bump = 1.0, repeatT = true, tile = 2, uv = 'meters', color = 0xffffff, emissive = 0x000000, emissiveIntensity = 0 } = {}) {
    const m = new THREE.MeshStandardMaterial({
      map: this._t(pair.color, { repeatT }), roughness: rough, metalness: metal, color,
      emissive, emissiveIntensity
    });
    if (emissiveIntensity > 0) m.emissiveMap = m.map;
    if (pair.bump) { m.bumpMap = this._t(pair.bump, { srgb: false, repeatT }); m.bumpScale = bump; }
    return { material: m, uvMode: uv, tile };
  }

  _build(name) {
    switch (name) {
      case 'wallpaper': return this._std(wallpaper(11), { uv: 'norm', tile: 2.0, repeatT: false, bump: 0.6 });
      case 'wallpaperStained': return this._std(wallpaper(23, { base: [186, 164, 80], stain: 0.7, grime: 0.9 }), { uv: 'norm', tile: 2.0, repeatT: false, bump: 0.6 });
      case 'drywall': return this._std(drywall(31), { uv: 'norm', tile: 2.2, repeatT: false, bump: 0.6 });
      case 'concreteWall': return this._std(concrete(41, { kind: 'wall' }), { tile: 4, rough: 0.95, bump: 1.4 });
      case 'concreteDark': return this._std(concrete(43, { kind: 'wall', tint: [96, 100, 104], dark: 0.8 }), { tile: 4, rough: 0.95, bump: 1.4 });
      case 'concreteFloor': return this._std(concrete(47, { kind: 'floor', dark: 0.9 }), { tile: 4, rough: 0.55, bump: 1.0 });
      case 'concreteCeil': return this._std(concrete(53, { kind: 'floor', tint: [100, 100, 98], dark: 0.75 }), { tile: 4, rough: 0.95, bump: 0.8 });
      case 'paintGreen': return this._std(paintGreen(61), { uv: 'norm', tile: 2.4, repeatT: false, bump: 0.9, rough: 0.7 });
      case 'metalFloor': return this._std(metalFloor(67), { tile: 1, rough: 0.45, metal: 0.55, bump: 0.5 });
      case 'poolTile': return this._std(poolTile(71), { tile: 1, rough: 0.28, bump: 0.5 });
      case 'poolFloor': return this._std(poolTile(73, { tint: [190, 226, 236] }), { tile: 1, rough: 0.35, bump: 0.5 });
      case 'poolCeil': return this._std(plaster(79), { tile: 3, rough: 0.9, emissive: 0xdbe9ee, emissiveIntensity: 0.55 });
      case 'carpet': return this._std(carpet(83), { tile: 2, rough: 1.0, bump: 1.4 });
      case 'carpetWet': return this._std(carpet(89, { base: [104, 92, 52], dark: 0.82 }), { tile: 2, rough: 0.7, bump: 1.4 });
      case 'carpetDark': return this._std(carpet(97, { base: [70, 66, 60], dark: 0.8 }), { tile: 2, rough: 1.0, bump: 1.2 });
      case 'ceilTile': return this._std(ceilTile(101), { tile: 1.2, rough: 0.95, bump: 0.6 });
      case 'ceilDirty': return this._std(ceilTile(103, { dirty: 1, dark: 0.7 }), { tile: 1.2, rough: 0.95, bump: 0.6 });
      case 'crate': return this._std(crateTex(107), { tile: 1.2, rough: 0.9 });
      case 'shutter': return this._std(shutterTex(), { tile: 4, rough: 0.5, metal: 0.4 });
      case 'plain': return { material: new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.9 }), uvMode: 'meters', tile: 2 };
      default: throw new Error('Unbekanntes Material: ' + name);
    }
  }

  // Einfache Standardmaterialien für Requisiten (gecacht)
  prop(name, params) {
    const key = 'prop:' + name;
    if (!this.cache.has(key)) this.cache.set(key, { material: new THREE.MeshStandardMaterial(params) });
    return this.cache.get(key).material;
  }

  basic(name, params) {
    const key = 'basic:' + name;
    if (!this.cache.has(key)) this.cache.set(key, { material: new THREE.MeshBasicMaterial(params) });
    return this.cache.get(key).material;
  }

  // Sprites / Spezialtexturen
  tex(name) {
    if (this.sprites.has(name)) return this.sprites.get(name);
    let t;
    switch (name) {
      case 'caustic': t = this._t(caustic(), { srgb: false }); break;
      case 'halo': t = this._t(radial(128, [[0, 'rgba(255,255,255,0.55)'], [0.35, 'rgba(255,255,255,0.18)'], [1, 'rgba(255,255,255,0)']]), { repeatT: false }); break;
      case 'glow': t = this._t(radial(128, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]), { repeatT: false }); break;
      case 'steam': t = this._t(radial(128, [[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']]), { repeatT: false }); break;
      case 'rift': t = this._t(rift(), { repeatT: false }); break;
      case 'exitSign': t = this._t(exitSign(), { repeatT: false }); break;
      case 'entityThin': t = this._t(entityThin(), { repeatT: false }); break;
      case 'entityBig': t = this._t(entityBig(), { repeatT: false }); break;
      case 'entityChaser': t = this._t(entityChaser(), { repeatT: false }); break;
      case 'note': t = this._t(noteTex(), { repeatT: false }); break;
      default: throw new Error('Unbekannte Textur: ' + name);
    }
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    if (name === 'caustic') { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
    this.sprites.set(name, t);
    return t;
  }
}
