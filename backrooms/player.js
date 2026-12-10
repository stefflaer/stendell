// Eingabe + Spielerbewegung (WASD, Maus, Sprint, Ducken, Taschenlampe, Kollision)
import * as THREE from './three.module.min.js';
import { clamp, damp, lerp } from './util.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set(); this.hit = new Set();
    this.dx = 0; this.dy = 0;
    this.sens = 1;
    this.locked = false;
    this.enabled = true;
    addEventListener('keydown', e => {
      if (e.repeat) { if (this.enabled && this.isGameKey(e.code)) e.preventDefault(); return; }
      if (this.enabled && this.isGameKey(e.code)) e.preventDefault();
      this.keys.add(e.code); this.hit.add(e.code);
    });
    addEventListener('keyup', e => { this.keys.delete(e.code); });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', e => {
      if (!this.locked && !this.fakeLock) return;
      const mx = Math.abs(e.movementX) > 300 ? 0 : e.movementX, my = Math.abs(e.movementY) > 300 ? 0 : e.movementY;
      this.dx += mx; this.dy += my;
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; if (this.onLockChange) this.onLockChange(this.locked); });
    document.addEventListener('pointerlockerror', () => { if (this.onLockError) this.onLockError(); });
  }
  isGameKey(c) { return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyQ', 'KeyF', 'KeyC', 'KeyR'].includes(c); }
  down(c) { return this.keys.has(c); }
  pressed(c) { return this.hit.has(c); }
  endFrame() { this.hit.clear(); this.dx = 0; this.dy = 0; }
  lock() { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { }); } catch (e) { } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
}

const RADIUS = 0.3;
const EYE = 1.65, EYE_CROUCH = 1.0;

export class Player {
  constructor(game) {
    this.g = game;
    this.x = 0; this.z = 0; this.yaw = 0; this.pitch = 0;
    this.vx = 0; this.vz = 0;
    this.eye = EYE; this.y = 0;
    this.stamina = 100; this.exhausted = false; this.staminaDelay = 0;
    this.crouch = false; this.sprinting = false; this.moving = false; this.speed = 0;
    this.bob = 0; this.bobAmt = 0; this.stepAcc = 0;
    this.noise = 0;
    this.charge = 100; this.flashOn = false; this.flashLag = new THREE.Vector3(0, 0, -1);
    this.buff = 0; this.inWater = false;
    this.level = null; this.light = null;
    this.landKick = 0; this.sway = 0;
    this.surface = 'carpet';
  }

  attach(level, world) {
    this.level = level;
    if (this.light) { this.light.parent && this.light.parent.remove(this.light); }
    const A = level.ambience;
    this.hasFlash = !!A.flash.start;
    this.drain = A.flash.drain || 0;
    this.light = new THREE.SpotLight(0xfff0d4, 0, 34, 0.46, 0.62, 1.35);
    this.light.target = new THREE.Object3D();
    world.scene.add(this.light); world.scene.add(this.light.target);
    this.lightMat = null;
    this.flashOn = this.hasFlash && (!!A.dark || A.kind === 'pipes');
    this.charge = 100;
  }

  respawn(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw; this.pitch = 0; this.vx = this.vz = 0;
    this.y = this.level.floorAt(x, z); this.eye = EYE; this.crouch = false; this.stamina = 100; this.exhausted = false;
    this.bob = 0; this.stepAcc = 0; this.landKick = 0;
  }

  flashPower() { return this.hasFlash ? (this.charge > 0 ? clamp(this.charge / 14, 0.25, 1) : 0) : 0; }

