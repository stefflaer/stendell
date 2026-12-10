// Level-Generatoren: erzeugen Raster, Lichter, Requisiten, Gegenstände und Ziele
import { RNG } from './util.js';

export const NOTES = {
  l0a: ['TAG 3', 'Der Teppich ist immer feucht. Die Lampen summen so laut, dass ich meine eigenen Gedanken nicht mehr höre.\n\nWenn du das hier liest: Geh nicht dorthin, wo das Summen aufhört.'],
  l0b: ['Wandkritzelei', 'Ich habe „Stendell" an die Wand geschrieben. Am nächsten Morgen stand dort ein anderer Ortsname.\n\nDieser Ort hat keinen Namen. Nur Flure.'],
  l0c: ['Zettel, feucht', 'Es gibt Risse in der Wirklichkeit. Wenn das Summen lauter und tiefer wird, bist du nah dran.\n\nDer Weg hinaus führt nach unten.'],
  l0d: ['Notiz an mich selbst', 'Die Kühe auf der Weide hatten Laser. Das war schon so, bevor ich hier gelandet bin.\n\nIch möchte nicht darüber sprechen.'],
  l1a: ['Betriebsanweisung', 'HABITABLE ZONE. Die Sicherungen der Rolltore wurden auf die Hallen verteilt, damit niemand allein entkommt.\n\nSieh es an, wenn es sich nähert. Es bewegt sich nur, wenn du wegschaust.'],
  l1b: ['Handschriftlich', 'Zwei Sicherungen gefunden. Dreimal gezählt: Es sind immer drei.\n\nMein Rücken wird kalt, sobald ich mich umdrehe.'],
  l1c: ['Schreibtisch 14', '„Nicht blinzeln." Das steht hier in meiner Handschrift.\n\nIch habe das nie geschrieben.'],
  l2a: ['Wartungsbuch', 'ROHRTRÄUME. Drei Ventile halten den Druck. Wer sie dreht, wird gehört. Wer rennt, wird schneller gehört.\n\nDer Wärter trägt keine Schuhe, aber du hörst ihn trotzdem.'],
  l2b: ['Zettel am Rohr', 'Das Dampfzischen deckt dich. Nutze es.\n\nAber es deckt auch ihn.'],
  l37a: ['Aushang', 'SUBLIMITY. Das Wasser ist warm. Niemand erinnert sich, wie man hierhergekommen ist.\n\nDu solltest dich fragen, warum es so still ist. Dann solltest du aufhören zu fragen.'],
  l37b: ['Fliesenritzung', 'Der Abfluss liegt in der tiefsten Halle.\n\nEr führt dorthin, wo die Lichter ausgehen.'],
  l37c: ['Durchnässtes Blatt', 'Schwimm nicht zu lange.\n\nDas Wasser vergisst dich nicht.'],
  l6a: ['LICHTER AUS', 'Zwei Sicherungen für den Generator. Er steht in der Halle am anderen Ende.\n\nWenn er startet, hört es dich. Aber dann gehen die Aufzugtüren auf.'],
  l6b: ['Taschenlampe', 'Batterien sind selten. Es sieht Licht aus hundert Metern.\n\nIch habe versucht, im Dunkeln zu gehen. Das war schlimmer.'],
  l6c: ['Letzter Eintrag', 'Es atmet im Raum nebenan.\n\nIch atme nicht mehr.']
};

export class Level {
  constructor(o) { Object.assign(this, o); }
  idx(i, j) { return j * this.W + i; }
  solidCell(i, j) { return i < 0 || j < 0 || i >= this.W || j >= this.H || this.solid[j * this.W + i] === 1; }
  solidAt(x, z) { return this.solidCell(Math.floor(x / this.CS), Math.floor(z / this.CS)); }
  center(i, j) { return { x: (i + 0.5) * this.CS, z: (j + 0.5) * this.CS }; }
  floorAt(x, z) {
    const i = Math.floor(x / this.CS), j = Math.floor(z / this.CS);
    if (this.solidCell(i, j)) return 0;
    return this.floorY[j * this.W + i];
  }
  waterAt(x, z) {
    const i = Math.floor(x / this.CS), j = Math.floor(z / this.CS);
    if (this.solidCell(i, j)) return false;
    return this.water[j * this.W + i] === 1;
  }
  surfaceAt(x, z) {
    const i = Math.floor(x / this.CS), j = Math.floor(z / this.CS);
    if (this.solidCell(i, j)) return this.surfaces.default;
    if (this.water[j * this.W + i]) return 'water';
    return this.surfaces.byStyle[this.floorStyle[j * this.W + i]] || this.surfaces.default;
  }
  // Rasterstrahl: Sichtlinie frei?
  los(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
    const n = Math.ceil(d / (this.CS * 0.3));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (this.solidAt(ax + dx * t, az + dz * t)) return false;
    }
    return true;
  }
  // Wie weit ist es frei in Richtung (dx,dz)? (Meter)
  rayFree(x, z, dx, dz, max = 40) {
    const step = this.CS * 0.25;
    for (let d = step; d < max; d += step) if (this.solidAt(x + dx * d, z + dz * d)) return d - step;
    return max;
  }
  bfs(i0, j0) {
    const { W, H } = this, dist = new Int32Array(W * H).fill(-1);
    const q = [i0 + j0 * W]; dist[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % W, j = (c / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + dx, nj = j + dy;
        if (this.solidCell(ni, nj)) continue;
        const n = ni + nj * W;
        if (dist[n] >= 0) continue;
        dist[n] = dist[c] + 1; q.push(n);
      }
    }
    return dist;
  }
  // kürzester Pfad (Zellenliste) von a nach b
  path(ai, aj, bi, bj) {
    const { W } = this, prev = new Int32Array(this.W * this.H).fill(-2);
    const s = ai + aj * W, t = bi + bj * W;
    const q = [s]; prev[s] = -1;
    for (let h = 0; h < q.length && prev[t] === -2; h++) {
      const c = q[h], i = c % W, j = (c / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + dx, nj = j + dy;
        if (this.solidCell(ni, nj)) continue;
        const n = ni + nj * W;
        if (prev[n] !== -2) continue;
        prev[n] = c; q.push(n);
      }
    }
    if (prev[t] === -2) return null;
    const out = [];
    for (let c = t; c !== -1; c = prev[c]) out.push([c % W, (c / W) | 0]);
    return out.reverse();
  }
  walkableCells() {
    const out = [];
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) if (!this.solid[j * this.W + i]) out.push([i, j]);
    return out;
  }
}

