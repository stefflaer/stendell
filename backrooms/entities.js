// Gegner: Beobachter (peek), Starrer (stalker), Wärter (hunter), Verfolger (chaser)
import * as THREE from './three.module.min.js';
import { clamp, lerp, damp, angleDiff, RNG } from './util.js';

const V = new THREE.Vector3();

export class Entity {
  constructor(game, level, world, def) {
    this.g = game; this.L = level; this.w = world; this.def = def; this.kind = def.kind;
    this.x = 0; this.z = 0; this.y = 0;
    this.active = false;
    this.visible = false;
    this.threat = 0;          // 0..1 -> Angst des Spielers
    this.rng = new RNG((Math.random() * 1e9) | 0);
    this.emit = null;
    this.eyes = [];
    this.group = new THREE.Group(); this.group.visible = false;
    world.scene.add(this.group);
    this.path = []; this.pathI = 0; this.repath = 0;
  }

  // ---------------------------------------------------------------- Darstellung
  makeSprite(texName, w, h, eyeColor, eyeY, eyeDX, eyeSize = 0.2) {
    const lib = this.g.lib;
    const m = new THREE.SpriteMaterial({ map: lib.tex(texName), transparent: true, depthWrite: false, color: 0xffffff });
    this.sprite = new THREE.Sprite(m); this.sprite.scale.set(w, h, 1); this.sprite.center.set(0.5, 0);
    this.sw = w; this.sh = h;
    this.group.add(this.sprite);
    const em = new THREE.SpriteMaterial({ map: lib.tex('glow'), color: eyeColor, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 1 });
    this.eyeMat = em;
    for (const s of [-1, 1]) {
      const e = new THREE.Sprite(em); e.scale.setScalar(eyeSize); e.userData = { dx: s * eyeDX, y: eyeY }; this.group.add(e); this.eyes.push(e);
    }
  }

  // Augen immer seitlich zur Kamera ausrichten
  orient(cam) {
    const yaw = Math.atan2(cam.position.x - this.x, cam.position.z - this.z);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (const e of this.eyes) { e.position.set(rx * e.userData.dx, e.userData.y, rz * e.userData.dx); }
    this.facing = yaw;
  }

  place(x, z) {
    this.x = x; this.z = z; this.y = this.L.floorAt(x, z);
    this.group.position.set(x, this.y, z);
  }

  show(v) { this.visible = v; this.group.visible = v; }

  cell() { return [Math.floor(this.x / this.L.CS), Math.floor(this.z / this.L.CS)]; }

  // Ist die Entität auf dem Bildschirm sichtbar (Frustum + Sichtlinie)?
  onScreen(cam, maxDist = 45) {
    const dx = this.x - cam.position.x, dz = this.z - cam.position.z, d = Math.hypot(dx, dz);
    if (d > maxDist) return false;
    V.set(this.x, this.y + this.sh * 0.5, this.z).project(cam);
    if (V.z > 1 || Math.abs(V.x) > 1.12 || Math.abs(V.y) > 1.25) return false;
    return this.L.los(cam.position.x, cam.position.z, this.x, this.z);
  }

  // ---------------------------------------------------------------- Pfadverfolgung (Zellenmitten)
  planTo(tx, tz) {
    const L = this.L, [ci, cj] = this.cell();
    const ti = Math.floor(tx / L.CS), tj = Math.floor(tz / L.CS);
    if (L.solidCell(ci, cj) || L.solidCell(ti, tj)) return false;
    const p = L.path(ci, cj, ti, tj);
    if (!p) return false;
    this.path = p.map(([i, j]) => L.center(i, j));
    this.pathI = 0;
    if (this.path.length > 1) {
      // schon an der Mitte vorbei in Richtung nächste Zelle? Dann überspringen
      const a = this.path[0], b = this.path[1];
      const dot = (this.x - a.x) * (b.x - a.x) + (this.z - a.z) * (b.z - a.z);
      if (dot > 0) this.pathI = 1;
    }
    return true;
  }