  // ---------------------------------------------------------------- Kollision
  collide() {
    const L = this.level, R = RADIUS;
    for (let it = 0; it < 3; it++) {
      const ci = Math.floor(this.x / L.CS), cj = Math.floor(this.z / L.CS);
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
        if (!L.solidCell(i, j)) continue;
        this._push(i * L.CS, (i + 1) * L.CS, j * L.CS, (j + 1) * L.CS, R);
      }
      for (const c of L.colliders) {
        if (Math.abs(c.x - this.x) > c.hw + 1 || Math.abs(c.z - this.z) > c.hd + 1) continue;
        this._push(c.x - c.hw, c.x + c.hw, c.z - c.hd, c.z + c.hd, R);
      }
    }
  }

  _push(x0, x1, z0, z1, R) {
    const qx = clamp(this.x, x0, x1), qz = clamp(this.z, z0, z1);
    const dx = this.x - qx, dz = this.z - qz, d2 = dx * dx + dz * dz;
    if (d2 >= R * R) return;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2), k = (R - d) / d; this.x += dx * k; this.z += dz * k;
      // Geschwindigkeit entlang der Wand entfernen
      const nx = dx / d, nz = dz / d, vn = this.vx * nx + this.vz * nz;
      if (vn < 0) { this.vx -= vn * nx; this.vz -= vn * nz; }
    } else {
      // Mittelpunkt im Block: kleinste Überlappung wählen
      const l = this.x - x0, r = x1 - this.x, t = this.z - z0, b = z1 - this.z, m = Math.min(l, r, t, b);
      if (m === l) this.x = x0 - R; else if (m === r) this.x = x1 + R; else if (m === t) this.z = z0 - R; else this.z = z1 + R;
    }
  }

  // ---------------------------------------------------------------- Update
  update(dt, input, canMove) {
    const L = this.level, g = this.g;
    // Blickrichtung
    if (canMove) {
      const sens = 0.0021 * input.sens;
      this.yaw -= input.dx * sens; this.pitch -= input.dy * sens;
      this.pitch = clamp(this.pitch, -1.45, 1.45);
    }
    // Bewegungswunsch
    let fx = 0, fz = 0;
    if (canMove) {
      if (input.down('KeyW') || input.down('ArrowUp')) fz -= 1;
      if (input.down('KeyS') || input.down('ArrowDown')) fz += 1;
      if (input.down('KeyA') || input.down('ArrowLeft')) fx -= 1;
      if (input.down('KeyD') || input.down('ArrowRight')) fx += 1;
    }
    const wish = Math.hypot(fx, fz);
    if (wish > 0) { fx /= wish; fz /= wish; }
    this.moving = wish > 0;
    const wantCrouch = canMove && (input.down('KeyC') || input.down('ControlLeft'));
    this.crouch = wantCrouch;
    const free = !!L.ambience.chase;      // Level !: Dauersprint
    const wantSprint = canMove && (input.down('ShiftLeft') || input.down('ShiftRight')) && wish > 0 && fz <= 0.01 + Math.abs(fx) && !this.crouch;
    if (this.stamina <= 0.5) this.exhausted = true;
    if (this.stamina > 28) this.exhausted = false;
    this.sprinting = wantSprint && (free || !this.exhausted);
    // Ausdauer
    if (this.sprinting && this.moving && !free) { this.stamina = Math.max(0, this.stamina - 17 * dt); this.staminaDelay = 1.0; }
    else { this.staminaDelay = Math.max(0, this.staminaDelay - dt); if (this.staminaDelay <= 0) this.stamina = Math.min(100, this.stamina + (this.buff > 0 ? 26 : 14) * dt); }
    this.buff = Math.max(0, this.buff - dt);
    // Zielgeschwindigkeit
    this.inWater = L.waterAt(this.x, this.z);
    let spd = this.crouch ? 1.55 : this.sprinting ? (free ? 6.4 : 5.5) : 3.1;
    if (fz > 0.3) spd *= 0.82;           // rückwärts
    if (this.inWater) spd *= 0.72;
    if (this.buff > 0) spd *= 1.1;
    if (g.interacting) spd *= 0.0;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const tx = (fx * c + fz * s) * spd, tz = (-fx * s + fz * c) * spd;
    const k = wish > 0 ? 11 : 9;
    this.vx = damp(this.vx, tx, k, dt); this.vz = damp(this.vz, tz, k, dt);
    // Schrittweise bewegen (gegen Durchdringen)
    const steps = Math.max(1, Math.ceil(Math.hypot(this.vx, this.vz) * dt / 0.18));
    const px = this.x, pz = this.z;
    for (let n = 0; n < steps; n++) { this.x += this.vx * dt / steps; this.z += this.vz * dt / steps; this.collide(); }
    this.speed = Math.hypot(this.x - px, this.z - pz) / Math.max(dt, 1e-4);
    // Höhe
    const fy = L.floorAt(this.x, this.z);
    this.y = damp(this.y, fy, 12, dt);
    const targetEye = this.crouch ? EYE_CROUCH : EYE;
    this.eye = damp(this.eye, targetEye, 9, dt);
    // Kopfbewegung + Schritte
    const moveK = clamp(this.speed / 3.1, 0, 1.8);
    this.bobAmt = damp(this.bobAmt, this.moving ? moveK : 0, 8, dt);
    const stride = this.sprinting ? 2.25 : this.crouch ? 1.2 : 1.7;
    this.stepAcc += this.speed * dt;
    this.bob += (this.speed / stride) * Math.PI * dt;
    if (this.stepAcc >= stride && this.speed > 0.6) {
      this.stepAcc -= stride;
      this.surface = L.surfaceAt(this.x, this.z);
      g.audio.footstep(this.surface, this.crouch ? 0.45 : this.sprinting ? 1.25 : 0.8);
    }
    if (this.speed < 0.3) this.stepAcc = Math.min(this.stepAcc, stride * 0.5);
    // Lärm für Gegner
    const base = this.crouch ? (this.moving ? 2.5 : 0) : this.sprinting ? 17 : this.moving ? 7.5 : 0;
    this.noise = damp(this.noise, base + (g.interacting ? 16 : 0) + (this.inWater && this.moving ? 3 : 0), 10, dt);
    this.sway += dt;
    // Taschenlampe
    if (canMove && input.pressed('KeyF') && this.hasFlash) {
      if (this.charge > 0 || g.inv.batteries > 0) { this.flashOn = !this.flashOn; g.audio.click(); }
      else g.audio.denied();
    }
    if (canMove && input.pressed('KeyR')) this.swapBattery(true);
    if (this.flashOn && this.drain > 0) {
      this.charge = Math.max(0, this.charge - this.drain * dt);
      if (this.charge <= 0.01) { if (g.inv.batteries > 0) this.swapBattery(false); else { this.flashOn = false; g.audio.click(); g.toast('Die Batterie ist leer.'); } }
    }
  }

  swapBattery(manual) {
    const g = this.g;
    if (!this.hasFlash || this.drain <= 0) { if (manual) g.toast('Diese Taschenlampe hat unendlich Strom.'); return; }
    if (g.inv.batteries <= 0) { if (manual) { g.audio.denied(); g.toast('Keine Ersatzbatterie.'); } return; }
    if (manual && this.charge > 70) { g.toast('Die Batterie ist noch gut.'); return; }
    g.inv.batteries--; this.charge = 100; g.audio.click(); g.toast('Batterie gewechselt.'); this.flashOn = true; g.updateHud && g.updateHud(true);
  }

  // Kamera + Lampe synchronisieren
  applyCamera(cam, dt, extra) {
    const bobY = Math.sin(this.bob * 2) * 0.045 * this.bobAmt * (this.sprinting ? 1.4 : 1);
    const bobX = Math.sin(this.bob) * 0.03 * this.bobAmt;
    const breathe = Math.sin(this.sway * 1.3) * 0.006;
    const shake = extra.shake || 0;
    cam.position.set(this.x, this.y + this.eye + bobY + breathe - this.landKick, this.z);
    cam.rotation.order = 'YXZ';
    const sx = (Math.random() - 0.5) * shake * 0.03, sy = (Math.random() - 0.5) * shake * 0.03;
    cam.rotation.y = this.yaw + sx + Math.cos(this.bob) * 0.004 * this.bobAmt;
    cam.rotation.x = this.pitch + sy;
    cam.rotation.z = -bobX * 0.35 + (extra.roll || 0);
    // Seitlicher Versatz durch Wackeln
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    cam.position.addScaledVector(r, bobX);
    cam.updateMatrixWorld(true);
    // Lampe
    if (!this.light) return;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    this.flashLag.lerp(fwd, 1 - Math.exp(-13 * dt)).normalize();
    const on = this.flashOn && this.hasFlash && this.charge > 0;
    let power = on ? this.flashPower() : 0;
    if (on && this.charge < 14) power *= Math.random() < 0.25 ? 0.2 : 1;
    this.light.intensity = damp(this.light.intensity, power * (this.level.ambience.dark ? 210 : 120), 40, dt);
    this.light.position.copy(cam.position).addScaledVector(r, 0.18); this.light.position.y -= 0.12;
    this.light.target.position.copy(this.light.position).addScaledVector(this.flashLag, 10);
    this.light.target.updateMatrixWorld(true);
  }
}
