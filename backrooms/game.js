// Spielkern: Ablauf, Level, HUD, Interaktion, Tod, Ende
import * as THREE from './three.module.min.js';
import { clamp, lerp, damp, fmtTime } from './util.js';
import { TexLib } from './textures.js';
import { World } from './world.js';
import { buildLevel, LEVEL_ORDER, NOTES } from './levels.js';
import { AudioEngine } from './audio.js';
import { FX } from './fx.js';
import { Input, Player } from './player.js';
import { makeEntity } from './entities.js';

const $ = id => document.getElementById(id);
const STORE_KEY = 'stendell_backrooms_finish';
const BEST_KEY = 'stendell_backrooms_best';

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.opts = opts;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
    r.setPixelRatio(1); r.setClearColor(0x000000, 1);
    this.fx = new FX(r);
    this.camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 130);
    this.lib = new TexLib(r);
    this.audio = new AudioEngine();
    this.input = new Input(canvas);
    this.input.fakeLock = !!opts.nolock;
    this.player = new Player(this);
    this.state = 'title'; this.prevState = 'play';
    this.inv = { almond: 0, batteries: 0, fuses: 0, valves: 0 };
    this.invStart = { ...this.inv };
    this.stats = { deaths: 0, notes: 0, almond: 0 };
    this.runMs = 0; this.time = 0; this.timeInLevel = 0;
    this.fear = 0; this.fearBeat = 0; this.shake = 0;
    this.levelIdx = 0; this.seeds = {};
    this.world = null; this.L = null; this.entity = null;
    this.interacting = false; this.holdT = 0; this.focus = null;
    this.trans = null; this.dying = null; this.ending = null;
    this.beaconT = 0; this.pidx = 0; this.cp = 0; this.grace = 0;
    this.quality = 'mid'; this.pixelBase = 1; this.renderScale = 1; this.frameAcc = 0; this.frameN = 0; this.adaptCool = 4;
    this.hudCache = {};
    this.readNotes = new Set();
    this.fadeT = 0;            // aktuelles Einblenden
    this.fadeCol = 'black';
    this.showFps = false; this.fpsAcc = 0; this.fpsN = 0;
    this.fovBase = 75;
    this.setQuality('mid');
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden && (this.state === 'play' || this.state === 'reading')) this.pause(); });
    this.input.onLockChange = l => this.onLock(l);
    this.input.onLockError = () => { if (this.state === 'play' || this.resuming) { this.resuming = false; this.pause(); } };
    this.last = performance.now();
  }

  // ================================================================ Setup
  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.pixelBase = q === 'high' ? Math.min(dpr, 2) : q === 'mid' ? Math.min(dpr, 1.25) : Math.min(dpr, 1) * 0.7;
    this.fx.bloomOn = q !== 'low';
    this.renderScale = 1;
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight, pr = this.pixelBase * this.renderScale;
    this.renderer.setSize(Math.max(2, Math.round(w * pr)), Math.max(2, Math.round(h * pr)), false);
    this.fx.resize(w, h, pr);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ================================================================ Level laden
  seedFor(id) { if (!(id in this.seeds)) this.seeds[id] = (Math.random() * 1e9) | 0; return this.seeds[id]; }

  loadLevel(idx, { title = false } = {}) {
    if (this.entity) { this.entity.dispose(); this.entity = null; }
    if (this.world) { this.audio.stopAllEmitters(); this.world.dispose(); }
    this.levelIdx = idx;
    const id = LEVEL_ORDER[idx];
    const L = this.L = buildLevel(id, this.seedFor(id));
    this.world = new World(L, this.lib);
    this.player.attach(L, this.world);
    this.player.respawn(L.spawn.x, L.spawn.z, L.spawn.yaw);
    const A = L.ambience;
    const u = this.fx.u;
    u.uExposure.value = A.exposure * (A.dark ? 1.5 : A.bright ? 1.05 : 1.35);
    this.bloomBase = A.dark ? 0.5 : A.bright ? 0.3 : 0.42;
    u.uBloom.value = this.fx.bloomOn ? this.bloomBase : 0;
    u.uGrade.value.set(...A.grade);
    u.uSat.value = A.bright ? 0.95 : 1.0;
    this.vignBase = A.dark ? 0.62 : 0.5;
    this.timeInLevel = 0; this.pidx = 0; this.cp = 0; this.grace = 0; this.fear = 0;
    this.focus = null; this.holdT = 0; this.interacting = false;
    this.camera.position.set(L.spawn.x, 1.65, L.spawn.z);
    if (title) { this.player.yaw = L.spawn.yaw; this.titleAng = 0; }
  }

  // Ablauf starten (Ambience, Gegner, Karte)
  beginLevel(retry = false) {
    const L = this.L, A = L.ambience, a = this.audio;
    a.setAmbience(A.kind); a.setReverb(A.reverb);
    if (!retry) this.invStart = { ...this.inv, valves: 0 };
    this.inv = { ...this.invStart, valves: 0 };
    if (L.id !== '6' && L.id !== '2') { /* keine Batterien übernehmen */ }
    this.entity = makeEntity(this, L, this.world);
    if (this.entity) {
      const p = this.player;
      if (this.entity.kind === 'hunter' || this.entity.kind === 'stalker') this.entity.spawn(p.x, p.z);
      else if (this.entity.kind === 'chaser') { this.entity.spawn(-26); this.entity.show(false); this.grace = 6; }
    }
    this.state = 'play';
    this.showCard(L);
    this.fadeIn(L.id === '0' && !retry ? 'white' : 'black', 1.4);
    this.showObjective(true);
    if (L.id === '0' && !retry) { a.glitch(0.9, 0.6); setTimeout(() => a.fall(), 100); }
    this.updateHud(true);
  }

  showCard(L) {
    $('lc-title').textContent = L.title; $('lc-name').textContent = L.name; $('lc-class').textContent = L.klass; $('lc-hint').textContent = L.hint;
    const c = $('levelcard'); c.classList.remove('hidden'); void c.offsetWidth; c.classList.add('show');
    clearTimeout(this.cardT);
    this.cardT = setTimeout(() => { c.classList.remove('show'); setTimeout(() => { if (!c.classList.contains('show')) c.classList.add('hidden'); }, 1300); }, 4600);
  }

  fadeIn(col, dur) { this.fadeT = dur; this.fadeDur = dur; this.fadeCol = col; }

  // ================================================================ Start / Pause
  start() {
    this.audio.init(); this.audio.setVolume(this.audio.volume);
    this.input.lock();
    $('title').classList.add('hidden'); $('hud').classList.remove('hidden');
    this.runMs = 0; this.stats = { deaths: 0, notes: 0, almond: 0 }; this.readNotes.clear();
    this.inv = { almond: 0, batteries: 0, fuses: 0, valves: 0 };
    if (this.levelIdx !== 0) this.loadLevel(0);
    this.beginLevel(false);
  }

  onLock(locked) {
    if (this.input.fakeLock) return;
    if (!locked) {
      if (this.state === 'play' || this.state === 'reading') this.pause();
    } else if (this.resuming) {
      this.resuming = false; this.doResume();
    }
  }

  pause() {
    if (this.state === 'paused') return;
    this.prevState = this.state; this.state = 'paused';
    this.audio.pause();
    $('pause').classList.remove('hidden');
  }

  resume() {
    if (this.state !== 'paused') return;
    if (this.input.fakeLock) { this.doResume(); return; }
    this.resuming = true; this.input.lock();
    clearTimeout(this.resumeT);
    this.resumeT = setTimeout(() => { if (this.resuming && !this.input.locked) { this.resuming = false; } }, 1500);
  }

  doResume() {
    $('pause').classList.add('hidden');
    this.audio.unpause();
    this.state = this.prevState === 'reading' ? 'reading' : 'play';
  }

  // ================================================================ Hilfen
  toast(msg) {
    const box = $('toasts'); const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
    box.appendChild(d); while (box.children.length > 4) box.removeChild(box.firstChild);
    setTimeout(() => d.remove(), 3700);
  }

  addFear(v) { this.fear = clamp(this.fear + v, 0, 1); }

  showObjective(force) {
    const o = $('objective'), L = this.L;
    $('obj-level').textContent = L.title + ' · ' + L.name.toUpperCase();
    $('obj-text').textContent = this.objectiveText();
    o.classList.add('show');
    clearTimeout(this.objT);
    if (!force) this.objT = setTimeout(() => o.classList.remove('show'), 5000);
    else this.objT = setTimeout(() => o.classList.remove('show'), 9000);
  }

  objectiveText() {
    const L = this.L, E = L.exit;
    switch (L.id) {
      case '0': return 'Finde den Riss in der Realität. Folge dem Summen.';
      case '1': return this.inv.fuses < L.fusesNeeded ? `Sicherungen sammeln (${this.inv.fuses}/${L.fusesNeeded}).` : (E.locked ? 'Öffne das Rolltor (E).' : 'Das Tor ist offen. Raus hier.');
      case '2': return this.inv.valves < L.valvesNeeded ? `Ventile drehen (${this.inv.valves}/${L.valvesNeeded}) – E halten.` : 'Die Luke ist offen. Flieh.';
      case '37': return 'Finde den Abfluss in der tiefsten Halle.';
      case '6': { const gen = L.items.find(i => i.kind === 'generator'); return gen.active ? 'Zum Aufzug! Schnell!' : this.inv.fuses < L.fusesNeeded ? `Sicherungen sammeln (${this.inv.fuses}/${L.fusesNeeded}).` : 'Starte den Generator (E halten).'; }
      case '!': return 'LAUF.';
      default: return L.objectiveText || '';
    }
  }

  // Ziel für den Leuchtfeuer-Ton
  beaconTarget() {
    const L = this.L, p = this.player, E = L.exit;
    const nearest = kind => {
      let best = null, bd = 1e9;
      for (const it of L.items) { if (it.kind !== kind || it.taken || it.done) continue; const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < bd) { bd = d; best = it; } }
      return best;
    };
    switch (L.id) {
      case '1': if (this.inv.fuses < L.fusesNeeded) return nearest('fuse') || E; return E;
      case '2': if (this.inv.valves < L.valvesNeeded) return nearest('valve') || E; return E;
      case '6': { const gen = L.items.find(i => i.kind === 'generator'); if (gen.active) return E; if (this.inv.fuses < L.fusesNeeded) return nearest('fuse') || gen; return gen; }
      case '!': return null;
      default: return E;
    }
  }

  // ================================================================ Interaktion
  findFocus() {
    const L = this.L, p = this.player, cam = this.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const eye = cam.position;
    let best = null, bs = -1e9;
    const cand = (x, y, z, reach, o) => {
      const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, d = Math.hypot(dx, dy, dz);
      if (d > reach) return;
      const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / Math.max(d, 1e-4);
      if (dot < (d < 1.2 ? 0.35 : 0.82)) return;
      const s = dot - d * 0.12;
      if (s > bs) { bs = s; best = o; }
    };
    for (const it of L.items) {
      if (it.taken) continue;
      const fy = L.floorAt(it.x, it.z);
      if (it.kind === 'valve') { if (!it.done) cand(it.x, fy + 1.0, it.z, 3.1, { type: 'valve', it }); }
      else if (it.kind === 'generator') cand(it.x, fy + 0.9, it.z, 3.3, { type: 'generator', it });
      else cand(it.x, fy + 0.6, it.z, 2.6, { type: 'item', it });
    }
    const E = L.exit;
    if (E && E.locked && ['rollDoor', 'hatch', 'elevator'].includes(E.kind)) {
      if (Math.hypot(E.px - p.x, E.pz - p.z) < 3.4) cand(E.px, L.floorAt(E.px, E.pz) + 1.4, E.pz, 4.2, { type: 'exit' });
    }
    return best;
  }

  promptFor(f) {
    const L = this.L;
    if (!f) return null;
    if (f.type === 'item') {
      const k = f.it.kind;
      const names = { almond: 'Mandelwasser aufheben', battery: 'Batterie aufheben', fuse: 'Sicherung aufheben', note: 'Notiz lesen' };
      return { key: 'E', text: names[k] || 'Aufheben' };
    }
    if (f.type === 'valve') return { key: 'E', text: 'Ventil drehen (halten)', hold: true };
    if (f.type === 'generator') {
      if (f.it.active) return { text: 'Der Generator läuft.' };
      if (this.inv.fuses < L.fusesNeeded) return { text: `Generator – Sicherungen fehlen (${this.inv.fuses}/${L.fusesNeeded})` };
      return { key: 'E', text: 'Generator starten (halten)', hold: true };
    }
    if (f.type === 'exit') {
      const E = L.exit;
      if (E.kind === 'rollDoor') return this.inv.fuses >= L.fusesNeeded ? { key: 'E', text: 'Sicherungen einsetzen – Rolltor öffnen' } : { text: `Rolltor verriegelt – Sicherungen (${this.inv.fuses}/${L.fusesNeeded})` };
      if (E.kind === 'hatch') return { text: `Luke verriegelt – Ventile (${this.inv.valves}/${L.valvesNeeded})` };
      if (E.kind === 'elevator') return { text: 'Aufzug ohne Strom – der Generator fehlt.' };
    }
    return null;
  }

  interact(f, dt, held, pressed) {
    const L = this.L, a = this.audio, w = this.world;
    if (!f) { this.holdT = 0; return; }
    switch (f.type) {
      case 'item': {
        if (!pressed) return;
        const it = f.it;
        if (it.kind === 'note') { this.openNote(it); return; }
        if (it.kind === 'almond') { this.inv.almond++; this.toast('Mandelwasser aufgenommen. (Q zum Trinken)'); }
        else if (it.kind === 'battery') { this.inv.batteries++; this.toast('Batterie aufgenommen. (R zum Wechseln)'); }
        else if (it.kind === 'fuse') { this.inv.fuses++; this.toast(`Sicherung ${this.inv.fuses}/${L.fusesNeeded}`); this.showObjective(false); }
        w.removeItem(it); a.pickup(); this.updateHud(true);
        break;
      }
      case 'valve': {
        const it = f.it;
        if (held) {
          this.interacting = true;
          it.progress = (it.progress || 0) + dt / 2.4; it.spin = (it.spin || 0) + dt * 5;
          this.vt = (this.vt || 0) - dt; if (this.vt <= 0) { a.valveTurn(); this.vt = 0.4; }
          if (it.progress >= 1) {
            it.done = true; this.inv.valves++; a.valveDone(); this.interacting = false;
            this.toast(`Ventil geöffnet ${this.inv.valves}/${L.valvesNeeded}`);
            if (this.entity && this.entity.alertAt) this.entity.alertAt(it.x, it.z, 18);
            if (this.inv.valves >= L.valvesNeeded) {
              L.exit.locked = false; w.setExitOpen(true); setTimeout(() => a.shutter(2.2), 600);
              this.toast('Die Luke ist offen.'); this.addFear(0.2);
            }
            this.showObjective(false); this.updateHud(true);
          }
        }
        break;
      }
      case 'generator': {
        const it = f.it;
        if (it.active || this.inv.fuses < L.fusesNeeded) return;
        if (held) {
          this.interacting = true; this.holdT += dt / 1.8;
          this.vt = (this.vt || 0) - dt; if (this.vt <= 0) { a.valveTurn(); this.vt = 0.4; }
          if (this.holdT >= 1) {
            this.holdT = 0; this.interacting = false; it.active = true;
            a.generatorStart(); w.setAlarm(true); a.alarm(14);
            L.exit.locked = false; w.setExitOpen(true); setTimeout(() => a.shutter(1.6), 900);
            this.toast('Der Generator läuft. Es hat dich gehört. Zum Aufzug!');
            if (this.entity && this.entity.alertAt) this.entity.alertAt(it.x, it.z, 60);
            this.addFear(0.5); this.shake = 0.6;
            this.showObjective(false); this.updateHud(true);
          }
        }
        break;
      }
      case 'exit': {
        if (!pressed) return;
        const E = L.exit;
        if (E.kind === 'rollDoor' && this.inv.fuses >= L.fusesNeeded) {
          this.inv.fuses -= L.fusesNeeded; E.locked = false; w.setExitOpen(true); a.click(); a.shutter(2.6);
          this.toast('Das Rolltor öffnet sich.'); this.showObjective(false); this.updateHud(true);
        } else a.denied();
        break;
      }
      default: break;
    }
  }

  // ================================================================ Notizen
  openNote(it) {
    const [title, text] = NOTES[it.noteId] || ['???', '...'];
    $('note-title').textContent = title; $('note-text').textContent = text;
    $('note').classList.remove('hidden');
    this.audio.paper();
    this.world.removeItem(it);
    if (!this.readNotes.has(it.noteId)) { this.readNotes.add(it.noteId); this.stats.notes++; }
    this.state = 'reading';
  }
  closeNote() { $('note').classList.add('hidden'); this.state = 'play'; this.audio.click(); }

  // ================================================================ Tod
  kill(ent) {
    if (this.state !== 'play') return;
    this.state = 'dead'; this.stats.deaths++;
    this.dying = { t: 0, ent };
    ent.show(true);
    this.audio.scream(); this.shake = 1.2;
    this.audio.setChase && this.audio.setChase(0);
    $('prompt').classList.remove('show'); $('holdbar').classList.remove('show');
  }

  retry() {
    $('death').classList.add('hidden');
    this.dying = null;
    if (this.L.id === '!') { this.respawnChase(); return; }
    this.loadLevel(this.levelIdx);
    this.beginLevel(true);
  }

  respawnChase() {
    const L = this.L, p = this.player, cp = L.checkpoints[this.cp];
    p.respawn(cp.x, cp.z, 0);
    const n = Math.min(cp.n + 3, L.pathPts.length - 1), q = L.pathPts[Math.max(0, cp.n - 1)], nx = L.pathPts[n];
    p.yaw = Math.atan2(-(nx.x - q.x), -(nx.z - q.z));
    this.pidx = cp.n;
    this.entity.reset(cp.s - 34);
    this.entity.show(false); this.grace = 3;
    this.state = 'play'; this.fear = 0; this.shake = 0;
    this.audio.stopAllEmitters();
    this.entity.emit = this.audio.emitter('wail', { ref: 4, rolloff: 1.0, gain: 0 });
    this.fadeIn('black', 1.0); this.showObjective(true);
  }

  // ================================================================ Level-Ende
  completeLevel() {
    if (this.state !== 'play') return;
    const L = this.L, kind = L.exit.kind;
    this.state = 'transition';
    this.audio.stopAllEmitters();
    $('prompt').classList.remove('show'); $('holdbar').classList.remove('show');
    const last = this.levelIdx >= LEVEL_ORDER.length - 1;
    const dur = last ? 4.8 : kind === 'rift' ? 2.4 : 1.8;
    this.trans = { t: 0, dur, kind, last };
    if (kind === 'rift') { this.audio.glitch(1.6, 1); setTimeout(() => this.audio.fall(), 700); }
    else if (kind === 'drain') { this.audio.fall(); }
    else if (last) { this.audio.glitch(4.2, 1.3); setTimeout(() => this.audio.fall(), 1500); }
    else { this.audio.click(); }
    if (last) this.beginEnding();
  }

  advance() {
    const next = this.levelIdx + 1;
    this.loadLevel(next);
    this.beginLevel(false);
    this.trans = null;
  }

  beginEnding() {
    const ms = this.runMs;
    const res = { ms, deaths: this.stats.deaths, notes: this.stats.notes, at: Date.now() };
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(res));
      const best = parseFloat(localStorage.getItem(BEST_KEY) || '0');
      res.best = (!best || ms < best) ? ms : best; res.record = !best || ms < best;
      localStorage.setItem(BEST_KEY, String(res.best));
      sessionStorage.setItem(STORE_KEY, JSON.stringify(res));
    } catch (e) { /* Speicher gesperrt – Zeit geht über die URL */ }
    this.finalMs = ms;
    this.ending = { t: 0, texts: false };
  }

  // ================================================================ Schleife
  frame(now) {
    const dt = Math.min(0.05, Math.max(0.0005, (now - this.last) / 1000)); this.last = now;
    try { this.step(dt); } catch (e) { console.error(e); }
    this.render();
    // Anpassung der Auflösung
    this.frameAcc += dt; this.frameN++;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      if (this.showFps) { $('fps').textContent = Math.round(this.fpsN / this.fpsAcc) + ' FPS · ' + Math.round(this.renderScale * 100) + '%'; }
      this.fpsAcc = 0; this.fpsN = 0;
    }
    this.adaptCool -= dt;
    if (this.frameN >= 60 && this.state === 'play') {
      const avg = this.frameAcc / this.frameN; this.frameAcc = 0; this.frameN = 0;
      if (this.adaptCool <= 0) {
        if (avg > 0.03 && this.renderScale > 0.55) { this.renderScale = Math.max(0.55, this.renderScale * 0.85); this.resize(); this.adaptCool = 3; }
        else if (avg < 0.0185 && this.renderScale < 1) { this.renderScale = Math.min(1, this.renderScale * 1.08); this.resize(); this.adaptCool = 6; }
      }
    } else if (this.frameN >= 60) { this.frameAcc = 0; this.frameN = 0; }
  }

  step(dt) {
    const st = this.state, L = this.L, p = this.player, cam = this.camera, inp = this.input, w = this.world;
    if (!L) return;
    this.time += dt;
    const u = this.fx.u;
    if (st === 'title') {
      this.titleAng = (this.titleAng || 0) + dt * 0.09;
      p.yaw = L.spawn.yaw + Math.sin(this.titleAng) * 0.9; p.pitch = 0.04;
      p.bobAmt = 0; p.sway += dt;
      p.applyCamera(cam, dt, {});
      w.update(dt, this.time, cam.position.x, cam.position.y, cam.position.z);
      this.audio.setListener(cam.position.x, cam.position.y, cam.position.z, p.yaw);
      u.uGlitch.value = Math.random() < 0.01 ? 0.5 : 0; u.uFade.value = 0.1; u.uVignette.value = 0.7; u.uScan.value = 0.4; u.uAberr.value = 0.1;
      inp.endFrame();
      return;
    }
    if (st !== 'paused' && st !== 'reading' && st !== 'title') this.runMs += dt * 1000 * (st === 'dead' || st === 'transition' ? 1 : 1);
    if (st === 'play') this.timeInLevel += dt;

    // ---------- Eingabe-Aktionen
    if (st === 'play') {
      if (inp.pressed('KeyQ') && this.inv.almond > 0) {
        this.inv.almond--; p.stamina = 100; p.buff = 25; this.fear *= 0.35; this.stats.almond++; this.audio.drink(); this.toast('Mandelwasser: Du fühlst dich ruhiger.'); this.updateHud(true);
      } else if (inp.pressed('KeyQ')) { this.audio.denied(); this.toast('Kein Mandelwasser dabei.'); }
      if (inp.pressed('Tab')) this.showObjective(false);
    }
    if (st === 'reading') {
      if (inp.pressed('KeyE') || inp.pressed('Space') || inp.pressed('Enter')) this.closeNote();
    }

    // ---------- Spieler
    this.interacting = false;
    const canMove = st === 'play' && this.grace >= 0 || st === 'play';
    if (st === 'play' || st === 'transition' || st === 'dead') {
      if (st === 'play') {
        this.focus = this.findFocus();
        const pr = this.promptFor(this.focus);
        this.interact(this.focus, dt, inp.down('KeyE'), inp.pressed('KeyE'));
        if (this.focus && this.focus.type === 'valve') { /* Fortschritt anzeigen */ }
        this.showPrompt(pr);
        // Halte-Fortschritt
        let hp = 0;
        if (this.focus && this.focus.type === 'valve') hp = this.focus.it.progress || 0;
        else if (this.focus && this.focus.type === 'generator') hp = this.holdT;
        if (!(this.focus && inp.down('KeyE'))) {
          if (this.focus && this.focus.type === 'valve' && !this.focus.it.done) this.focus.it.progress = Math.max(0, (this.focus.it.progress || 0) - dt * 0.35);
          this.holdT = Math.max(0, this.holdT - dt * 1.5);
        }
        $('holdbar').classList.toggle('show', hp > 0.01);
        $('holdbar').firstElementChild.style.width = Math.round(clamp(hp, 0, 1) * 100) + '%';
      }
      p.update(dt, inp, st === 'play');
    }

    // ---------- Level-Logik
    if (st === 'play') this.levelLogic(dt);

    // ---------- Gegner
    const ent = this.entity;
    let threat = 0;
    if (ent && (st === 'play' || st === 'dead')) {
      if (st === 'play') {
        if (ent.kind === 'chaser') {
          if (this.grace > 0) { this.grace -= dt; if (this.grace <= 0) { this.audio.stinger(1.0); this.shake = 0.5; this.toast('Es kommt.'); } }
          else {
            const ps = this.playerS();
            ent.update(dt, cam, p, ps);
            ent.show(ent.s > 2);
          }
        } else ent.update(dt, cam, p);
        threat = ent.threat || 0;
      }
    }
    if (ent && st === 'dead') this.updateDeath(dt);

    // ---------- Angst
    if (st === 'play') {
      this.fear = Math.max(this.fear - dt * 0.09, threat * 0.9);
      this.fearBeat -= dt;
      if (this.fear > 0.22 && this.fearBeat <= 0) { this.audio.heartbeat(0.35 + this.fear * 0.7); this.fearBeat = lerp(1.2, 0.42, this.fear); }
      if (p.stamina < 20 && p.sprinting) { this.breathT = (this.breathT || 0) - dt; if (this.breathT <= 0) { this.audio.breath(); this.breathT = 1.3; } }
    }
    this.shake = Math.max(0, this.shake - dt * 1.2);

    // ---------- Welt, Kamera, Ton
    const extraShake = this.shake + (this.fear > 0.7 ? (this.fear - 0.7) * 0.8 : 0);
    if (st !== 'dead') p.applyCamera(cam, dt, { shake: extraShake });
    else this.deathCamera(dt);
    const sprintFov = p.sprinting && p.moving ? 6 : 0;
    const fovT = this.fovBase + sprintFov + this.fear * 3 - (p.crouch ? 3 : 0);
    cam.fov = damp(cam.fov, fovT, 6, dt); cam.updateProjectionMatrix();
    if (st !== 'paused') {
      w.update(dt, this.time, cam.position.x, cam.position.y, cam.position.z);
      this.audio.setListener(cam.position.x, cam.position.y, cam.position.z, p.yaw);
    }
    this.updateBeacon(dt);

    // ---------- Übergänge & Ende
    this.updateFx(dt, extraShake);
    this.updateTransitions(dt);
    this.updateHud(false);
    inp.endFrame();
  }

  levelLogic(dt) {
    const L = this.L, p = this.player, E = L.exit;
    // Ausgang erreicht?
    if (E && !E.locked && this.world.exitOpen > 0.8) {
      const d = Math.hypot(E.px - p.x, E.pz - p.z);
      const lim = E.kind === 'drain' ? 1.2 : E.kind === 'rift' ? 1.25 : 1.35;
      if (d < lim) { this.completeLevel(); return; }
    }
    if (L.id === '!') this.chaseLogic();
    // Taschenlampen-Warnung
    if (p.hasFlash && p.drain > 0 && p.flashOn && p.charge < 15 && !this._lowWarn) { this._lowWarn = true; this.toast('Batterie fast leer.'); }
    if (p.charge > 30) this._lowWarn = false;
  }

  playerS() {
    const L = this.L, P = L.pathPts, p = this.player;
    let best = this.pidx, bd = 1e9;
    for (let i = Math.max(0, this.pidx - 3); i <= Math.min(P.length - 1, this.pidx + 14); i++) {
      const d = (P[i].x - p.x) ** 2 + (P[i].z - p.z) ** 2; if (d < bd) { bd = d; best = i; }
    }
    this.pidx = best;
    const a = P[best], b = P[Math.min(best + 1, P.length - 1)];
    const sx = b.x - a.x, sz = b.z - a.z, len2 = sx * sx + sz * sz || 1;
    const t = clamp(((p.x - a.x) * sx + (p.z - a.z) * sz) / len2, 0, 1);
    return a.s + t * Math.sqrt(len2);
  }

  chaseLogic() {
    const L = this.L;
    for (let k = L.checkpoints.length - 1; k > this.cp; k--) {
      if (this.pidx >= L.checkpoints[k].n + 2) { this.cp = k; this.toast('Kontrollpunkt'); this.audio.pickup(); break; }
    }
  }

  updateBeacon(dt) {
    this.beaconT -= dt; if (this.beaconT > 0) return; this.beaconT = 0.2;
    if (this.state !== 'play' && this.state !== 'transition') return;
    const L = this.L, p = this.player, t = this.beaconTarget();
    if (!t) { this.audio.setBeacon(0); return; }
    const d = Math.hypot((t.px !== undefined ? t.px : t.x) - p.x, (t.pz !== undefined ? t.pz : t.z) - p.z);
    const range = Math.max(45, L.W * L.CS * 0.5);
    this.audio.setBeacon(clamp(1 - d / range, 0, 1));
  }

  showPrompt(pr) {
    const el = $('prompt'), c = $('cross');
    if (!pr) { el.classList.remove('show'); c.classList.remove('hot'); this._pr = null; return; }
    const key = (pr.key || '') + '|' + pr.text;
    if (key !== this._pr) { el.innerHTML = (pr.key ? `<kbd>${pr.key}</kbd>` : '') + pr.text; this._pr = key; }
    el.classList.add('show'); c.classList.toggle('hot', !!pr.key);
  }

  // ---------- Tod-Sequenz
  updateDeath(dt) {
    const d = this.dying; if (!d) return;
    d.t += dt;
    const cam = this.camera, ent = d.ent;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
    const dist = lerp(2.6, 0.95, Math.min(1, d.t / 0.25));
    ent.x = cam.position.x + f.x * dist; ent.z = cam.position.z + f.z * dist;
    ent.group.position.set(ent.x, this.player.y, ent.z);
    ent.orient(cam);
    if (ent.eyeMat) ent.eyeMat.opacity = 1;
    ent.sprite.material.opacity = 1;
    if (d.t > 1.7 && !d.shown) {
      d.shown = true;
      $('death').classList.remove('hidden');
      $('death-sub').textContent = this.L.id === '!' ? 'Du startest am letzten Kontrollpunkt.' : 'Du wachst am Anfang des Levels wieder auf.';
      this.input.unlock && 0;
    }
  }

  deathCamera(dt) {
    const d = this.dying, cam = this.camera, p = this.player;
    if (!d) return;
    // Kopf zucken lassen, Blick auf den Gegner
    const ent = d.ent, want = Math.atan2(-(ent.x - p.x), -(ent.z - p.z));
    let dy = want - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    p.yaw += dy * Math.min(1, dt * 14); p.pitch = damp(p.pitch, 0.15, 8, dt);
    p.applyCamera(cam, dt, { shake: 1.2 });
  }

  // ---------- Effekte
  updateFx(dt, extraShake) {
    const u = this.fx.u, p = this.player, st = this.state;
    let glitch = 0, fade = 0, flash = 0, fcol = [1, 1, 1];
    const fear = this.fear;
    // Einblenden
    if (this.fadeT > 0) {
      this.fadeT -= dt; const k = clamp(this.fadeT / this.fadeDur, 0, 1);
      if (this.fadeCol === 'white') { flash = k; fcol = [1, 1, 1]; glitch = k * 0.7; } else fade = k;
    }
    // Tod
    if (st === 'dead' && this.dying) {
      const t = this.dying.t;
      flash = t < 0.18 ? 0.8 * (1 - t / 0.18) : 0; fcol = [1, 0.05, 0.02];
      glitch = Math.max(glitch, t < 0.8 ? 0.35 : 0);
      fade = clamp((t - 1.0) / 0.7, 0, 1) * 0.92;
    }
    // Übergang
    if (st === 'transition' && this.trans) {
      const T = this.trans, k = clamp(T.t / T.dur, 0, 1);
      if (T.last) { glitch = clamp(k * 1.6, 0, 1); flash = k > 0.82 ? (k - 0.82) / 0.18 * 0.95 : 0; fcol = [0.85, 1, 0.9]; if (k > 0.55) fade = (k - 0.55) / 0.45 * 0.2; }
      else if (T.kind === 'rift') { glitch = clamp(k * 1.5, 0, 1); flash = k > 0.7 ? (k - 0.7) / 0.3 : 0; fcol = [0.8, 0.9, 1]; }
      else if (T.kind === 'drain') { flash = clamp(k * 1.3 - 0.1, 0, 1); fcol = [0.55, 0.9, 1]; }
      else fade = clamp(k * 1.2, 0, 1);
    }
    u.uGlitch.value = glitch; u.uFade.value = fade; u.uFlash.value = flash; u.uFlashColor.value.set(...fcol);
    u.uAberr.value = fear * 0.9 + (p.sprinting && p.moving ? 0.1 : 0);
    u.uVignette.value = this.vignBase + fear * 0.35 + (p.stamina < 25 ? (25 - p.stamina) / 25 * 0.3 : 0);
    u.uGrain.value = 0.055 + fear * 0.07;
    u.uScan.value = glitch > 0 ? 0.8 : (this.L.ambience.chase ? 0.0 : 0.0);
    u.uShake.value = extraShake * 0.7;
    u.uBloom.value = this.fx.bloomOn ? this.bloomBase * (1 + fear * 0.4) : 0;
  }

  updateTransitions(dt) {
    if (this.state === 'transition' && this.trans) {
      this.trans.t += dt;
      const T = this.trans;
      if (T.last) {
        if (!this.ending.texts && T.t > 2.4) { this.ending.texts = true; this.endingTexts(); }
        if (T.t >= T.dur) this.finishEnding();
      } else if (T.t >= T.dur) this.advance();
    }
    if (this.state === 'dead' && this.dying && this.dying.shown && (this.input.pressed('Enter') || this.input.pressed('Space'))) this.retry();
  }

  endingTexts() {
    const g = $('glitchout'), t = $('glitch-text');
    g.classList.remove('hidden'); g.style.background = 'rgba(0,0,0,0)';
    const lines = ['> VERBINDUNG ZU LEVEL 0 ... ABGEBROCHEN', '> NOCLIP.EXE BEENDET', '> RÜCKKEHR ZUR KONSOLE ...'];
    let i = 0; t.textContent = '';
    const tick = () => {
      if (i >= lines.length) return;
      const s = lines[i++];
      t.textContent += (t.textContent ? '\n' : '') + s.split('').map(c => Math.random() < 0.06 ? '▓▒░█'[(Math.random() * 4) | 0] : c).join('');
      setTimeout(tick, 330);
    };
    tick();
  }

  finishEnding() {
    this.state = 'ending';
    const g = $('glitchout'); g.style.background = '#000'; g.classList.remove('hidden');
    this.audio.stopAmbience(0.3);
    const ms = Math.round(this.finalMs);
    setTimeout(() => { location.href = 'index.html?zeit=' + ms + '&tode=' + this.stats.deaths + '#konsole'; }, 900);
  }

  // ---------- HUD
  updateHud(force) {
    const c = this.hudCache, p = this.player, L = this.L;
    const set = (id, v, key = id) => { if (c[key] !== v) { c[key] = v; $(id).textContent = v; } };
    const toggle = (id, on) => { const k = id + '#'; if (c[k] !== on) { c[k] = on; $(id).classList.toggle('hidden', !on); } };
    set('timer', fmtTime(this.runMs));
    const sp = Math.round(p.stamina);
    if (c.stam !== sp) { c.stam = sp; const b = $('b-stam'); b.style.width = sp + '%'; b.classList.toggle('low', p.exhausted); }
    toggle('i-flash', p.hasFlash);
    set('i-charge', p.drain > 0 ? Math.round(p.charge) + '%' + (p.flashOn ? '' : ' aus') : (p.flashOn ? 'an' : 'aus'));
    $('i-flash').classList.toggle('warn', p.drain > 0 && p.charge < 20);
    toggle('i-bat', p.hasFlash && p.drain > 0);
    set('i-bat-n', String(this.inv.batteries));
    toggle('i-water', this.inv.almond > 0);
    set('i-water-n', String(this.inv.almond));
    toggle('i-fuse', !!L.fusesNeeded);
    set('i-fuse-n', this.inv.fuses + '/' + (L.fusesNeeded || 0));
    toggle('i-valve', !!L.valvesNeeded);
    set('i-valve-n', this.inv.valves + '/' + (L.valvesNeeded || 0));
  }

  // ---------- Rendern
  render() {
    if (!this.world) return;
    this.fx.render(this.world.scene, this.camera, this.time);
  }
}