function base(W, H, CS, wallH) {
  return new Level({
    W, H, CS, wallH,
    solid: new Uint8Array(W * H).fill(1),
    wallStyle: new Uint8Array(W * H),
    floorStyle: new Uint8Array(W * H),
    ceilStyle: new Uint8Array(W * H),
    floorY: new Float32Array(W * H),
    ceilY: new Float32Array(W * H).fill(wallH),
    water: new Uint8Array(W * H),
    lights: [], props: [], colliders: [], items: [], waypoints: [],
    surfaces: { default: 'carpet', byStyle: {} },
    entity: null, exit: null, spawn: null
  });
}

// Labyrinth auf ungeraden Zellen + Räume + Schleifen
function mazeRooms(L, rng, { rooms = 20, rmin = 2, rmax = 4, loops = 0.05 }) {
  const { W, H, solid } = L, at = (i, j) => j * W + i;
  const stack = [[1, 1]]; solid[at(1, 1)] = 0;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const nb = [];
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const nx = x + dx, ny = y + dy;
      if (nx > 0 && ny > 0 && nx < W - 1 && ny < H - 1 && solid[at(nx, ny)]) nb.push([nx, ny, dx, dy]);
    }
    if (!nb.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = rng.pick(nb);
    solid[at(x + dx / 2, y + dy / 2)] = 0; solid[at(nx, ny)] = 0; stack.push([nx, ny]);
  }
  const list = [];
  for (let k = 0; k < rooms; k++) {
    const rw = rng.int(rmin, rmax) * 2 + 1, rh = rng.int(rmin, rmax) * 2 + 1;
    const maxX = Math.floor((W - rw - 2) / 2), maxY = Math.floor((H - rh - 2) / 2);
    if (maxX < 0 || maxY < 0) continue;
    const rx = 1 + 2 * rng.int(0, maxX), ry = 1 + 2 * rng.int(0, maxY);
    for (let j = ry; j < ry + rh; j++) for (let i = rx; i < rx + rw; i++) solid[at(i, j)] = 0;
    list.push({ x: rx, y: ry, w: rw, h: rh, cx: rx + (rw - 1) / 2, cy: ry + (rh - 1) / 2 });
  }
  const n = Math.floor(W * H * loops);
  for (let k = 0; k < n; k++) {
    const i = rng.int(2, W - 3), j = rng.int(2, H - 3);
    if (!solid[at(i, j)]) continue;
    const h = !solid[at(i - 1, j)] && !solid[at(i + 1, j)] && solid[at(i, j - 1)] && solid[at(i, j + 1)];
    const v = !solid[at(i, j - 1)] && !solid[at(i, j + 1)] && solid[at(i - 1, j)] && solid[at(i + 1, j)];
    if (h || v) solid[at(i, j)] = 0;
  }
  return list;
}

function deadEnds(L) {
  const out = [];
  for (let j = 1; j < L.H - 1; j++) for (let i = 1; i < L.W - 1; i++) {
    if (L.solid[j * L.W + i]) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!L.solid[(j + dy) * L.W + i + dx]) n++;
    if (n === 1) out.push([i, j]);
  }
  return out;
}

function openDir(L, i, j) {
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (!L.solidCell(i + dx, j + dz)) return [dx, dz];
  return [1, 0];
}
function wallDir(L, i, j) {
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (L.solidCell(i + dx, j + dz)) return [dx, dz];
  return [1, 0];
}
const yawFor = (dx, dz) => Math.atan2(-dx, -dz);

// n Zellen mit Mindestabstand auswählen
function pickSpread(rng, cells, n, minSep) {
  const pool = rng.shuffle(cells.slice()), out = [];
  for (const c of pool) {
    if (out.length >= n) break;
    if (out.every(o => Math.hypot(o[0] - c[0], o[1] - c[1]) >= minSep)) out.push(c);
  }
  return out;
}

function addItem(L, kind, i, j, extra = {}, jitter = 0.5) {
  const c = L.center(i, j);
  L.items.push({ kind, x: c.x + (Math.random() - 0.5) * jitter, z: c.z + (Math.random() - 0.5) * jitter, ...extra });
}

