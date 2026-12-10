// Baut aus den Leveldaten die 3D-Welt: Geometrie, Lampen, Requisiten, Gegenstände
import * as THREE from './three.module.min.js';
import { clamp, lerp } from './util.js';

class GB {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; this.c = 0; }
  quad(a, b, c, d, ua, ub, uc, ud) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const q of [a, b, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); }
    this.u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1], ud[0], ud[1]);
    const o = this.c; this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); this.c += 4;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.c > 65000 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

const hash = n => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

export class World {
  constructor(level, lib) {
    this.L = level; this.lib = lib;
    this.scene = new THREE.Scene();
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.geos = [];
    this.time = 0;
    this.alarm = false;
    this.itemObjs = [];
    this.anims = [];
    this.vents = [];
    this.exitOpen = 0; this.exitTarget = 0;
    this._build();
  }

  geo(g) { this.geos.push(g); return g; }
  add(o) { this.group.add(o); return o; }

  _build() {
    const L = this.L, A = L.ambience;
    this.scene.fog = new THREE.FogExp2(A.fog, A.fogDensity);
    this.scene.background = new THREE.Color(A.fog);
    this.ambient = new THREE.AmbientLight(A.ambient[0], A.ambient[1]);
    this.scene.add(this.ambient);
    this._buildStatic();
    this._buildLights();
    this._buildProps();
    this._buildItems();
    this._buildExit();
    this._buildDust();
  }