  follow(dt, speed) {
    if (!this.path.length || this.pathI >= this.path.length) return true;
    const t = this.path[this.pathI];
    const dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz);
    const step = speed * dt;
    if (d <= step) { this.x = t.x; this.z = t.z; this.pathI++; }
    else { this.x += dx / d * step; this.z += dz / d * step; }
    this.y = damp(this.y, this.L.floorAt(this.x, this.z), 8, dt);
    this.group.position.set(this.x, this.y, this.z);
    return this.pathI >= this.path.length;
  }

  distTo(px, pz) { return Math.hypot(this.x - px, this.z - pz); }

  // weit vom Spieler entfernte, begehbare Zelle
  farCell(px, pz, minD, maxD, needHidden = true) {
    const L = this.L, cells = L.walkableCells(), pi = Math.floor(px / L.CS), pj = Math.floor(pz / L.CS);
    const dist = L.bfs(pi, pj), out = [];
    for (const [i, j] of cells) {
      const d = dist[j * L.W + i];
      if (d < minD || d > maxD) continue;
      const c = L.center(i, j);
      if (needHidden && L.los(px, pz, c.x, c.z)) continue;
      out.push(c);
    }
    return out.length ? this.rng.pick(out) : null;
  }

  update() { }
  dispose() { if (this.emit) this.emit.stop(); this.w.scene.remove(this.group); }
}

// ==================================================================== BEOBACHTER
// Taucht am Ende langer Gänge auf, steht still und verschwindet, wenn man ihn anstarrt.
export class Peek extends Entity {
  constructor(game, level, world, def) {
    super(game, level, world, def);
    this.makeSprite('entityThin', 1.3, 2.6, def.calm ? 0xbfe8ff : 0xffffff, 2.15, 0.1, def.calm ? 0.12 : 0.22);
    const iv = def.interval || [30, 60];
    this.timer = this.rng.range(iv[0] * 0.6, iv[1] * 0.8);
    this.life = 0; this.stare = 0; this.fade = 0;
  }

  tryAppear(cam, p) {
    const L = this.L;
    for (let n = 0; n < 24; n++) {
      const ang = p.yaw + this.rng.range(-0.75, 0.75);
      const dx = -Math.sin(ang), dz = -Math.cos(ang);
      const free = L.rayFree(p.x, p.z, dx, dz, 38);
      if (free < 13) continue;
      const d = Math.min(free - 1.2, this.def.calm ? this.rng.range(22, 34) : this.rng.range(15, 28));
      const x = p.x + dx * d, z = p.z + dz * d;
      if (L.solidAt(x, z) || (L.water && L.waterAt(x, z) && !this.def.calm)) continue;
      this.place(x, z); this.show(true); this.active = true; this.life = 0; this.stare = 0; this.fade = 0;
      if (!this.def.calm) this.g.audio.stinger(0.35);
      return true;
    }
    return false;
  }

  update(dt, cam, p) {
    this.threat = 0;
    if (!this.active) {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.tryAppear(cam, p)) { const iv = this.def.interval || [30, 60]; this.timer = this.rng.range(iv[0], iv[1]); }
        else this.timer = 3;
      }
      return;
    }
    this.life += dt;
    this.fade = Math.min(1, this.fade + dt * 1.6);
    const d = this.distTo(p.x, p.z), seen = this.onScreen(cam, 45);
    // Direkter Blick (Bildschirmmitte)
    V.set(this.x, this.y + 1.5, this.z).project(cam);
    const centered = V.z < 1 && Math.hypot(V.x, V.y) < 0.28 && seen;
    this.stare = centered ? this.stare + dt : Math.max(0, this.stare - dt * 0.5);
    this.threat = seen ? clamp(1 - d / 34, 0, 1) * (this.def.calm ? 0.25 : 0.7) : 0;
    this.orient(cam);
    this.sprite.material.opacity = this.fade * (0.85 + 0.15 * Math.sin(this.life * 40) * (this.def.calm ? 0 : 1));
    this.eyeMat.opacity = this.fade;
    if (this.stare > 1.3 || d < 7.5 || this.life > 16) this.vanish(d < 7.5 || this.stare > 1.3);
  }

  vanish(scare) {
    this.active = false; this.show(false);
    if (scare && !this.def.calm) { this.g.audio.glitch(0.35, 0.5); this.g.addFear(0.45); }
  }
}

// ==================================================================== STARRER
// Bewegt sich nur, solange man nicht hinsieht.
export class Stalker extends Entity {
  constructor(game, level, world, def) {
    super(game, level, world, def);
    this.makeSprite('entityBig', 2.5, 3.3, 0xff3a2a, 2.55, 0.28, 0.22);
    this.speed = def.speed || 2.5;
    this.frozen = false; this.wasSeen = false; this.tick = 0;
  }

  spawn(px, pz) {
    const c = this.farCell(px, pz, 42, 400, true) || this.farCell(px, pz, 25, 400, false);
    if (!c) return;
    this.place(c.x, c.z); this.show(true); this.active = true;
    this.emit = this.g.audio.emitter('drone', { ref: 3, rolloff: 1.3, gain: 0.0 });
  }