// ================================================================ LEVEL 0
function genLevel0(seed) {
  const rng = new RNG(seed), W = 47, H = 47, CS = 3, wallH = 2.9;
  const L = base(W, H, CS, wallH);
  const rooms = mazeRooms(L, rng, { rooms: 18, rmin: 2, rmax: 4, loops: 0.05 });
  const zone = (i, j) => Math.sin(i * 0.37 + 1.3) + Math.sin(j * 0.29 + 0.4) + Math.sin((i + j) * 0.17);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, z = zone(i, j);
    if (L.solid[k]) L.wallStyle[k] = z > 1.0 ? 1 : 0;
    else L.floorStyle[k] = z > 1.35 ? 1 : 0;
  }
  Object.assign(L, {
    id: '0', title: 'LEVEL 0', name: 'Die Lobby', klass: 'Überlebensschwierigkeit: Klasse 1',
    hint: 'Folge dem Summen. Es wird lauter, je näher du dem Ausgang kommst.',
    styles: { wall: ['wallpaper', 'wallpaperStained'], floor: ['carpet', 'carpetWet'], ceil: ['ceilTile'] },
    stepMat: 'wallpaper'
  });
  L.surfaces = { default: 'carpet', byStyle: {} };
  L.ambience = { kind: 'fluorescent', fog: 0x6e612a, fogDensity: 0.034, ambient: [0xdccb85, 0.78], pointColor: 0xfff0b8, pointIntensity: 14, pointDist: 16, reverb: 0.18, exposure: 1.0, flash: { drain: 0, start: true }, grade: [1.04, 1.0, 0.86] };
  // Spawn & Ausgang
  const dist0 = null;
  L.spawn = { ...L.center(1, 1), yaw: 0 }; { const [dx, dz] = openDir(L, 1, 1); L.spawn.yaw = yawFor(dx, dz); }
  const dist = L.bfs(1, 1);
  const ends = deadEnds(L).filter(([i, j]) => dist[j * W + i] > 0).sort((a, b) => dist[b[1] * W + b[0]] - dist[a[1] * W + a[0]]);
  const [ei, ej] = ends[0] || [W - 2, H - 2];
  const [wx, wz] = wallDir(L, ei, ej), ec = L.center(ei, ej);
  L.exit = { kind: 'rift', x: ec.x, z: ec.z, px: ec.x + wx * (CS / 2 - 0.04), pz: ec.z + wz * (CS / 2 - 0.04), nx: -wx, nz: -wz, r: 1.6 };
  // Lichter
  for (let j = 1; j < H - 1; j += 2) for (let i = 1; i < W - 1; i += 2) {
    if (L.solid[j * W + i]) continue;
    const c = L.center(i, j), r = rng.next();
    const near = Math.hypot(i - ei, j - ej) < 6;
    L.lights.push({ x: c.x, y: wallH - 0.03, z: c.z, mode: near ? 'flicker' : r < 0.07 ? 'dead' : r < 0.2 ? 'flicker' : 'steady', color: 0xfff1c4, w: 1.2, d: 0.6, style: 'panel' });
  }
  // Säulen in großen Räumen
  const occ = new Set();
  for (const r of rooms) {
    if (r.w >= 7 && r.h >= 7) {
      for (let j = r.y + 2; j < r.y + r.h - 1; j += 3) for (let i = r.x + 2; i < r.x + r.w - 1; i += 3) {
        if (dist[j * W + i] < 4) continue;
        const c = L.center(i, j);
        L.props.push({ kind: 'pillar', x: c.x, z: c.z, w: 0.75, mat: 'wallpaper' });
        L.colliders.push({ x: c.x, z: c.z, hw: 0.4, hd: 0.4 });
        occ.add(i + ',' + j);
      }
    }
  }
  // Gegenstände
  const cells = L.walkableCells().filter(([i, j]) => dist[j * W + i] > 14 && !occ.has(i + ',' + j) && Math.hypot(i - ei, j - ej) > 4);
  const picks = pickSpread(rng, cells, 9, 8);
  const kinds = ['almond', 'note:l0a', 'almond', 'note:l0b', 'almond', 'note:l0c', 'almond', 'note:l0d', 'almond'];
  picks.forEach(([i, j], n) => { const k = kinds[n]; if (k.startsWith('note')) addItem(L, 'note', i, j, { noteId: k.split(':')[1] }); else addItem(L, 'almond', i, j); });
  // Pfütze-Decals
  for (let k = 0; k < 18; k++) { const [i, j] = rng.pick(L.walkableCells()); const c = L.center(i, j); L.props.push({ kind: 'puddle', x: c.x + rng.range(-1, 1), z: c.z + rng.range(-1, 1), r: rng.range(0.5, 1.3) }); }
  L.entity = { kind: 'peek', interval: [26, 55] };
  L.objectiveText = 'Finde den Riss in der Realität.';
  return L;
}