  // ---------------------------------------------------------------- Geometrie
  _buildStatic() {
    const L = this.L, W = L.W, CS = L.CS, lib = this.lib;
    const sets = new Map();
    const get = name => { let s = sets.get(name); if (!s) { s = { gb: new GB(), def: lib.mat(name) }; sets.set(name, s); } return s; };
    const uv = (def, rightCoord, y) => {
      const tile = def.tile;
      return def.uvMode === 'norm' ? [rightCoord / tile, y / L.wallH] : [rightCoord / tile, y / tile];
    };
    const wall = (def, gb, dir, x0, x1, z0, z1, y0, y1) => {
      let a, b, c, d, r0, r1;
      switch (dir) {
        case 0: a = [x1, y0, z0]; b = [x1, y0, z1]; c = [x1, y1, z1]; d = [x1, y1, z0]; r0 = z0; r1 = z1; break;
        case 1: a = [x0, y0, z1]; b = [x0, y0, z0]; c = [x0, y1, z0]; d = [x0, y1, z1]; r0 = -z1; r1 = -z0; break;
        case 2: a = [x1, y0, z1]; b = [x0, y0, z1]; c = [x0, y1, z1]; d = [x1, y1, z1]; r0 = -x1; r1 = -x0; break;
        default: a = [x0, y0, z0]; b = [x1, y0, z0]; c = [x1, y1, z0]; d = [x0, y1, z0]; r0 = x0; r1 = x1; break;
      }
      gb.quad(a, b, c, d, uv(def, r0, y0), uv(def, r1, y0), uv(def, r1, y1), uv(def, r0, y1));
    };
    const waterGB = new GB();
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let j = 0; j < L.H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; if (L.solid[k]) continue;
      const x0 = i * CS, x1 = x0 + CS, z0 = j * CS, z1 = z0 + CS, fy = L.floorY[k], cy = L.ceilY[k];
      const fS = get(L.styles.floor[L.floorStyle[k]]), cS = get(L.styles.ceil[L.ceilStyle[k]]);
      const ft = fS.def.tile, ct = cS.def.tile;
      fS.gb.quad([x0, fy, z1], [x1, fy, z1], [x1, fy, z0], [x0, fy, z0], [x0 / ft, z1 / ft], [x1 / ft, z1 / ft], [x1 / ft, z0 / ft], [x0 / ft, z0 / ft]);
      cS.gb.quad([x0, cy, z0], [x1, cy, z0], [x1, cy, z1], [x0, cy, z1], [x0 / ct, z0 / ct], [x1 / ct, z0 / ct], [x1 / ct, z1 / ct], [x0 / ct, z1 / ct]);
      if (L.water[k]) waterGB.quad([x0, -0.1, z1], [x1, -0.1, z1], [x1, -0.1, z0], [x0, -0.1, z0], [x0 / 4, z1 / 4], [x1 / 4, z1 / 4], [x1 / 4, z0 / 4], [x0 / 4, z0 / 4]);
      for (let d = 0; d < 4; d++) {
        const ni = i + DIRS[d][0], nj = j + DIRS[d][1];
        const solid = ni < 0 || nj < 0 || ni >= W || nj >= L.H || L.solid[nj * W + ni];
        if (solid) {
          const st = (ni < 0 || nj < 0 || ni >= W || nj >= L.H) ? 0 : L.wallStyle[nj * W + ni];
          const S = get(L.styles.wall[st]);
          wall(S.def, S.gb, d, x0, x1, z0, z1, fy, cy);
        } else {
          const nf = L.floorY[nj * W + ni];
          if (nf > fy + 0.001) { const S = get(L.stepMat); wall(S.def, S.gb, d, x0, x1, z0, z1, fy, nf); }
        }
      }
    }
    for (const [, s] of sets) {
      const m = new THREE.Mesh(this.geo(s.gb.build()), s.def.material);
      this.add(m);
    }
    // Wasser
    if (waterGB.c) {
      const g = this.geo(waterGB.build());
      const wm = new THREE.MeshStandardMaterial({ color: 0x4fc4d4, transparent: true, opacity: 0.52, roughness: 0.06, metalness: 0.0, depthWrite: false });
      const water = new THREE.Mesh(g, wm); water.renderOrder = 2; this.add(water);
      const t1 = this.lib.tex('caustic').clone(); t1.needsUpdate = true;
      const t2 = this.lib.tex('caustic').clone(); t2.needsUpdate = true; t2.repeat.set(0.7, 0.7);
      const mk = t => new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55, color: 0xa8f0ff });
      const c1 = new THREE.Mesh(g, mk(t1)), c2 = new THREE.Mesh(g, mk(t2));
      c1.position.y = 0.004; c2.position.y = 0.006; c1.renderOrder = 3; c2.renderOrder = 3;
      this.add(c1); this.add(c2); this.caustics = [t1, t2];
    }
  }

  // ---------------------------------------------------------------- Lichter
  _buildLights() {
    const L = this.L, A = L.ambience, lib = this.lib;
    this.lightList = L.lights;
    L.lights.forEach((l, n) => { l.ph = hash(n + 1) * 100; l.v = l.mode === 'dead' ? 0 : 1; l.base = new THREE.Color(l.color); l.n = n; });
    const tmpM = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    // Paneele
    const panels = L.lights.filter(l => l.style === 'panel');
    if (panels.length) {
      const g = this.geo(new THREE.PlaneGeometry(1, 1)); g.rotateX(Math.PI / 2);
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), panels.length);
      const frame = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x2a2820 }), panels.length);
      panels.forEach((l, i) => {
        pos.set(l.x, l.y, l.z); sc.set(l.w, 1, l.d); tmpM.compose(pos, q, sc); mesh.setMatrixAt(i, tmpM);
        pos.set(l.x, l.y + 0.012, l.z); sc.set(l.w + 0.14, 1, l.d + 0.14); tmpM.compose(pos, q, sc); frame.setMatrixAt(i, tmpM);
        mesh.setColorAt(i, col.set(l.color)); l.slot = { mesh, idx: i };
      });
      mesh.frustumCulled = false; frame.frustumCulled = false;
      this.add(mesh); this.add(frame); this.panelMesh = mesh;
    }
    // Birnen (Käfig- und Notlampen)
    const bulbs = L.lights.filter(l => l.style === 'cage' || l.style === 'bulb');
    if (bulbs.length) {
      const g = this.geo(new THREE.SphereGeometry(1, 10, 8));
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs.length);
      const cage = bulbs.filter(l => l.style === 'cage');
      bulbs.forEach((l, i) => {
        const r = l.style === 'cage' ? 0.2 : 0.09;
        pos.set(l.x, l.y - (l.style === 'cage' ? 0.28 : 0), l.z); sc.set(r, r, r); tmpM.compose(pos, q, sc); mesh.setMatrixAt(i, tmpM);
        mesh.setColorAt(i, col.set(l.color)); l.slot = { mesh, idx: i };
      });
      mesh.frustumCulled = false; this.add(mesh); this.bulbMesh = mesh;
      if (cage.length) {
        const shadeG = this.geo(new THREE.ConeGeometry(0.42, 0.3, 14, 1, true)); shadeG.translate(0, 0.0, 0);
        const shade = new THREE.InstancedMesh(shadeG, new THREE.MeshStandardMaterial({ color: 0x2b2d2a, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide }), cage.length);
        const cordG = this.geo(new THREE.CylinderGeometry(0.012, 0.012, 1, 4));
        const cord = new THREE.InstancedMesh(cordG, new THREE.MeshBasicMaterial({ color: 0x151515 }), cage.length);
        cage.forEach((l, i) => {
          pos.set(l.x, l.y - 0.02, l.z); sc.set(1, 1, 1); tmpM.compose(pos, q, sc); shade.setMatrixAt(i, tmpM);
          const h = L.wallH - l.y + 0.15; pos.set(l.x, l.y + h / 2 - 0.05, l.z); sc.set(1, h, 1); tmpM.compose(pos, q, sc); cord.setMatrixAt(i, tmpM);
        });
        shade.frustumCulled = false; cord.frustumCulled = false; this.add(shade); this.add(cord);
      }
    }
    // Halos (additive Punktsprites)
    const haloTex = lib.tex('halo');
    const mkHalo = (sel, size) => {
      const list = L.lights.filter(sel); if (!list.length) return null;
      const pos = new Float32Array(list.length * 3), colr = new Float32Array(list.length * 3);
      list.forEach((l, i) => { pos[i * 3] = l.x; pos[i * 3 + 1] = l.y - (l.style === 'cage' ? 0.28 : 0.05); pos[i * 3 + 2] = l.z; });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: haloTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
      p.frustumCulled = false; this.add(p); this.geos.push(g);
      return { list, colr, attr: g.getAttribute('color') };
    };
    this.halos = [mkHalo(l => l.style === 'panel' && !l.big, 2.4), mkHalo(l => l.style === 'panel' && l.big, 5.0), mkHalo(l => l.style === 'cage', 3.2), mkHalo(l => l.style === 'bulb', 1.6)].filter(Boolean);
    this.haloK = A.bright ? 0.35 : 0.5;
    // Lichtpool
    this.pool = [];
    const count = 4;
    for (let k = 0; k < count; k++) {
      const pl = new THREE.PointLight(0xffffff, 0, A.pointDist, 1.7);
      this.scene.add(pl); this.pool.push({ light: pl, src: -1, amt: 0, target: 0 });
    }
    this.exitLight = new THREE.PointLight(0xdfeeff, 0, 14, 1.6); this.scene.add(this.exitLight);
  }

  _updateLights(dt, t, px, pz) {
    const L = this.L, A = L.ambience, list = L.lights;
    const tmp = this._tmpC || (this._tmpC = new THREE.Color());
    for (let n = 0; n < list.length; n++) {
      const l = list[n];
      let v;
      if (this.alarm && l.weak) { v = 0.5 + 0.5 * Math.sin(t * 6 + l.ph); l.alarmOn = true; }
      else if (l.mode === 'dead') v = 0;
      else if (l.mode === 'steady') v = 0.97 + 0.03 * Math.sin(t * 47 + l.ph);
      else {
        const s = Math.floor(t * (8 + (l.ph % 6)) + l.ph);
        const h = hash(s * 1.37 + l.ph);
        v = h > 0.78 ? 0.04 + 0.5 * hash(h * 31.7) : 1;
        if (((t * 0.19 + l.ph) % 1) > 0.93) v = Math.min(v, 0.12);
      }
      l.v = v;
      const s = l.slot; if (s) {
        if (this.alarm && l.weak) tmp.setRGB(1, 0.12, 0.08).multiplyScalar(0.05 + 0.95 * v);
        else tmp.copy(l.base).multiplyScalar(0.05 + 0.95 * v);
        s.mesh.setColorAt(s.idx, tmp);
      }
    }
    if (this.panelMesh) this.panelMesh.instanceColor.needsUpdate = true;
    if (this.bulbMesh) this.bulbMesh.instanceColor.needsUpdate = true;
    for (const h of this.halos) {
      h.list.forEach((l, i) => {
        const k = l.v * this.haloK * (l.mode === 'dead' ? 0 : 1);
        if (this.alarm && l.weak) { h.colr[i * 3] = k; h.colr[i * 3 + 1] = k * 0.12; h.colr[i * 3 + 2] = k * 0.08; }
        else { h.colr[i * 3] = l.base.r * k; h.colr[i * 3 + 1] = l.base.g * k; h.colr[i * 3 + 2] = l.base.b * k; }
      });
      h.attr.needsUpdate = true;
    }
    // Lichtpool: die nächstgelegenen aktiven Lampen
    const K = this.pool.length, best = [];
    const maxD2 = (A.pointDist * 1.05) ** 2;
    for (let n = 0; n < list.length; n++) {
      const l = list[n]; if (l.v < 0.08) continue;
      const dx = l.x - px, dz = l.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > maxD2) continue;
      if (best.length < K) { best.push([d2, n]); best.sort((a, b) => a[0] - b[0]); }
      else if (d2 < best[K - 1][0]) { best[K - 1] = [d2, n]; best.sort((a, b) => a[0] - b[0]); }
    }
    const want = best.map(b => b[1]);
    for (const s of this.pool) s.target = (s.src >= 0 && want.includes(s.src)) ? 1 : 0;
    for (const n of want) {
      if (this.pool.some(s => s.src === n)) continue;
      const slot = this.pool.find(s => s.src < 0) || null;
      if (slot) { slot.src = n; slot.amt = 0; slot.target = 1; }
    }
    const baseI = A.pointIntensity;
    for (const s of this.pool) {
      s.amt += (s.target - s.amt) * Math.min(1, dt * 7);
      if (s.src >= 0 && s.target === 0 && s.amt < 0.02) { s.src = -1; s.amt = 0; }
      const l = s.src >= 0 ? list[s.src] : null;
      if (l) {
        const k = (l.style === 'bulb' ? 0.55 : 1) * (l.big ? 1.6 : 1) * (l.weak ? 0.9 : 1);
        s.light.position.set(l.x, l.y - 0.35, l.z);
        if (this.alarm && l.weak) s.light.color.setRGB(1, 0.2, 0.12); else s.light.color.copy(l.base);
        s.light.intensity = baseI * k * s.amt * l.v;
      } else s.light.intensity = 0;
    }
  }

  // ---------------------------------------------------------------- Requisiten
  _boxGeo(w, h, d, def) {
    const key = [w, h, d, def ? def.tile : 1, def ? def.uvMode : ''].join('|');
    this._boxCache = this._boxCache || new Map();
    if (this._boxCache.has(key)) return this._boxCache.get(key);
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, tile = def ? def.tile : 1, norm = def && def.uvMode === 'norm';
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const idx = f * 4 + v, du = dims[f][0] / tile, dv = norm ? (f < 2 || f > 3 ? dims[f][1] / this.L.wallH : dims[f][1] / tile) : dims[f][1] / tile;
      uv.setXY(idx, uv.getX(idx) * du, uv.getY(idx) * dv);
    }
    this.geo(g); this._boxCache.set(key, g);
    return g;
  }

  // Einheitswürfel (skaliert) – wird für instanziertes Mobiliar genutzt
  _ub(g, mat, w, h, d, x, y, z, ry = 0) {
    this._unit = this._unit || this.geo(new THREE.BoxGeometry(1, 1, 1));
    const m = new THREE.Mesh(this._unit, mat); m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m;
  }
  _cg(key, fn) { this._gc = this._gc || new Map(); if (!this._gc.has(key)) this._gc.set(key, this.geo(fn())); return this._gc.get(key); }

  // Gruppe in Instanzen einbacken (gleiche Geometrie + Material => 1 Drawcall)
  _bake(g) {
    this._bk = this._bk || new Map();
    g.updateMatrixWorld(true);
    g.traverse(o => {
      if (!o.isMesh) return;
      const key = o.geometry.uuid + '|' + o.material.uuid;
      let e = this._bk.get(key); if (!e) { e = { geo: o.geometry, mat: o.material, list: [] }; this._bk.set(key, e); }
      e.list.push(o.matrixWorld.clone());
    });
  }
  _flushBake() {
    if (!this._bk) return;
    for (const [, e] of this._bk) {
      const im = new THREE.InstancedMesh(e.geo, e.mat, e.list.length);
      e.list.forEach((m, i) => im.setMatrixAt(i, m));
      im.frustumCulled = false; im.instanceMatrix.needsUpdate = true; this.add(im);
    }
    this._bk = null;
  }

  _pm(name, params) { return this.lib.prop(name, params); }

  _buildProps() {
    const L = this.L, lib = this.lib;
    const tmpM = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    const pipes = L.props.filter(p => p.kind === 'pipe');
    if (pipes.length) {
      const g = this.geo(new THREE.CylinderGeometry(1, 1, 1, 8, 1)); const m = this._pm('pipe', { color: 0x6a5c4e, roughness: 0.55, metalness: 0.6 });
      const mesh = new THREE.InstancedMesh(g, m, pipes.length), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
      pipes.forEach((p, i) => {
        const y0 = p.y0, y1 = p.wall ? p.y0 : p.y1;
        dir.set(p.x1 - p.x0, y1 - y0, p.z1 - p.z0); const len = dir.length(); dir.normalize();
        q.setFromUnitVectors(up, dir); pos.set((p.x0 + p.x1) / 2, (y0 + y1) / 2, (p.z0 + p.z1) / 2); sc.set(p.r, len, p.r);
        tmpM.compose(pos, q, sc); mesh.setMatrixAt(i, tmpM);
      });
      mesh.frustumCulled = false; this.add(mesh);
      // Flansche
      const fl = new THREE.InstancedMesh(g, m, pipes.length * 3);
      let fi = 0;
      pipes.forEach(p => {
        const y0 = p.y0, y1 = p.wall ? p.y0 : p.y1, dir2 = new THREE.Vector3(p.x1 - p.x0, y1 - y0, p.z1 - p.z0), len = dir2.length(); dir2.normalize();
        q.setFromUnitVectors(up, dir2);
        for (let k = 1; k <= 3; k++) { const t = k / 4; pos.set(p.x0 + (p.x1 - p.x0) * t, y0 + (y1 - y0) * t, p.z0 + (p.z1 - p.z0) * t); sc.set(p.r * 1.35, 0.12, p.r * 1.35); tmpM.compose(pos, q, sc); fl.setMatrixAt(fi++, tmpM); }
      });
      fl.frustumCulled = false; this.add(fl);
    }
    const puddles = L.props.filter(p => p.kind === 'puddle');
    if (puddles.length) {
      const g = this.geo(new THREE.CircleGeometry(1, 20)); g.rotateX(-Math.PI / 2);
      const m = this._pm('puddle', { color: 0x05080a, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.55, depthWrite: false });
      const mesh = new THREE.InstancedMesh(g, m, puddles.length); mesh.renderOrder = 1;
      puddles.forEach((p, i) => { pos.set(p.x, L.floorAt(p.x, p.z) + 0.012, p.z); sc.set(p.r, 1, p.r * 0.8); tmpM.compose(pos, q, sc); mesh.setMatrixAt(i, tmpM); });
      mesh.frustumCulled = false; this.add(mesh);
    }
    for (const p of L.props) {
      switch (p.kind) {
        case 'pillar': {
          const def = lib.mat(p.mat), y0 = p.y0 || 0, h = L.wallH - y0;
          const g = new THREE.Group(); const m = new THREE.Mesh(this._boxGeo(p.w, h, p.w, def), def.material); m.position.set(p.x, y0 + h / 2, p.z); g.add(m); this._bake(g); break;
        }
        case 'crate': {
          const def = lib.mat('crate'), s = p.s, g = new THREE.Group();
          this._ub(g, def.material, s, s, s, p.x, s / 2, p.z, p.rot);
          if (p.stack) { const s2 = s * 0.75; this._ub(g, def.material, s2, s2, s2, p.x + 0.04, s + s2 / 2, p.z - 0.03, p.rot + 0.4); }
          this._bake(g); break;
        }
        case 'shelf': this._shelf(p); break;
        case 'machine': this._machine(p); break;
        case 'desk': this._desk(p); break;
        case 'steam': this._steam(p); break;
        case 'window': {
          const g = new THREE.Group(), pane = new THREE.Mesh(this._cg('winpane' + p.w + p.h, () => new THREE.PlaneGeometry(p.w, p.h)), this.lib.basic('window', { color: 0xbfeaff }));
          pane.position.y = p.h / 2; g.add(pane);
          const fm = this._pm('winframe', { color: 0xd8e4e6, roughness: 0.6 });
          for (const [dx, dy, w, h] of [[0, p.h, p.w + 0.2, 0.1], [0, 0, p.w + 0.2, 0.1], [-p.w / 2, p.h / 2, 0.1, p.h], [p.w / 2, p.h / 2, 0.1, p.h], [0, p.h / 2, 0.06, p.h]]) this._ub(g, fm, w, h, 0.08, dx, dy, 0.01);
          g.position.set(p.x, p.y, p.z); g.rotation.y = Math.atan2(p.nx, p.nz); this._bake(g);
          break;
        }
        default: break;
      }
    }
    this._flushBake();
  }

  _shelf(p) {
    const g = new THREE.Group(), metal = this._pm('shelfMetal', { color: 0x3c4348, roughness: 0.55, metalness: 0.6 });
    const len = p.len, H = 3.5, D = 0.7, cm = this.lib.mat('crate').material;
    for (const sx of [-len / 2 + 0.05, len / 2 - 0.05]) for (const sz of [-D / 2 + 0.03, D / 2 - 0.03]) this._ub(g, metal, 0.07, H, 0.07, sx, H / 2, sz);
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let k = 0; k < 4; k++) {
      const y = 0.25 + k * 0.95;
      this._ub(g, metal, len, 0.05, D, 0, y, 0);
      let x = -len / 2 + 0.3;
      while (x < len / 2 - 0.5) {
        const w = rnd(0.35, 0.7), h = rnd(0.3, 0.7);
        this._ub(g, cm, w, h, D * 0.8, x + w / 2, y + 0.025 + h / 2, 0, rnd(-0.05, 0.05)); x += w + rnd(0.05, 0.35);
      }
    }
    g.position.set(p.x, 0, p.z); g.rotation.y = p.rot || 0; this._bake(g);
  }

  _machine(p) {
    const g = new THREE.Group();
    const def = this.lib.mat('concreteDark');
    const body = new THREE.Mesh(this._boxGeo(p.w, p.h, p.d, def), this._pm('machineBody', { color: 0x4a5258, roughness: 0.5, metalness: 0.6 }));
    body.position.y = p.h / 2; g.add(body);
    const dark = this._pm('machineDark', { color: 0x1c1f22, roughness: 0.7, metalness: 0.4 });
    for (let k = 0; k < 4; k++) this._ub(g, dark, 0.06, p.h * 0.7, p.d * 0.8, p.w / 2 + 0.02, p.h / 2, (k - 1.5) * 0.4 * (p.d / 2.4));
    const pipe = new THREE.Mesh(this._cg('machPipe', () => new THREE.CylinderGeometry(0.2, 0.2, 1.4, 10)), dark); pipe.position.set(-p.w / 4, p.h + 0.7, 0); g.add(pipe);
    for (const [c, k] of [[0xff2a1a, -0.5], [0x30ff60, 0.0], [0xffd030, 0.5]]) {
      const lamp = new THREE.Mesh(this._cg('machLamp', () => new THREE.SphereGeometry(0.06, 8, 6)), this.lib.basic('lamp' + c, { color: c }));
      lamp.position.set(k * 0.5, p.h * 0.7, p.d / 2 + 0.03); g.add(lamp);
    }
    g.position.set(p.x, 0, p.z); this._bake(g);
  }

  _desk(p) {
    const g = new THREE.Group(), wood = this._pm('deskWood', { color: 0x6a5a48, roughness: 0.7 }), dark = this._pm('deskDark', { color: 0x1e1f22, roughness: 0.5, metalness: 0.3 });
    this._ub(g, wood, 1.6, 0.05, 0.8, 0, 0.75, 0);
    for (const sx of [-0.75, 0.75]) this._ub(g, wood, 0.05, 0.75, 0.75, sx, 0.375, 0);
    this._ub(g, dark, 0.5, 0.34, 0.05, 0.1, 1.0, -0.15);
    this._ub(g, dark, 0.06, 0.2, 0.06, 0.1, 0.87, -0.15);
    this._ub(g, dark, 0.5, 0.06, 0.5, -0.3, 0.46, 0.75, 0.5);
    this._ub(g, dark, 0.5, 0.55, 0.05, -0.36, 0.76, 1.0, 0.5);
    g.position.set(p.x, 0, p.z); g.rotation.y = p.rot; this._bake(g);
  }

  _steam(p) {
    const tex = this.lib.tex('steam');
    const sprites = [];
    for (let k = 0; k < 9; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xd8c8c0, transparent: true, opacity: 0, depthWrite: false }));
      s.userData = { off: k / 9, spd: 0.25 + Math.random() * 0.15, dx: (Math.random() - 0.5) * 0.5, dz: (Math.random() - 0.5) * 0.5 };
      this.add(s); sprites.push(s);
    }
    this.vents.push({ x: p.x, z: p.z, sprites });
    const vm = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.16, 0.2, 0.1, 10)), this._pm('vent', { color: 0x2a2a2a, roughness: 0.6, metalness: 0.7 }));
    vm.position.set(p.x, 0.05, p.z); this.add(vm);
  }

  // ---------------------------------------------------------------- Gegenstände
  _buildItems() {
    const L = this.L, glowTex = this.lib.tex('glow');
    for (const it of L.items) {
      const g = new THREE.Group(); let glow = null;
      const y = L.floorAt(it.x, it.z);
      switch (it.kind) {
        case 'almond': {
          const body = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 12)), this._pm('almondBody', { color: 0xbfe6ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.8, emissive: 0x335566, emissiveIntensity: 0.5 }));
          const label = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.052, 0.052, 0.09, 12)), this._pm('almondLabel', { color: 0xf2e9d0, roughness: 0.6, emissive: 0x554433, emissiveIntensity: 0.4 }));
          const cap = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.025, 0.03, 0.04, 8)), this._pm('almondCap', { color: 0x2255aa }));
          cap.position.y = 0.12; g.add(body, label, cap); glow = 0x9fdcff; break;
        }
        case 'battery': {
          const b = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10)), this._pm('batt', { color: 0xe8b830, roughness: 0.4, metalness: 0.5, emissive: 0x553d00, emissiveIntensity: 0.6 }));
          const t = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 8)), this._pm('battTip', { color: 0xcccccc, metalness: 0.9, roughness: 0.3 })); t.position.y = 0.085; g.add(b, t); glow = 0xffd060; break;
        }
        case 'fuse': {
          const b = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.1, 0.22, 0.1)), this._pm('fuseBody', { color: 0xd9741a, roughness: 0.5, emissive: 0x6a2c00, emissiveIntensity: 0.8 }));
          for (const s of [-1, 1]) { const c = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 8)), this._pm('fuseCap', { color: 0xbababa, metalness: 0.9, roughness: 0.3 })); c.position.y = s * 0.13; g.add(c); }
          g.add(b); glow = 0xffa030; break;
        }
        case 'note': {
          const m = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(0.26, 0.33)), this.lib.basic('noteMat', { map: this.lib.tex('note'), side: THREE.DoubleSide }));
          m.rotation.x = -0.5; g.add(m); glow = 0xfff0c0; break;
        }
        case 'valve': this._valve(g, it); break;
        case 'generator': this._generator(g, it); break;
        default: break;
      }
      let sprite = null;
      if (glow !== null) {
        sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
        sprite.scale.setScalar(0.9); g.add(sprite);
      }
      const floating = ['almond', 'battery', 'fuse', 'note'].includes(it.kind);
      g.position.set(it.x, y + (floating ? 0.6 : 0), it.z);
      it.mesh = g; it.baseY = g.position.y; it.sprite = sprite; it.floating = floating; it.ph = Math.random() * 6;
      this.add(g);
    }
  }

  _valve(g, it) {
    const red = this._pm('valveRed', { color: 0xc0281c, roughness: 0.45, metalness: 0.4, emissive: 0x330500, emissiveIntensity: 0.5 });
    const dark = this._pm('valveDark', { color: 0x2a2c2e, roughness: 0.5, metalness: 0.7 });
    const stand = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.14, 0.18, 1.1, 12)), dark); stand.position.y = 0.55; g.add(stand);
    const base = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.4, 0.45, 0.1, 14)), dark); base.position.y = 0.05; g.add(base);
    const wheel = new THREE.Group(); wheel.position.y = 1.18;
    const ring = new THREE.Mesh(this.geo(new THREE.TorusGeometry(0.34, 0.045, 8, 22)), red); ring.rotation.x = Math.PI / 2; wheel.add(ring);
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.68, 0.05, 0.05)), red); s.rotation.y = k * Math.PI / 4; wheel.add(s); }
    g.add(wheel);
    const lamp = new THREE.Mesh(this.geo(new THREE.SphereGeometry(0.07, 8, 6)), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    lamp.position.set(0, 1.5, 0); g.add(lamp);
    it.wheel = wheel; it.lamp = lamp;
    // Rohr nach oben
    const up = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.1, 0.1, this.L.wallH, 10)), dark); up.position.y = this.L.wallH / 2; g.add(up);
  }

  _generator(g, it) {
    const body = this._pm('genBody', { color: 0x4d5a3a, roughness: 0.55, metalness: 0.5 });
    const dark = this._pm('genDark', { color: 0x1a1c1d, roughness: 0.7, metalness: 0.5 });
    const b = new THREE.Mesh(this.geo(new THREE.BoxGeometry(2.0, 1.2, 1.1)), body); b.position.y = 0.75; g.add(b);
    const f = new THREE.Mesh(this.geo(new THREE.BoxGeometry(2.2, 0.15, 1.3)), dark); f.position.y = 0.075; g.add(f);
    for (let k = 0; k < 6; k++) { const v = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.06, 0.8, 0.02)), dark); v.position.set(-0.7 + k * 0.28, 0.8, 0.56); g.add(v); }
    const ex = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 8)), dark); ex.position.set(0.7, 1.9, 0); g.add(ex);
    const slot = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.4, 0.3, 0.05)), dark); slot.position.set(-0.55, 1.0, -0.57); g.add(slot);
    const lamp = new THREE.Mesh(this.geo(new THREE.SphereGeometry(0.09, 10, 8)), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    lamp.position.set(0.5, 1.2, 0.58); g.add(lamp);
    it.lamp = lamp; it.body = b;
  }

  // ---------------------------------------------------------------- Ausgang
  _buildExit() {
    const L = this.L, E = L.exit; if (!E) return;
    const g = new THREE.Group(); g.position.set(E.px, 0, E.pz);
    g.rotation.y = Math.atan2(E.nx, E.nz);
    this.exitGroup = g; this.add(g);
    const dark = this._pm('exitDark', { color: 0x202326, roughness: 0.6, metalness: 0.6 });
    const glowM = new THREE.MeshBasicMaterial({ color: 0xfff2d8 });
    const lampM = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.exitLamp = lampM;
    switch (E.kind) {
      case 'rift': {
        const tex = this.lib.tex('rift');
        const m = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(1.8, 2.6)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.position.set(0, 1.35, 0.03); g.add(m);
        const m2 = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(3.4, 2.8)), new THREE.MeshBasicMaterial({ map: this.lib.tex('glow'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x9fc8ff, opacity: 0.55 }));
        m2.position.set(0, 1.35, 0.02); g.add(m2);
        this.rift = [m, m2]; this.exitOpen = 1; this.exitTarget = 1;
        break;
      }
      case 'rollDoor': {
        const w = 5.0, h = 3.9, def = this.lib.mat('shutter');
        const glowP = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(w, h)), glowM); glowP.position.set(0, h / 2, 0.04); g.add(glowP);
        const piv = new THREE.Group(); piv.position.set(0, h, 0.1); g.add(piv);
        const sh = new THREE.Mesh(this._boxGeo(w, h, 0.12, def), def.material); sh.position.y = -h / 2; piv.add(sh);
        this.shutterPivot = piv;
        for (const sx of [-1, 1]) { const p = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.4, h + 0.5, 0.3)), dark); p.position.set(sx * (w / 2 + 0.2), (h + 0.5) / 2, 0.12); g.add(p); }
        const top = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w + 0.8, 0.5, 0.35)), dark); top.position.set(0, h + 0.25, 0.14); g.add(top);
        const lamp = new THREE.Mesh(this.geo(new THREE.SphereGeometry(0.16, 10, 8)), lampM); lamp.position.set(0, h + 0.75, 0.2); g.add(lamp);
        // Warnstreifen
        const st = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(w + 0.8, 0.25)), this.lib.basic('hazard', { color: 0xd9b020 })); st.position.set(0, 0.13, 0.3); g.add(st);
        break;
      }
      case 'hatch': {
        const door = new THREE.Group(); door.position.set(0, 1.1, 0.14); g.add(door); this.hatchDoor = door;
        const disc = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 28)), this._pm('hatchMetal', { color: 0x59605e, roughness: 0.45, metalness: 0.7 })); disc.rotation.x = Math.PI / 2; door.add(disc);
        const wheel = new THREE.Group(); wheel.position.z = 0.2; door.add(wheel); this.hatchWheel = wheel;
        const rm = this._pm('hatchWheel', { color: 0xb8312a, roughness: 0.5, metalness: 0.4 });
        const ring = new THREE.Mesh(this.geo(new THREE.TorusGeometry(0.4, 0.05, 8, 20)), rm); wheel.add(ring);
        for (let k = 0; k < 3; k++) { const s = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.8, 0.06, 0.06)), rm); s.rotation.z = k * Math.PI / 3; wheel.add(s); }
        const frame = new THREE.Mesh(this.geo(new THREE.TorusGeometry(1.05, 0.12, 8, 28)), dark); frame.position.set(0, 1.1, 0.1); g.add(frame);
        const back = new THREE.Mesh(this.geo(new THREE.CircleGeometry(0.95, 28)), glowM); back.position.set(0, 1.1, 0.06); g.add(back);
        const lamp = new THREE.Mesh(this.geo(new THREE.SphereGeometry(0.1, 10, 8)), lampM); lamp.position.set(0, 2.45, 0.15); g.add(lamp);
        break;
      }
      case 'elevator': {
        const w = 1.9, h = 2.4;
        const glowP = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(w, h)), new THREE.MeshBasicMaterial({ color: 0xfff0c8 })); glowP.position.set(0, h / 2, 0.04); g.add(glowP);
        const mm = this._pm('elevMetal', { color: 0x8b9094, roughness: 0.3, metalness: 0.85 });
        const dl = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w / 2, h, 0.08)), mm), dr = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w / 2, h, 0.08)), mm);
        dl.position.set(-w / 4, h / 2, 0.1); dr.position.set(w / 4, h / 2, 0.1); g.add(dl, dr); this.elevDoors = [dl, dr, w / 4];
        const fr = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w + 0.5, 0.3, 0.2)), dark); fr.position.set(0, h + 0.15, 0.1); g.add(fr);
        for (const sx of [-1, 1]) { const p = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.25, h + 0.3, 0.2)), dark); p.position.set(sx * (w / 2 + 0.12), (h + 0.3) / 2, 0.1); g.add(p); }
        const lamp = new THREE.Mesh(this.geo(new THREE.SphereGeometry(0.07, 8, 6)), lampM); lamp.position.set(0, h + 0.15, 0.22); g.add(lamp);
        break;
      }
      case 'endDoor': {
        const w = 2.4, h = 2.8;
        const glowP = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(w, h)), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })); glowP.position.set(0, h / 2, 0.04); g.add(glowP);
        const big = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(8, 6)), new THREE.MeshBasicMaterial({ map: this.lib.tex('glow'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffffff, fog: false }));
        big.position.set(0, h / 2, 0.3); g.add(big); this.endGlow = big;
        this.exitOpen = 1; this.exitTarget = 1;
        break;
      }
      case 'drain': {
        g.position.set(E.x, E.y || 0, E.z); g.rotation.y = 0;
        const disc = new THREE.Mesh(this.geo(new THREE.CircleGeometry(0.85, 24)), new THREE.MeshBasicMaterial({ color: 0x021015 })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.01; g.add(disc);
        const rm = new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
        this.drainRings = [];
        for (const r of [0.3, 0.55, 0.8]) { const ring = new THREE.Mesh(this.geo(new THREE.RingGeometry(r, r + 0.04, 32, 1, 0, Math.PI * 1.5)), rm); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring); this.drainRings.push(ring); }
        const beam = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.9, 1.3, this.L.wallH, 20, 1, true)), new THREE.MeshBasicMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        beam.position.y = this.L.wallH / 2; g.add(beam);
        this.exitOpen = 1; this.exitTarget = 1;
        break;
      }
      default: break;
    }
  }

  setExitOpen(v) { this.exitTarget = v ? 1 : 0; }

  _updateExit(dt, t, px, pz) {
    const E = this.L.exit; if (!E) return;
    this.exitOpen += (this.exitTarget - this.exitOpen) * Math.min(1, dt * (E.kind === 'rollDoor' ? 0.9 : 1.5));
    const o = this.exitOpen, d = Math.hypot(E.x - px, E.z - pz);
    let li = 0, lc = 0xdfeeff;
    switch (E.kind) {
      case 'rift': {
        const f = 0.65 + 0.35 * Math.sin(t * 13) * Math.sin(t * 7.3) + (Math.random() < 0.04 ? 0.5 : 0);
        this.rift[0].material.opacity = clamp(f, 0.35, 1); this.rift[0].scale.set(1 + 0.05 * Math.sin(t * 9), 1 + 0.03 * Math.sin(t * 5), 1);
        this.rift[1].material.opacity = 0.35 + 0.25 * Math.sin(t * 3 + 1);
        li = 22 * clamp(f, 0.3, 1.2); lc = 0xbcd8ff; break;
      }
      case 'rollDoor': {
        this.shutterPivot.scale.y = 1 - 0.96 * o; this.exitLamp.color.setHex(this.exitTarget ? 0x30ff60 : 0xff2a1a);
        li = 16 * o; lc = 0xfff0d0; break;
      }
      case 'hatch': {
        this.hatchDoor.position.x = o * 2.0; this.hatchWheel.rotation.z = o * 6.0; this.exitLamp.color.setHex(this.exitTarget ? 0x30ff60 : 0xff2a1a);
        li = 12 * o; lc = 0xd8ffe8; break;
      }
      case 'elevator': {
        const [dl, dr, w4] = this.elevDoors; dl.position.x = -w4 - o * 0.92; dr.position.x = w4 + o * 0.92; this.exitLamp.color.setHex(this.exitTarget ? 0x30ff60 : 0xff2a1a);
        li = 16 * o; lc = 0xfff0c8; break;
      }
      case 'endDoor': { this.endGlow.material.opacity = 0.7 + 0.3 * Math.sin(t * 6); li = 40; lc = 0xffffff; break; }
      case 'drain': { this.drainRings.forEach((r, i) => { r.rotation.z = t * (1.5 + i * 0.6) * (i % 2 ? -1 : 1); }); li = 10; lc = 0x9fe8ff; break; }
      default: break;
    }
    this.exitLight.color.setHex(lc);
    this.exitLight.position.set(E.px - E.nx * 0.0 + E.nx * 1.0, 1.7, E.pz + E.nz * 1.0);
    if (E.kind === 'drain') this.exitLight.position.set(E.x, 1.4, E.z);
    this.exitLight.intensity = li * clamp(1.4 - d / 22, 0, 1);
  }

  // ---------------------------------------------------------------- Staub
  _buildDust() {
    const N = 260, pos = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - 0.5) * 16;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.geos.push(g);
    const m = new THREE.PointsMaterial({ size: 0.06, map: this.lib.tex('halo'), color: this.L.ambience.bright ? 0xffffff : 0xffeebb, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    this.dust = new THREE.Points(g, m); this.dust.frustumCulled = false; this.dustPos = pos; this.scene.add(this.dust);
  }

  _updateDust(dt, t, px, py, pz) {
    const p = this.dustPos, N = p.length / 3, S = 16;
    for (let i = 0; i < N; i++) {
      p[i * 3] += Math.sin(t * 0.5 + i) * 0.04 * dt; p[i * 3 + 1] += (Math.cos(t * 0.3 + i * 1.7) * 0.03 - 0.01) * dt; p[i * 3 + 2] += Math.cos(t * 0.4 + i * 0.7) * 0.04 * dt;
    }
    this.dust.position.set(0, 0, 0);
    // relativ zum Spieler umbrechen
    for (let i = 0; i < N; i++) {
      for (let a = 0; a < 3; a++) {
        const c = a === 0 ? px : a === 1 ? py : pz;
        let v = p[i * 3 + a] - c; v = ((v + S / 2) % S + S) % S - S / 2; p[i * 3 + a] = c + v;
      }
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- Update
  update(dt, t, px, py, pz) {
    this.time = t;
    this._updateLights(dt, t, px, pz);
    this._updateExit(dt, t, px, pz);
    this._updateDust(dt, t, px, py, pz);
    if (this.caustics) { this.caustics[0].offset.set(t * 0.035, t * 0.02); this.caustics[1].offset.set(-t * 0.025, t * 0.03); }
    for (const it of this.L.items) {
      if (!it.mesh || it.taken) continue;
      if (it.floating) { it.mesh.position.y = it.baseY + Math.sin(t * 1.6 + it.ph) * 0.05; it.mesh.rotation.y = t * 0.8 + it.ph; }
      if (it.sprite) it.sprite.material.opacity = 0.45 + 0.2 * Math.sin(t * 2.4 + it.ph);
      if (it.kind === 'valve' && it.wheel) { it.wheel.rotation.y = (it.spin || 0); it.lamp.material.color.setHex(it.done ? 0x30ff60 : 0xff2a1a); }
      if (it.kind === 'generator') { it.lamp.material.color.setHex(it.active ? 0x30ff60 : 0xff2a1a); if (it.active) it.body.position.x = Math.sin(t * 60) * 0.004; }
    }
    // Dampf
    for (const v of this.vents) {
      const dx = v.x - px, dz = v.z - pz; const near = dx * dx + dz * dz < 28 * 28;
      for (const s of v.sprites) {
        const u = s.userData; if (!near) { s.material.opacity = 0; continue; }
        const k = (t * u.spd + u.off) % 1;
        s.position.set(v.x + u.dx * k * 2.2, 0.2 + k * 2.3, v.z + u.dz * k * 2.2);
        s.scale.setScalar(0.8 + k * 2.4); s.material.opacity = Math.sin(k * Math.PI) * 0.34;
      }
    }
  }

  setAlarm(on) {
    this.alarm = on;
    if (on) { this.ambient.color.setHex(0x7a2a24); this.ambient.intensity = 0.55; }
  }

  removeItem(it) {
    it.taken = true;
    if (it.mesh) { this.group.remove(it.mesh); }
  }

  dispose() {
    this.geos.forEach(g => g.dispose());
    this.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    this.scene.clear();
  }
}