  update(dt, cam, p) {
    if (!this.active) return;
    const d = this.distTo(p.x, p.z), seen = this.onScreen(cam, 60);
    this.frozen = seen;
    if (seen && !this.wasSeen && d < 30) { this.g.audio.stinger(0.4); this.g.addFear(0.25); }
    this.wasSeen = seen;
    const boost = 1 + 0.16 * (this.g.inv.fuses || 0) + (this.g.timeInLevel > 240 ? 0.15 : 0);
    if (!seen) {
      this.repath -= dt;
      if (this.repath <= 0) { this.planTo(p.x, p.z); this.repath = 0.6; }
      this.follow(dt, this.speed * boost);
      this.tick -= dt;
      if (this.tick <= 0 && d < 22) { this.g.audio.thump(clamp(1 - d / 22, 0.05, 0.5)); this.tick = lerp(0.35, 1.1, clamp(d / 22, 0, 1)); }
    }
    this.orient(cam);
    // flackernde Augen, wenn gesehen
    this.eyeMat.opacity = seen ? 0.7 + 0.3 * Math.sin(this.g.time * 30) : 1;
    this.threat = clamp(1 - d / 30, 0, 1) * (seen ? 0.8 : 1);
    if (this.emit) { this.emit.setPos(this.x, this.y + 1.5, this.z); this.emit.setGain(clamp(1 - d / 40, 0, 1) * 0.55); }
    if (d < 1.15) this.g.kill(this);
  }
}

// ==================================================================== WÄRTER
// Patrouilliert, hört Geräusche, jagt bei Sicht.
export class Hunter extends Entity {
  constructor(game, level, world, def) {
    super(game, level, world, def);
    const dark = !!def.dark;
    if (dark) this.makeSprite('entityBig', 2.4, 3.2, 0xff2a1a, 2.5, 0.27, 0.26);
    else this.makeSprite('entityThin', 1.4, 2.8, 0xff3a2a, 2.3, 0.11, 0.24);
    this.state = 'patrol'; this.wait = 0; this.lost = 0; this.lastSeen = null; this.alert = 0; this.cool = 0;
    this.speedNow = 0;
  }

  spawn(px, pz) {
    const c = this.farCell(px, pz, 28, 400, true) || this.farCell(px, pz, 15, 400, false);
    if (!c) return;
    this.place(c.x, c.z); this.show(true); this.active = true;
    this.emit = this.g.audio.emitter('growl', { ref: 2.5, rolloff: 1.5, gain: 0 });
    this.pickWaypoint();
  }

  pickWaypoint() {
    const wps = this.L.waypoints; if (!wps.length) return;
    for (let n = 0; n < 6; n++) { const w = this.rng.pick(wps); if (Math.hypot(w.x - this.x, w.z - this.z) > 12) { this.planTo(w.x, w.z); return; } }
    const w = this.rng.pick(wps); this.planTo(w.x, w.z);
  }

  alertAt(x, z, sec = 25) { this.alert = sec; this.alertPos = { x, z }; if (this.state !== 'chase') { this.state = 'investigate'; this.planTo(x, z); } }

  update(dt, cam, p) {
    if (!this.active) return;
    const L = this.L, d = this.distTo(p.x, p.z);
    const los = L.los(this.x, this.z, p.x, p.z);
    const def = this.def;
    // Wahrnehmung
    let sees = false;
    if (los && d < def.sight) {
      if (def.dark) sees = d < 6.5 || (this.g.player.flashOn && d < def.sight * 0.8 && this.g.player.flashPower() > 0.05);
      else sees = true;
      if (p.crouch && d > 6) sees = sees && d < def.sight * 0.5;
    }
    const hears = d < p.noise && (los || d < p.noise * 0.55);
    this.alert = Math.max(0, this.alert - dt);
    this.cool = Math.max(0, this.cool - dt);

    switch (this.state) {
      case 'patrol':
        this.speedNow = def.patrol;
        if (sees) this.toChase(p);
        else if (hears || (this.alert > 0 && this.alertPos)) { this.state = 'investigate'; const t = hears ? p : this.alertPos; this.planTo(t.x, t.z); this.g.audio.stinger(0.2); }
        else {
          const done = this.follow(dt, this.speedNow);
          if (done) { this.wait += dt; if (this.wait > this.rng.range(1.2, 3.2)) { this.wait = 0; this.pickWaypoint(); } }
        }
        break;
      case 'investigate':
        this.speedNow = def.patrol * 1.6;
        if (sees) { this.toChase(p); break; }
        if (hears) { this.repath -= dt; if (this.repath <= 0) { this.planTo(p.x, p.z); this.repath = 0.5; } }
        if (this.follow(dt, this.speedNow)) { this.wait += dt; if (this.wait > 2.2) { this.wait = 0; this.state = 'patrol'; this.pickWaypoint(); } }
        break;
      case 'chase':
        this.speedNow = def.chase * (this.alert > 0 ? 1.06 : 1);
        if (sees || (los && d < 9)) { this.lost = 0; this.lastSeen = { x: p.x, z: p.z }; } else this.lost += dt;
        this.repath -= dt;
        if (this.repath <= 0) { const t = (this.lost < 1.5 || hears) ? p : this.lastSeen; if (t) this.planTo(t.x, t.z); this.repath = 0.28; }
        this.follow(dt, this.speedNow);
        if (this.lost > 5.5 && !hears) { this.state = 'investigate'; this.wait = 0; this.cool = 4; if (this.lastSeen) this.planTo(this.lastSeen.x, this.lastSeen.z); }
        break;
      default: break;
    }
    this.orient(cam);
    const seen = this.onScreen(cam, 50);
    this.threat = clamp(1 - d / 24, 0, 1) * (this.state === 'chase' ? 1 : 0.6) * (los ? 1 : 0.5);
    if (this.emit) {
      this.emit.setPos(this.x, this.y + 1.4, this.z);
      this.emit.setGain(clamp(1 - d / 45, 0, 1) * (this.state === 'chase' ? 0.8 : 0.35));
    }
    this.eyeMat.opacity = this.state === 'chase' ? 1 : 0.6 + 0.2 * Math.sin(this.g.time * 3);
    this.chasing = this.state === 'chase';
    if (d < 1.0) this.g.kill(this);
    void seen;
  }