// ================================================================ LEVEL 1
function genLevel1(seed) {
  const rng = new RNG(seed), R = 5, S = 7, CS = 4, wallH = 6.5, W = R * S + R + 1, H = W;
  const L = base(W, H, CS, wallH), at = (i, j) => j * W + i;
  const org = (rx, ry) => [1 + rx * (S + 1), 1 + ry * (S + 1)];
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) {
    const [ox, oy] = org(rx, ry);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) L.solid[at(ox + i, oy + j)] = 0;
  }
  const door = (rx, ry, dir) => { // dir 0 = nach rechts, 1 = nach unten
    const [ox, oy] = org(rx, ry), off = rng.int(1, S - 3);
    if (dir === 0) { for (let k = 0; k < 2; k++) L.solid[at(ox + S, oy + off + k)] = 0; }
    else { for (let k = 0; k < 2; k++) L.solid[at(ox + off + k, oy + S)] = 0; }
  };
  const seen = new Set(['0,0']), st = [[0, 0]];
  while (st.length) {
    const [x, y] = st[st.length - 1], nb = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < R && ny < R && !seen.has(nx + ',' + ny)) nb.push([nx, ny, dx, dy]); }
    if (!nb.length) { st.pop(); continue; }
    const [nx, ny, dx, dy] = rng.pick(nb);
    if (dx === 1) door(x, y, 0); else if (dx === -1) door(nx, ny, 0); else if (dy === 1) door(x, y, 1); else door(nx, ny, 1);
    seen.add(nx + ',' + ny); st.push([nx, ny]);
  }
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) {
    if (rx < R - 1 && rng.chance(0.3)) door(rx, ry, 0);
    if (ry < R - 1 && rng.chance(0.3)) door(rx, ry, 1);
  }
  Object.assign(L, {
    id: '1', title: 'LEVEL 1', name: 'Habitable Zone', klass: 'Überlebensschwierigkeit: Klasse 2',
    hint: 'Finde 3 Sicherungen für das Rolltor. Sieh es an, wenn es sich nähert.',
    styles: { wall: ['concreteWall', 'concreteDark'], floor: ['concreteFloor'], ceil: ['concreteCeil'] }, stepMat: 'concreteWall'
  });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (L.solid[at(i, j)]) L.wallStyle[at(i, j)] = ((i * 7 + j * 3) % 5 === 0) ? 1 : 0;
  L.surfaces = { default: 'concrete', byStyle: {} };
  L.ambience = { kind: 'industrial', fog: 0x20242a, fogDensity: 0.026, ambient: [0x8a95a8, 0.7], pointColor: 0xffe6b0, pointIntensity: 30, pointDist: 24, reverb: 0.34, exposure: 1.0, flash: { drain: 0, start: true }, grade: [0.94, 1.0, 1.08] };
  L.spawn = { ...L.center(org(0, 0)[0] + 1, org(0, 0)[1] + 1), yaw: yawFor(1, 1) };
  const dist = L.bfs(org(0, 0)[0] + 1, org(0, 0)[1] + 1);
  const types = ['pillars', 'crates', 'shelves', 'open', 'machines'];
  const roomInfo = [];
  const occ = new Set();
  const block = (i, j, c) => { occ.add(i + ',' + j); L.colliders.push(c); };
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) {
    const [ox, oy] = org(rx, ry);
    const type = (rx === 0 && ry === 0) ? 'open' : rng.pick(types);
    roomInfo.push({ rx, ry, ox, oy, type });
    const cc = (li, lj) => L.center(ox + li, oy + lj);
    if (type === 'pillars') {
      for (const [li, lj] of [[1, 1], [1, 5], [5, 1], [5, 5], [3, 3]]) { const c = cc(li, lj); L.props.push({ kind: 'pillar', x: c.x, z: c.z, w: 1.1, mat: 'concreteWall' }); block(ox + li, oy + lj, { x: c.x, z: c.z, hw: 0.6, hd: 0.6 }); }
    } else if (type === 'crates') {
      const n = rng.int(3, 6);
      for (let k = 0; k < n; k++) {
        const li = rng.int(2, 4), lj = rng.int(2, 4); if (li === 3 && lj === 3) continue;
        const c = cc(li, lj), ox2 = rng.range(-0.7, 0.7), oz2 = rng.range(-0.7, 0.7), s = rng.range(1.0, 1.5);
        L.props.push({ kind: 'crate', x: c.x + ox2, z: c.z + oz2, s, rot: rng.range(0, 3), stack: rng.chance(0.4) });
        L.colliders.push({ x: c.x + ox2, z: c.z + oz2, hw: s * 0.62, hd: s * 0.62 });
      }
    } else if (type === 'shelves') {
      for (const lj of [2, 4]) for (let li = 1; li <= 5; li++) { const c = cc(li, lj); L.props.push({ kind: 'shelf', x: c.x, z: c.z, len: 3.7, rot: 0 }); L.colliders.push({ x: c.x, z: c.z, hw: 1.9, hd: 0.5 }); }
    } else if (type === 'machines') {
      for (const [li, lj] of [[2, 2], [4, 4]]) { const c = cc(li, lj); L.props.push({ kind: 'machine', x: c.x, z: c.z, w: 3.2, d: 2.4, h: 3.2 }); L.colliders.push({ x: c.x, z: c.z, hw: 1.7, hd: 1.3 }); }
    }
    // Lampen
    for (const [li, lj] of [[2, 2], [2, 4], [4, 2], [4, 4]]) {
      const c = cc(li, lj), r = rng.next();
      L.lights.push({ x: c.x, y: wallH - 0.8, z: c.z, mode: r < 0.34 ? 'dead' : r < 0.52 ? 'flicker' : 'steady', color: 0xffd9a0, w: 0.9, d: 0.9, style: 'cage' });
    }
    // Rohre an der Decke
    if (rng.chance(0.7)) {
      const c0 = cc(0, 1 + rng.int(0, 4)), c1 = cc(6, 0);
      L.props.push({ kind: 'pipe', x0: c0.x - CS / 2, z0: c0.z, x1: c0.x + 6.5 * CS, z1: c0.z, y0: wallH - 0.7, y1: wallH - 0.7, r: rng.range(0.14, 0.26) });
    }
    for (let k = 0; k < 3; k++) { const c = cc(rng.int(0, 6), rng.int(0, 6)); L.props.push({ kind: 'puddle', x: c.x, z: c.z, r: rng.range(0.8, 2.0) }); }
  }
  // Ausgang: Rolltor an der Außenwand des am weitesten entfernten Randraums
  const edge = roomInfo.filter(r => r.rx === R - 1 || r.ry === R - 1 || r.rx === 0 || r.ry === 0)
    .sort((a, b) => dist[(b.oy + 3) * W + b.ox + 3] - dist[(a.oy + 3) * W + a.ox + 3]);
  const ex = edge[0];
  let side;
  if (ex.rx === R - 1) side = [1, 0]; else if (ex.ry === R - 1) side = [0, 1]; else if (ex.rx === 0) side = [-1, 0]; else side = [0, -1];
  const ec = L.center(ex.ox + 3, ex.oy + 3);
  const wallX = side[0] > 0 ? (ex.ox + S) * CS : side[0] < 0 ? (ex.ox) * CS : ec.x;
  const wallZ = side[1] > 0 ? (ex.oy + S) * CS : side[1] < 0 ? (ex.oy) * CS : ec.z;
  L.exit = { kind: 'rollDoor', x: side[0] ? wallX - side[0] * 1.6 : ec.x, z: side[1] ? wallZ - side[1] * 1.6 : ec.z, px: side[0] ? wallX : ec.x, pz: side[1] ? wallZ : ec.z, nx: -side[0], nz: -side[1], r: 1.7, locked: true };
  L.props.push({ kind: 'rollDoor', x: L.exit.px, z: L.exit.pz, nx: -side[0], nz: -side[1], w: 5.4, h: 4.2 });
  // Sicherungen in drei Räumen
  const cand = roomInfo.filter(r => !(r.rx === 0 && r.ry === 0) && r !== ex && r.type !== 'machines');
  const fuseRooms = pickSpread(rng, cand.map(r => [r.rx, r.ry]), 3, 2);
  fuseRooms.forEach(([rx, ry]) => { const r = roomInfo.find(q => q.rx === rx && q.ry === ry); addItem(L, 'fuse', r.ox + 3, r.oy + (r.type === 'pillars' ? 2 : 3), { id: 'fuse' }, 0.4); });
  // Almond-Wasser & Notizen
  const rs = rng.shuffle(roomInfo.filter(r => !(r.rx === 0 && r.ry === 0) && r !== ex));
  addItem(L, 'almond', rs[0].ox + 3, rs[0].oy + 5); addItem(L, 'almond', rs[1].ox + 5, rs[1].oy + 3); addItem(L, 'almond', rs[2].ox + 1, rs[2].oy + 3);
  addItem(L, 'note', org(0, 0)[0] + 5, org(0, 0)[1] + 5, { noteId: 'l1a' });
  addItem(L, 'note', rs[3].ox + 3, rs[3].oy + 6, { noteId: 'l1b' });
  addItem(L, 'note', rs[4].ox + 3, rs[4].oy + 0, { noteId: 'l1c' });
  L.entity = { kind: 'stalker', speed: 2.5 };
  L.fusesNeeded = 3;
  L.objectiveText = 'Sammle 3 Sicherungen und öffne das Rolltor.';
  return L;
}

// ================================================================ LEVEL 2
function genLevel2(seed) {
  const rng = new RNG(seed), W = 43, H = 43, CS = 2.6, wallH = 2.7;
  const L = base(W, H, CS, wallH), at = (i, j) => j * W + i;
  const rooms = mazeRooms(L, rng, { rooms: 11, rmin: 2, rmax: 3, loops: 0.025 });
  Object.assign(L, {
    id: '2', title: 'LEVEL 2', name: 'Rohrträume', klass: 'Überlebensschwierigkeit: Klasse 3',
    hint: 'Drehe 3 Ventile, um den Druck abzulassen. Der Wärter hört dich rennen.',
    styles: { wall: ['paintGreen', 'concreteDark'], floor: ['metalFloor'], ceil: ['concreteCeil'] }, stepMat: 'paintGreen'
  });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (L.solid[at(i, j)]) L.wallStyle[at(i, j)] = ((i >> 2) + (j >> 2)) % 4 === 0 ? 1 : 0;
  L.surfaces = { default: 'metal', byStyle: {} };
  L.ambience = { kind: 'pipes', fog: 0x2a1410, fogDensity: 0.05, ambient: [0x8a5a50, 0.62], pointColor: 0xff6a4a, pointIntensity: 11, pointDist: 14, reverb: 0.26, exposure: 1.0, flash: { drain: 0.35, start: true }, grade: [1.1, 0.92, 0.88] };
  L.spawn = { ...L.center(1, 1), yaw: 0 }; { const [dx, dz] = openDir(L, 1, 1); L.spawn.yaw = yawFor(dx, dz); }
  const dist = L.bfs(1, 1);
  // Ventilräume
  const big = rooms.filter(r => r.w >= 5 && r.h >= 5 && dist[(r.cy | 0) * W + (r.cx | 0)] > 18);
  let vr = pickSpread(rng, big.map(r => [r.cx, r.cy]), 3, 12).map(([cx, cy]) => rooms.find(r => r.cx === cx && r.cy === cy));
  if (vr.length < 3) { const rest = rooms.filter(r => !vr.includes(r) && dist[(r.cy | 0) * W + (r.cx | 0)] > 10); while (vr.length < 3 && rest.length) vr.push(rest.pop()); }
  vr.forEach((r, n) => {
    const c = L.center(r.cx | 0, r.cy | 0);
    L.items.push({ kind: 'valve', x: c.x, z: c.z, id: 'valve' + n, done: false, progress: 0 });
    L.colliders.push({ x: c.x, z: c.z, hw: 0.45, hd: 0.45 });
    L.lights.push({ x: c.x, y: wallH - 0.05, z: c.z, mode: 'steady', color: 0xffcf80, w: 0.8, d: 0.8, style: 'cage', big: true });
  });
  // Lichter (rote Notbeleuchtung)
  for (let j = 1; j < H - 1; j += 2) for (let i = 1; i < W - 1; i += 2) {
    if (L.solid[at(i, j)] || ((i + j) % 4 !== 2 && !(i % 4 === 1 && j % 4 === 1))) continue;
    const c = L.center(i, j), r = rng.next();
    L.lights.push({ x: c.x, y: wallH - 0.16, z: c.z, mode: r < 0.1 ? 'dead' : r < 0.3 ? 'flicker' : 'steady', color: 0xff4a30, w: 0.3, d: 0.3, style: 'bulb' });
  }
  // Rohre entlang der Wände
  for (let j = 1; j < H - 1; j++) {
    let i = 1;
    while (i < W - 1) {
      if (L.solid[at(i, j)]) { i++; continue; }
      let e = i; while (e + 1 < W - 1 && !L.solid[at(e + 1, j)]) e++;
      if (e - i >= 2 && rng.chance(0.55)) {
        const north = [...Array(e - i + 1).keys()].every(k => L.solid[at(i + k, j - 1)]);
        const south = [...Array(e - i + 1).keys()].every(k => L.solid[at(i + k, j + 1)]);
        if (north || south) {
          const zz = north ? j * CS + 0.22 : (j + 1) * CS - 0.22;
          L.props.push({ kind: 'pipe', x0: i * CS, z0: zz, x1: (e + 1) * CS, z1: zz, y0: rng.range(1.7, 2.3), y1: 0, r: rng.range(0.07, 0.15), wall: true });
        }
      }
      i = e + 1;
    }
  }
  for (let i = 1; i < W - 1; i++) {
    let j = 1;
    while (j < H - 1) {
      if (L.solid[at(i, j)]) { j++; continue; }
      let e = j; while (e + 1 < H - 1 && !L.solid[at(i, e + 1)]) e++;
      if (e - j >= 2 && rng.chance(0.5)) {
        const w = [...Array(e - j + 1).keys()].every(k => L.solid[at(i - 1, j + k)]);
        const ea = [...Array(e - j + 1).keys()].every(k => L.solid[at(i + 1, j + k)]);
        if (w || ea) {
          const xx = w ? i * CS + 0.22 : (i + 1) * CS - 0.22;
          L.props.push({ kind: 'pipe', x0: xx, z0: j * CS, x1: xx, z1: (e + 1) * CS, y0: rng.range(0.4, 1.0), y1: 0, r: rng.range(0.07, 0.14), wall: true });
        }
      }
      j = e + 1;
    }
  }
  // Dampf
  const cells = L.walkableCells().filter(([i, j]) => dist[j * W + i] > 6);
  pickSpread(rng, cells, 10, 7).forEach(([i, j]) => { const c = L.center(i, j); L.props.push({ kind: 'steam', x: c.x, z: c.z }); });
  // Ausgang: Schott am entferntesten Sackgassenende
  const ends = deadEnds(L).sort((a, b) => dist[b[1] * W + b[0]] - dist[a[1] * W + a[0]]);
  const [ei, ej] = ends[0] || [W - 2, H - 2];
  const [wx, wz] = wallDir(L, ei, ej), ec = L.center(ei, ej);
  L.exit = { kind: 'hatch', x: ec.x, z: ec.z, px: ec.x + wx * (CS / 2 - 0.03), pz: ec.z + wz * (CS / 2 - 0.03), nx: -wx, nz: -wz, r: 1.5, locked: true };
  L.props.push({ kind: 'hatch', x: L.exit.px, z: L.exit.pz, nx: -wx, nz: -wz });
  // Gegenstände
  const spots = pickSpread(rng, cells.filter(([i, j]) => Math.hypot(i - ei, j - ej) > 3), 8, 7);
  spots.forEach(([i, j], n) => { if (n < 3) addItem(L, 'almond', i, j); else if (n < 5) addItem(L, 'battery', i, j); else if (n === 5) addItem(L, 'note', i, j, { noteId: 'l2a' }); else if (n === 6) addItem(L, 'note', i, j, { noteId: 'l2b' }); else addItem(L, 'battery', i, j); });
  L.waypoints = rooms.map(r => L.center(r.cx | 0, r.cy | 0)).concat(ends.map(([i, j]) => L.center(i, j)));
  L.entity = { kind: 'hunter', patrol: 1.7, chase: 3.7, sight: 14 };
  L.valvesNeeded = 3;
  L.objectiveText = 'Drehe alle 3 Ventile (E gedrückt halten).';
  return L;
}