  toChase(p) {
    if (this.state !== 'chase') { this.state = 'chase'; this.lost = 0; this.g.audio.scream && this.g.audio.stinger(1.0); this.g.addFear(0.5); }
    this.repath = 0;
  }
}

// ==================================================================== VERFOLGER (Level !)
export class Chaser extends Entity {
  constructor(game, level, world, def) {
    super(game, level, world, def);
    this.makeSprite('entityChaser', 5.2, 5.2, 0xff2010, 2.9, 0.55, 0.5);
    this.s = 0; this.gap = 99;
    this.pi = 0;
  }

  spawn(startS) {
    this.s = startS; this.active = true; this.show(true);
    this.emit = this.g.audio.emitter('wail', { ref: 4, rolloff: 1.0, gain: 0 });
    this.updatePos();
  }

  posAt(s) {
    const P = this.L.pathPts;
    if (s <= 0) return P[0];
    if (s >= this.L.pathLen) return P[P.length - 1];
    let i = Math.min(this.pi, P.length - 2);
    while (i > 0 && P[i].s > s) i--;
    while (i < P.length - 2 && P[i + 1].s < s) i++;
    this.pi = i;
    const a = P[i], b = P[i + 1], t = (s - a.s) / Math.max(0.0001, b.s - a.s);
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) };
  }

  updatePos() { const q = this.posAt(this.s); this.x = q.x; this.z = q.z; this.y = this.L.floorAt(q.x, q.z); this.group.position.set(q.x, this.y, q.z); }

  update(dt, cam, p, playerS) {
    if (!this.active) return;
    this.gap = playerS - this.s;
    const base = this.def.speed || 5.0;
    let sp = base + clamp((this.gap - 18) * 0.22, -1.6, 3.4);
    if (this.gap < 3) sp = Math.max(sp, 5.5);
    this.s += sp * dt;
    this.updatePos();
    this.orient(cam);
    // leichtes Wabern
    this.sprite.scale.set(this.sw * (1 + 0.03 * Math.sin(this.g.time * 9)), this.sh * (1 + 0.04 * Math.sin(this.g.time * 6 + 1)), 1);
    const d = this.distTo(p.x, p.z);
    this.threat = clamp(1 - d / 30, 0, 1);
    if (this.emit) { this.emit.setPos(this.x, 2, this.z); this.emit.setGain(clamp(1 - d / 60, 0, 1) * 0.9); }
    this.g.audio.setChase(clamp(1 - this.gap / 40, 0, 1));
    if (this.s > 1.5 && (this.gap < 1.6 || d < 1.4)) this.g.kill(this);
  }

  reset(startS) { this.s = startS; this.pi = 0; this.updatePos(); }
}

export function makeEntity(game, level, world) {
  const def = level.entity; if (!def) return null;
  switch (def.kind) {
    case 'peek': return new Peek(game, level, world, def);
    case 'stalker': return new Stalker(game, level, world, def);
    case 'hunter': return new Hunter(game, level, world, def);
    case 'chaser': return new Chaser(game, level, world, def);
    default: return null;
  }
}