// ================================================================ LEVEL 37 – Sublimity
function genLevel37(seed) {
  const rng = new RNG(seed), R = 4, S = 7, CS = 4, wallH = 5.5, W = R * S + R + 1, H = W;
  const L = base(W, H, CS, wallH), at = (i, j) => j * W + i;
  const org = (rx, ry) => [1 + rx * (S + 1), 1 + ry * (S + 1)];
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) { const [ox, oy] = org(rx, ry); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) L.solid[at(ox + i, oy + j)] = 0; }
  const door = (rx, ry, dir) => {
    const [ox, oy] = org(rx, ry), off = rng.int(1, S - 4);
    for (let k = 0; k < 3; k++) { if (dir === 0) L.solid[at(ox + S, oy + off + k)] = 0; else L.solid[at(ox + off + k, oy + S)] = 0; }
  };
  const seen = new Set(['0,0']), st = [[0, 0]];
  while (st.length) {
    const [x, y] = st[st.length - 1], nb = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < R && ny < R && !seen.has(nx + ',' + ny)) nb.push([nx, ny, dx, dy]); }
    if (!nb.length) { st.pop(); continue; }
    const [nx, ny, dx, dy] = rng.pick(nb);
    if (dx === 1) door(x, y, 0); else if (dx === -1) door(nx, ny, 0); else if (dy === 1) door(x, y, 1); else door(nx, ny, 1);
    seen.add(nx + ',' + ny); st.push([nx, ny]);
  }
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) { if (rx < R - 1 && rng.chance(0.4)) door(rx, ry, 0); if (ry < R - 1 && rng.chance(0.4)) door(rx, ry, 1); }
  Object.assign(L, {
    id: '37', title: 'LEVEL 37', name: 'Sublimity', klass: 'Überlebensschwierigkeit: Klasse 0',
    hint: 'Finde den Abfluss in der tiefsten Halle.',
    styles: { wall: ['poolTile'], floor: ['poolTile', 'poolFloor'], ceil: ['poolCeil'] }, stepMat: 'poolTile'
  });
  L.surfaces = { default: 'tile', byStyle: { 0: 'tile', 1: 'water' } };
  L.ambience = { kind: 'pool', fog: 0x5aa6b4, fogDensity: 0.016, ambient: [0xcfeff5, 1.25], pointColor: 0xdff6ff, pointIntensity: 30, pointDist: 26, reverb: 0.55, exposure: 1.05, flash: { drain: 0, start: false }, grade: [0.95, 1.04, 1.06], bright: true };
  const sc = L.center(org(0, 0)[0] + 3, org(0, 0)[1] + 3);
  L.spawn = { x: sc.x, z: sc.z, yaw: yawFor(1, 1) };
  const dist = L.bfs(org(0, 0)[0] + 3, org(0, 0)[1] + 3);
  const info = [];
  for (let ry = 0; ry < R; ry++) for (let rx = 0; rx < R; rx++) {
    const [ox, oy] = org(rx, ry);
    const kind = (rx === 0 && ry === 0) ? 'dry' : (rng.chance(0.78) ? 'pool' : 'dry');
    info.push({ rx, ry, ox, oy, kind });
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const k = at(ox + i, oy + j), d = Math.min(i, j, S - 1 - i, S - 1 - j);
      if (kind === 'pool' && d >= 1) { L.floorY[k] = d === 1 ? -0.25 : -0.5; L.water[k] = 1; L.floorStyle[k] = 1; }
      else { L.floorY[k] = 0; L.floorStyle[k] = 0; }
    }
    if (kind === 'dry' && (rx !== 0 || ry !== 0) || kind === 'pool') {
      for (const [li, lj] of [[2, 2], [2, 4], [4, 2], [4, 4]]) { const c = L.center(ox + li, oy + lj); L.props.push({ kind: 'pillar', x: c.x, z: c.z, w: 1.1, mat: 'poolTile', y0: L.floorY[at(ox + li, oy + lj)] }); L.colliders.push({ x: c.x, z: c.z, hw: 0.6, hd: 0.6 }); }
    }
    for (const [li, lj] of [[2, 2], [4, 2], [2, 4], [4, 4], [3, 3]]) {
      const c = L.center(ox + li, oy + lj), r = rng.next();
      if (li === 3 && lj === 3 && kind === 'pool') continue;
      L.lights.push({ x: c.x, y: wallH - 0.02, z: c.z, mode: r < 0.05 ? 'flicker' : 'steady', color: 0xe8fbff, w: 2.4, d: 2.4, style: 'panel', big: true });
    }
  }
  // Fenster
  let wcount = 0;
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    if (L.solid[at(i, j)]) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!L.solid[at(i + dx, j + dz)]) continue;
      if (((i * 5 + j * 11 + dx * 3 + dz) % 7) !== 0 || wcount > 60) continue;
      const c = L.center(i, j);
      L.props.push({ kind: 'window', x: c.x + dx * (CS / 2 - 0.03), z: c.z + dz * (CS / 2 - 0.03), nx: -dx, nz: -dz, y: 3.2, w: 2.6, h: 1.8 }); wcount++;
    }
  }
  // Abfluss im tiefsten Becken
  const pools = info.filter(r => r.kind === 'pool' && !(r.rx === 0 && r.ry === 0)).sort((a, b) => dist[(b.oy + 3) * W + b.ox + 3] - dist[(a.oy + 3) * W + a.ox + 3]);
  const dr = pools[0] || info[info.length - 1];
  const dc = L.center(dr.ox + 3, dr.oy + 3);
  L.exit = { kind: 'drain', x: dc.x, z: dc.z, px: dc.x, pz: dc.z, nx: 0, nz: 0, r: 1.7, y: -0.5 };
  L.props.push({ kind: 'drain', x: dc.x, z: dc.z, y: -0.5 });
  // Gegenstände
  const dry = L.walkableCells().filter(([i, j]) => L.floorY[at(i, j)] === 0 && dist[at(i, j)] > 8 && Math.hypot(i - dr.ox - 3, j - dr.oy - 3) > 4);
  const sp = pickSpread(rng, dry, 6, 6);
  sp.forEach(([i, j], n) => { if (n < 3) addItem(L, 'almond', i, j); else addItem(L, 'note', i, j, { noteId: ['l37a', 'l37b', 'l37c'][n - 3] }); });
  L.entity = { kind: 'peek', interval: [48, 90], calm: true };
  L.objectiveText = 'Finde den Abfluss.';
  return L;
}

// ================================================================ LEVEL 6 – Lichter aus
function genLevel6(seed) {
  const rng = new RNG(seed), W = 49, H = 49, CS = 3, wallH = 3.0;
  const L = base(W, H, CS, wallH), at = (i, j) => j * W + i;
  const rooms = mazeRooms(L, rng, { rooms: 16, rmin: 2, rmax: 3, loops: 0.04 });
  Object.assign(L, {
    id: '6', title: 'LEVEL 6', name: 'Lichter aus', klass: 'Überlebensschwierigkeit: Klasse 5',
    hint: 'Finde 2 Sicherungen, starte den Generator und flieh mit dem Aufzug. Es hört dich.',
    styles: { wall: ['drywall', 'concreteDark'], floor: ['carpetDark', 'concreteFloor'], ceil: ['ceilDirty'] }, stepMat: 'drywall'
  });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = at(i, j), z = Math.sin(i * 0.41) + Math.sin(j * 0.33 + 1) + Math.cos((i - j) * 0.19);
    if (L.solid[k]) L.wallStyle[k] = z > 1.2 ? 1 : 0; else L.floorStyle[k] = z > 1.3 ? 1 : 0;
  }
  L.surfaces = { default: 'carpet', byStyle: { 0: 'carpet', 1: 'concrete' } };
  L.ambience = { kind: 'dark', fog: 0x040405, fogDensity: 0.07, ambient: [0x3a3c44, 0.1], pointColor: 0xffe2b0, pointIntensity: 10, pointDist: 11, reverb: 0.3, exposure: 1.15, flash: { drain: 0.8, start: true }, grade: [1, 1, 1.02], dark: true };
  L.spawn = { ...L.center(1, 1), yaw: 0 }; { const [dx, dz] = openDir(L, 1, 1); L.spawn.yaw = yawFor(dx, dz); }
  const dist = L.bfs(1, 1);
  const ends = deadEnds(L).filter(([i, j]) => dist[at(i, j)] > 0).sort((a, b) => dist[at(b[0], b[1])] - dist[at(a[0], a[1])]);
  const far = rooms.filter(r => dist[at(r.cx | 0, r.cy | 0)] > 0).sort((a, b) => dist[at(b.cx | 0, b.cy | 0)] - dist[at(a.cx | 0, a.cy | 0)]);
  const gen = far[0], gc = L.center(gen.cx | 0, gen.cy | 0);
  L.items.push({ kind: 'generator', x: gc.x, z: gc.z, id: 'generator', active: false });
  L.colliders.push({ x: gc.x, z: gc.z, hw: 1.0, hd: 0.6 });
  L.lights.push({ x: gc.x, y: wallH - 0.2, z: gc.z, mode: 'steady', color: 0xff3a20, w: 0.3, d: 0.3, style: 'bulb', emergency: true });
  // Aufzug: weit vom Generator entfernte Sackgasse, aber weit vom Start
  const endsFar = ends.filter(([i, j]) => Math.hypot(i - (gen.cx | 0), j - (gen.cy | 0)) > 14).slice(0, 6);
  const [ei, ej] = (endsFar[0] || ends[0] || [W - 2, 1]);
  const [wx, wz] = wallDir(L, ei, ej), ec = L.center(ei, ej);
  L.exit = { kind: 'elevator', x: ec.x, z: ec.z, px: ec.x + wx * (CS / 2 - 0.03), pz: ec.z + wz * (CS / 2 - 0.03), nx: -wx, nz: -wz, r: 1.5, locked: true };
  L.props.push({ kind: 'elevator', x: L.exit.px, z: L.exit.pz, nx: -wx, nz: -wz });
  // Lichter: fast alle aus
  for (let j = 1; j < H - 1; j += 2) for (let i = 1; i < W - 1; i += 2) {
    if (L.solid[at(i, j)]) continue;
    const c = L.center(i, j), r = rng.next();
    L.lights.push({ x: c.x, y: wallH - 0.03, z: c.z, mode: r < 0.9 ? 'dead' : 'flicker', color: 0xffe9b8, w: 1.2, d: 0.6, style: 'panel', weak: true });
  }
  // Büromöbel
  const occ = new Set();
  rooms.forEach(r => {
    if (r.w < 5 || r.h < 5) return;
    for (let k = 0; k < 2; k++) {
      const i = rng.int(r.x + 1, r.x + r.w - 2), j = rng.int(r.y + 1, r.y + r.h - 2), key = i + ',' + j;
      if (occ.has(key) || dist[at(i, j)] < 5 || (Math.abs(i - (gen.cx | 0)) < 2 && Math.abs(j - (gen.cy | 0)) < 2)) continue;
      occ.add(key);
      const c = L.center(i, j), rot = rng.chance(0.5) ? 0 : Math.PI / 2;
      L.props.push({ kind: 'desk', x: c.x, z: c.z, rot });
      L.colliders.push(rot ? { x: c.x, z: c.z, hw: 0.45, hd: 0.85 } : { x: c.x, z: c.z, hw: 0.85, hd: 0.45 });
    }
  });
  // Gegenstände
  const cells = L.walkableCells().filter(([i, j]) => dist[at(i, j)] > 8 && !occ.has(i + ',' + j) && Math.hypot(i - (gen.cx | 0), j - (gen.cy | 0)) > 3 && Math.hypot(i - ei, j - ej) > 3);
  const sp = pickSpread(rng, cells, 12, 6);
  const plan = ['fuse', 'battery', 'battery', 'fuse', 'almond', 'note:l6a', 'battery', 'note:l6b', 'battery', 'almond', 'note:l6c', 'battery'];
  sp.forEach(([i, j], n) => { const p = plan[n]; if (!p) return; if (p.startsWith('note')) addItem(L, 'note', i, j, { noteId: p.split(':')[1] }); else addItem(L, p, i, j, p === 'fuse' ? { id: 'fuse' } : {}); });
  L.waypoints = rooms.map(r => L.center(r.cx | 0, r.cy | 0)).concat(ends.map(([i, j]) => L.center(i, j)));
  L.entity = { kind: 'hunter', patrol: 1.5, chase: 3.9, sight: 18, dark: true };
  L.fusesNeeded = 2;
  L.objectiveText = 'Sammle 2 Sicherungen und starte den Generator.';
  return L;
}

// ================================================================ LEVEL ! – Lauf um dein Leben
function genLevelBang(seed) {
  const rng = new RNG(seed), CS = 3, wallH = 3.2, ROWS = 6, LEN = 46, GAP = 6;
  const W = LEN + 6, H = 4 + ROWS * GAP;
  const L = base(W, H, CS, wallH), at = (i, j) => j * W + i;
  const path = [];
  let x = 3, y = 3, dir = 1;
  path.push([x, y, 0]); L.solid[at(x, y)] = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let k = 1; k < LEN; k++) { x += dir; path.push([x, y, r]); L.solid[at(x, y)] = 0; }
    if (r < ROWS - 1) for (let k = 1; k <= GAP; k++) { y++; path.push([x, y, r]); L.solid[at(x, y)] = 0; }
    dir = -dir;
  }
  // Ausbuchtungen/Räume entlang des Weges
  for (let n = 10; n < path.length - 10; n += 17) {
    const [px, py] = path[n];
    const rw = rng.pick([2, 3]);
    for (let j = py - rw; j <= py + rw; j++) for (let i = px - rw; i <= px + rw; i++) if (i > 0 && j > 0 && i < W - 1 && j < H - 1) { if (Math.abs(j - py) <= 1 || Math.abs(i - px) <= 1) L.solid[at(i, j)] = 0; }
  }
  const rowOf = j => Math.max(0, Math.min(ROWS - 1, Math.floor((j - 2) / GAP)));
  const wallMats = ['wallpaper', 'concreteWall', 'paintGreen', 'poolTile', 'drywall', 'poolCeil'];
  const floorMats = ['carpet', 'concreteFloor', 'metalFloor', 'poolFloor', 'carpetDark', 'poolCeil'];
  const ceilMats = ['ceilTile', 'concreteCeil', 'concreteCeil', 'poolCeil', 'ceilDirty', 'poolCeil'];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const r = rowOf(j); L.wallStyle[at(i, j)] = r; L.floorStyle[at(i, j)] = r; L.ceilStyle[at(i, j)] = r; }
  Object.assign(L, {
    id: '!', title: 'LEVEL !', name: 'Lauf um dein Leben', klass: 'Überlebensschwierigkeit: Klasse ?',
    hint: 'LAUF.', styles: { wall: wallMats, floor: floorMats, ceil: ceilMats }, stepMat: 'wallpaper'
  });
  L.surfaces = { default: 'carpet', byStyle: { 0: 'carpet', 1: 'concrete', 2: 'metal', 3: 'tile', 4: 'carpet', 5: 'tile' } };
  L.ambience = { kind: 'chase', fog: 0x1a1008, fogDensity: 0.03, ambient: [0xb09a70, 0.6], pointColor: 0xffd890, pointIntensity: 16, pointDist: 15, reverb: 0.3, exposure: 1.0, flash: { drain: 0, start: true }, grade: [1.0, 0.96, 0.94], chase: true };
  const c0 = L.center(path[0][0], path[0][1]);
  L.spawn = { x: c0.x, z: c0.z, yaw: yawFor(1, 0) };
  // Weg als Weltkoordinaten + Bogenlänge
  L.pathPts = []; let s = 0;
  path.forEach(([i, j, r], n) => { const c = L.center(i, j); if (n > 0) s += Math.hypot(c.x - L.pathPts[n - 1].x, c.z - L.pathPts[n - 1].z); L.pathPts.push({ x: c.x, z: c.z, s, row: r }); });
  L.pathLen = s;
  L.checkpoints = [];
  for (let r = 0; r < ROWS; r++) { const n = path.findIndex(p => p[2] === r); L.checkpoints.push({ n, s: L.pathPts[n].s, x: L.pathPts[n].x, z: L.pathPts[n].z, row: r }); }
  // Lichter
  for (let n = 2; n < path.length; n += 3) {
    const p = L.pathPts[n], r = rng.next();
    L.lights.push({ x: p.x, y: wallH - 0.03, z: p.z, mode: r < 0.4 ? 'flicker' : r < 0.5 ? 'dead' : 'steady', color: path[n][2] === 2 ? 0xff7050 : path[n][2] === 3 ? 0xe8fbff : 0xfff0c0, w: 1.2, d: 0.6, style: 'panel' });
  }
  // Hindernisse: halbe Blockaden (man muss nur ausweichen)
  for (let n = 14; n < path.length - 12; n += 11) {
    const p = L.pathPts[n], q = L.pathPts[n + 1];
    if (!q) continue;
    const horiz = Math.abs(q.x - p.x) > Math.abs(q.z - p.z);
    if (L.solid[at(path[n][0] + (horiz ? 0 : 1), path[n][1] + (horiz ? 1 : 0))] === 0 || L.solid[at(path[n][0] + (horiz ? 0 : -1), path[n][1] + (horiz ? -1 : 0))] === 0) continue; // nur im schmalen Gang
    const side = rng.chance(0.5) ? 1 : -1, off = side * 0.75;
    const bx = p.x + (horiz ? 0 : off), bz = p.z + (horiz ? off : 0);
    L.props.push({ kind: 'crate', x: bx, z: bz, s: 1.2, rot: rng.range(0, 3), stack: rng.chance(0.3) });
    L.colliders.push({ x: bx, z: bz, hw: 0.75, hd: 0.75 });
  }
  const last = L.pathPts[L.pathPts.length - 1], pen = L.pathPts[L.pathPts.length - 2];
  const edx = Math.sign(last.x - pen.x), edz = Math.sign(last.z - pen.z);
  L.exit = { kind: 'endDoor', x: last.x, z: last.z, px: last.x + edx * (CS / 2 - 0.03), pz: last.z + edz * (CS / 2 - 0.03), nx: -edx, nz: -edz, r: 1.6 };
  L.props.push({ kind: 'endDoor', x: L.exit.px, z: L.exit.pz, nx: -edx, nz: -edz });
  L.entity = { kind: 'chaser' };
  L.objectiveText = 'LAUF!';
  return L;
}

export const LEVEL_ORDER = ['0', '1', '2', '37', '6', '!'];

export function buildLevel(id, seed = (Math.random() * 1e9) | 0) {
  switch (id) {
    case '0': return genLevel0(seed);
    case '1': return genLevel1(seed);
    case '2': return genLevel2(seed);
    case '37': return genLevel37(seed);
    case '6': return genLevel6(seed);
    case '!': return genLevelBang(seed);
    default: throw new Error('Level unbekannt: ' + id);
  }
}
