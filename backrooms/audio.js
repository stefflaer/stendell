// Komplett synthetischer Sound (WebAudio): Ambience, Schritte, Effekte, 3D-Quellen
import { clamp } from './util.js';

const rand = (a, b) => a + Math.random() * (b - a);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volume = 0.8;
    this.muted = false;
    this.paused = false;
    this.timers = new Set();
    this.amb = null;           // aktuelle Ambience {gain, nodes, stopTimers}
    this.emitters = new Set();
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.knee.value = 18; this.comp.ratio.value = 5;
    this.comp.attack.value = 0.004; this.comp.release.value = 0.22;
    this.master.connect(this.comp); this.comp.connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.8, 2.6);
    this.revSend = ctx.createGain(); this.revSend.gain.value = 0.22;
    this.revSend.connect(this.reverb); this.reverb.connect(this.master);

    this.sfx = ctx.createGain(); this.sfx.gain.value = 1;
    this.sfx.connect(this.master); this.sfx.connect(this.revSend);
    this.dry = ctx.createGain(); this.dry.connect(this.master);   // ohne Hall

    this.white = this._noise('white', 3);
    this.brown = this._noise('brown', 4);
    this.pink = this._noise('pink', 4);
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  pause() { this.paused = true; if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  unpause() { this.paused = false; this.resume(); }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.03);
  }
  setMuted(m) { this.muted = m; this.setVolume(this.volume); }
  setReverb(v) { if (this.revSend) this.revSend.gain.setTargetAtTime(v, this.ctx.currentTime, 0.3); }

  // ------------------------------------------------------------ Grundbausteine
  _noise(kind, sec) {
    const ctx = this.ctx, len = ctx.sampleRate * sec;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    if (kind === 'white') { for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
    else if (kind === 'brown') { let l = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } }
    else { let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; } }
    return buf;
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _loopNoise(buf, type, freq, q, gain, dest) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    src.loopStart = 0; src.loopEnd = buf.duration;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(ctx.currentTime, Math.random() * (buf.duration - 0.1));
    return { src, f, g };
  }

  _osc(type, freq, gain, dest, detune = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    const g = ctx.createGain(); g.gain.value = gain;
    o.connect(g); g.connect(dest); o.start();
    return { o, g };
  }

  _lfo(param, rate, depth, type = 'sine') {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = rate;
    const g = ctx.createGain(); g.gain.value = depth;
    o.connect(g); g.connect(param); o.start();
    return { o, g };
  }

  burst({ t, buf, type = 'bandpass', freq = 1000, q = 1, dur = 0.1, gain = 0.2, a = 0.004, dest, rate = 1, pan = 0, sweepTo = null }) {
    if (!this.ready) return;
    const ctx = this.ctx; t = t ?? ctx.currentTime;
    buf = buf || this.white; dest = dest || this.sfx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
    src.connect(f); f.connect(g);
    let out = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(dest);
    src.start(t, Math.random() * (buf.duration - dur - 0.2));
    src.stop(t + a + dur + 0.05);
  }

  tone({ t, type = 'sine', freq = 440, freq2 = null, dur = 0.3, gain = 0.15, a = 0.005, dest, lp = 0, pan = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx; t = t ?? ctx.currentTime; dest = dest || this.sfx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (freq2) o.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
    let node = o; o.connect(g); node = g;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; g.connect(f); node = f; }
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); node = p; }
    node.connect(dest);
    o.start(t); o.stop(t + a + dur + 0.05);
  }

  _later(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); if (!this.paused) fn(); }, ms);
    this.timers.add(id);
    return id;
  }

  _loopRandom(fn, minMs, maxMs, group) {
    const step = () => {
      if (!group.active) return;
      const id = setTimeout(() => { group.timers.delete(id); if (group.active) { if (!this.paused) fn(); step(); } }, rand(minMs, maxMs));
      group.timers.add(id);
    };
    step();
  }

  // ------------------------------------------------------------ Ambience
  stopAmbience(fade = 1.2) {
    const a = this.amb; if (!a || !this.ctx) return;
    a.active = false;
    a.timers.forEach(clearTimeout); a.timers.clear();
    const t = this.ctx.currentTime;
    a.gain.gain.cancelScheduledValues(t); a.gain.gain.setTargetAtTime(0, t, fade / 4);
    setTimeout(() => { a.nodes.forEach(n => { try { n.stop && n.stop(); } catch (e) { } try { n.disconnect(); } catch (e) { } }); try { a.gain.disconnect(); } catch (e) { } }, fade * 1000 + 300);
    this.amb = null;
  }

  setAmbience(kind) {
    if (!this.ready) return;
    this.stopAmbience(0.8);
    const ctx = this.ctx;
    const gain = ctx.createGain(); gain.gain.value = 0;
    gain.connect(this.master); gain.connect(this.revSend);
    gain.gain.setTargetAtTime(1, ctx.currentTime, 0.6);
    const nodes = [];
    const group = { gain, nodes, active: true, timers: new Set(), kind, beacon: null, fear: null };
    this.amb = group;
    const add = (...xs) => xs.forEach(x => { if (x) nodes.push(x.src || x.o || x); });
    const hum = (base, amount) => {
      const hg = ctx.createGain(); hg.gain.value = amount; hg.connect(gain);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.connect(hg);
      const a = this._osc('sawtooth', base, 0.5, lp); const b = this._osc('sawtooth', base * 1.004, 0.35, lp); const c = this._osc('sine', base * 2, 0.4, hg);
      const d = this._osc('sine', base * 3, 0.18, hg);
      const am = ctx.createGain(); am.gain.value = 0.6; am.connect(hg.gain);
      this._lfo(hg.gain, 0.31, amount * 0.12);
      const buzz = this._loopNoise(this.white, 'bandpass', 2900, 7, amount * 0.10, gain);
      const whine = this._osc('sine', 5200, amount * 0.025, gain);
      add(a, b, c, d, buzz, whine);
      return hg;
    };

    switch (kind) {
      case 'fluorescent': {
        group.humGain = hum(100, 0.07);
        add(this._loopNoise(this.brown, 'lowpass', 170, 0.5, 0.2, gain));
        add(this._loopNoise(this.pink, 'bandpass', 600, 0.4, 0.015, gain));
        this._beacon(group, 58, 0.22);
        break;
      }
      case 'industrial': {
        group.humGain = hum(100, 0.035);
        add(this._osc('sine', 41, 0.10, gain));
        add(this._loopNoise(this.brown, 'lowpass', 140, 0.6, 0.28, gain));
        const fan = this._loopNoise(this.pink, 'bandpass', 380, 0.7, 0.05, gain); add(fan);
        this._lfo(fan.g.gain, 0.17, 0.03);
        this._loopRandom(() => this._clang(rand(-0.8, 0.8), rand(0.04, 0.12)), 6000, 15000, group);
        this._loopRandom(() => this.burst({ buf: this.brown, type: 'lowpass', freq: 90, dur: 0.6, gain: 0.5, a: 0.02 }), 9000, 22000, group);
        this._beacon(group, 48, 0.18);
        break;
      }
      case 'pipes': {
        const hiss = this._loopNoise(this.white, 'bandpass', 4800, 0.5, 0.035, gain); add(hiss);
        this._lfo(hiss.g.gain, 0.23, 0.015);
        add(this._osc('sine', 54, 0.09, gain));
        add(this._loopNoise(this.brown, 'lowpass', 120, 0.6, 0.3, gain));
        add(this._osc('sawtooth', 50, 0.012, gain));
        this._loopRandom(() => this._creak(), 7000, 16000, group);
        this._loopRandom(() => this._clang(rand(-0.9, 0.9), rand(0.05, 0.14)), 5000, 12000, group);
        this._loopRandom(() => this.burst({ type: 'bandpass', freq: 3000, q: 0.8, dur: 0.9, gain: 0.07, a: 0.05, pan: rand(-1, 1) }), 3000, 8000, group);
        this._beacon(group, 62, 0.2);
        break;
      }
      case 'pool': {
        const pad = ctx.createBiquadFilter(); pad.type = 'lowpass'; pad.frequency.value = 900; pad.Q.value = 0.5;
        const pg = ctx.createGain(); pg.gain.value = 0.05; pad.connect(pg); pg.connect(gain);
        for (const f of [220, 261.63, 329.63, 493.88, 587.33]) { const o = this._osc('triangle', f, 0.4, pad, rand(-6, 6)); add(o); }
        this._lfo(pad.frequency, 0.07, 380);
        const lap = this._loopNoise(this.pink, 'lowpass', 750, 0.4, 0.05, gain); add(lap);
        this._lfo(lap.g.gain, 0.22, 0.03);
        add(this._loopNoise(this.brown, 'lowpass', 90, 0.5, 0.18, gain));
        this._loopRandom(() => this._drip(), 1200, 4200, group);
        this._beacon(group, 70, 0.18);
        break;
      }
      case 'dark': {
        add(this._osc('sine', 32, 0.14, gain), this._osc('sine', 33.4, 0.12, gain));
        add(this._loopNoise(this.brown, 'lowpass', 100, 0.5, 0.3, gain));
        const tin = this._osc('sine', 8600, 0.003, gain); add(tin);
        this._lfo(tin.g.gain, 0.05, 0.003);
        const wind = this._loopNoise(this.pink, 'bandpass', 500, 2.5, 0.03, gain); add(wind);
        this._lfo(wind.f.frequency, 0.08, 220);
        this._loopRandom(() => this._whisper(), 5000, 12000, group);
        this._loopRandom(() => this._clang(rand(-1, 1), rand(0.03, 0.09)), 8000, 20000, group);
        group.humGain = hum(100, 0.012);
        this._beacon(group, 52, 0.2);
        break;
      }
      case 'chase': {
        const sub = this._osc('sawtooth', 55, 0.18, ctx.createGain()); // wird unten richtig verkabelt
        sub.g.disconnect();
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; sub.g.connect(lp);
        const throb = ctx.createGain(); throb.gain.value = 0.5; lp.connect(throb); throb.connect(gain);
        this._lfo(throb.gain, 2.2, 0.4);
        add(sub);
        add(this._osc('sine', 36, 0.2, gain));
        const wind = this._loopNoise(this.pink, 'bandpass', 700, 1.2, 0.07, gain); add(wind);
        this._lfo(wind.f.frequency, 0.3, 300);
        group.humGain = hum(100, 0.05);
        group.chaseLP = lp; group.throb = throb;
        break;
      }
      default: break;
    }
    return group;
  }

  // Leuchtfeuer: Ton, der mit der Nähe zum Ziel lauter und höher wird
  _beacon(group, freq, vol) {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; f.connect(g); g.connect(group.gain);
    const o1 = this._osc('sawtooth', freq, 0.5, f), o2 = this._osc('sine', freq * 2.01, 0.4, f);
    const mod = ctx.createGain(); mod.gain.value = 0.6; this._lfo(g.gain, 0.8, 0.0);
    group.nodes.push(o1.o, o2.o);
    group.beacon = { g, f, o1, o2, vol, base: freq };
  }

  setBeacon(k) {
    const b = this.amb && this.amb.beacon; if (!b) return;
    const t = this.ctx.currentTime; k = clamp(k, 0, 1);
    b.g.gain.setTargetAtTime(k * k * b.vol, t, 0.2);
    b.f.frequency.setTargetAtTime(300 + k * 1600, t, 0.2);
    b.o1.o.frequency.setTargetAtTime(b.base * (1 + k * 0.6), t, 0.3);
    b.o2.o.frequency.setTargetAtTime(b.base * 2.01 * (1 + k * 0.6), t, 0.3);
  }

  setHumLevel(v) {
    const g = this.amb && this.amb.humGain; if (!g) return;
    g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  setChase(k) {
    const a = this.amb; if (!a || !a.chaseLP) return;
    const t = this.ctx.currentTime;
    a.chaseLP.frequency.setTargetAtTime(160 + k * 700, t, 0.2);
    a.throb.gain.setTargetAtTime(0.3 + k * 0.7, t, 0.2);
  }

  // ------------------------------------------------------------ Ambience-Ereignisse
  _clang(pan = 0, gain = 0.08) {
    const t = this.ctx.currentTime, base = rand(150, 420);
    for (const m of [1, 2.76, 5.4, 8.9]) this.tone({ t, freq: base * m, dur: rand(1.4, 2.8) / (m * 0.5 + 0.5), gain: gain / (m * 0.9), pan, a: 0.002 });
    this.burst({ t, type: 'bandpass', freq: 1800, q: 1.4, dur: 0.12, gain: gain * 1.2, pan });
  }
  _creak() {
    const t = this.ctx.currentTime, f = rand(140, 260);
    this.tone({ t, type: 'sawtooth', freq: f, freq2: f * rand(0.6, 1.5), dur: rand(1.1, 2.2), gain: 0.03, a: 0.25, lp: 700, pan: rand(-1, 1) });
  }
  _drip() {
    const t = this.ctx.currentTime, f = rand(900, 2000);
    this.tone({ t, freq: f, freq2: f * 1.5, dur: 0.14, gain: rand(0.03, 0.07), a: 0.002, pan: rand(-1, 1) });
    this.tone({ t: t + 0.18, freq: f * 0.75, freq2: f * 1.1, dur: 0.1, gain: 0.02, a: 0.002, pan: rand(-1, 1) });
  }
  _whisper() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, pan = rand(-1, 1), dur = rand(1.2, 2.6);
    for (let k = 0; k < 3; k++) {
      this.burst({ t: t + k * rand(0.3, 0.6), buf: this.pink, type: 'bandpass', freq: rand(600, 1200), q: 6, sweepTo: rand(900, 2200), dur: rand(0.4, 0.9), gain: 0.06, a: 0.1, pan });
    }
  }

  // ------------------------------------------------------------ Soundeffekte
  footstep(surface = 'carpet', power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, p = clamp(power, 0.2, 1.6), r = rand(0.85, 1.2);
    switch (surface) {
      case 'carpet':
        this.burst({ t, buf: this.brown, type: 'lowpass', freq: 380 * r, dur: 0.11, gain: 0.55 * p, a: 0.006, dest: this.dry });
        this.burst({ t, type: 'bandpass', freq: 900 * r, q: 0.7, dur: 0.05, gain: 0.05 * p, dest: this.dry });
        break;
      case 'concrete':
        this.burst({ t, buf: this.pink, type: 'bandpass', freq: 1300 * r, q: 1.2, dur: 0.07, gain: 0.3 * p, a: 0.002 });
        this.tone({ t, freq: 95 * r, freq2: 55, dur: 0.1, gain: 0.25 * p, a: 0.002 });
        break;
      case 'tile':
        this.burst({ t, type: 'bandpass', freq: 2300 * r, q: 1.5, dur: 0.06, gain: 0.26 * p, a: 0.001 });
        this.tone({ t, freq: 140 * r, freq2: 70, dur: 0.09, gain: 0.2 * p, a: 0.002 });
        break;
      case 'water':
        this.burst({ t, buf: this.pink, type: 'bandpass', freq: 800 * r, q: 0.6, dur: 0.28, gain: 0.34 * p, a: 0.012, sweepTo: 1800 });
        this.tone({ t: t + 0.02, freq: 300 * r, freq2: 900 * r, dur: 0.08, gain: 0.05 * p, a: 0.002 });
        this.tone({ t: t + 0.1, freq: 420 * r, freq2: 1200 * r, dur: 0.06, gain: 0.03 * p, a: 0.002 });
        break;
      case 'metal':
        this.burst({ t, type: 'bandpass', freq: 650 * r, q: 2, dur: 0.1, gain: 0.3 * p, a: 0.002 });
        this.tone({ t, freq: 430 * r, dur: 0.16, gain: 0.05 * p, a: 0.002 });
        this.tone({ t, freq: 1170 * r, dur: 0.1, gain: 0.02 * p, a: 0.002 });
        break;
    }
  }

  pickup() { const t = this.ctx.currentTime; this.tone({ t, freq: 740, dur: 0.18, gain: 0.12, dest: this.sfx }); this.tone({ t: t + 0.08, freq: 1110, dur: 0.3, gain: 0.1 }); }
  paper() { const t = this.ctx.currentTime; for (let k = 0; k < 4; k++) this.burst({ t: t + k * 0.05, type: 'highpass', freq: 3200, dur: 0.05, gain: 0.12, dest: this.dry }); }
  drink() { const t = this.ctx.currentTime; for (let k = 0; k < 4; k++) this.tone({ t: t + k * 0.12, freq: 260 + k * 30, freq2: 520 + k * 40, dur: 0.1, gain: 0.07, dest: this.dry }); }
  click() { const t = this.ctx.currentTime; this.burst({ t, type: 'highpass', freq: 3500, dur: 0.012, gain: 0.35, dest: this.dry }); this.tone({ t, freq: 180, freq2: 90, dur: 0.03, gain: 0.2, dest: this.dry }); }
  uiBlip(hi = false) { const t = this.ctx.currentTime; this.tone({ t, freq: hi ? 1240 : 820, dur: 0.07, gain: 0.07, dest: this.dry, type: 'square', lp: 2500 }); }
  denied() { const t = this.ctx.currentTime; this.tone({ t, type: 'square', freq: 160, dur: 0.14, gain: 0.08, dest: this.dry, lp: 700 }); this.tone({ t: t + 0.14, type: 'square', freq: 120, dur: 0.18, gain: 0.08, dest: this.dry, lp: 600 }); }
  thump(p = 1) { const t = this.ctx.currentTime; this.tone({ t, freq: 80, freq2: 32, dur: 0.35, gain: 0.5 * p, a: 0.003 }); this.burst({ t, type: 'lowpass', freq: 240, dur: 0.2, gain: 0.4 * p, buf: this.brown }); }
  heartbeat(p = 1) { const t = this.ctx.currentTime; this.tone({ t, freq: 62, freq2: 40, dur: 0.18, gain: 0.5 * p, a: 0.01, dest: this.dry }); this.tone({ t: t + 0.2, freq: 56, freq2: 38, dur: 0.16, gain: 0.35 * p, a: 0.01, dest: this.dry }); }
  breath() { const t = this.ctx.currentTime; this.burst({ t, buf: this.pink, type: 'bandpass', freq: 900, q: 0.8, dur: 0.5, gain: 0.07, a: 0.18, dest: this.dry }); }

  valveTurn() {
    const t = this.ctx.currentTime;
    this.tone({ t, type: 'sawtooth', freq: 220, freq2: 150, dur: 0.35, gain: 0.05, lp: 900, a: 0.05 });
    this.burst({ t, type: 'bandpass', freq: 1500, q: 3, dur: 0.3, gain: 0.07 });
  }
  valveDone() { this._clang(0, 0.18); this.thump(0.6); const t = this.ctx.currentTime; this.burst({ t: t + 0.2, type: 'bandpass', freq: 5000, q: 0.6, dur: 1.4, gain: 0.25, a: 0.05 }); }

  stinger(power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ t, type: 'sawtooth', freq: 233, dur: 1.6, gain: 0.06 * power, lp: 700, a: 0.02 });
    this.tone({ t, type: 'sawtooth', freq: 247.5, dur: 1.6, gain: 0.06 * power, lp: 700, a: 0.02 });
    this.tone({ t, type: 'sawtooth', freq: 311, dur: 1.4, gain: 0.05 * power, lp: 900, a: 0.02 });
    this.thump(0.8 * power);
  }

  scream() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const sh = ctx.createWaveShaper(); const c = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 6); }
    sh.curve = c; sh.connect(this.dry);
    this.tone({ t, type: 'sawtooth', freq: 380, freq2: 1300, dur: 0.9, gain: 0.35, dest: sh, a: 0.01 });
    this.tone({ t, type: 'sawtooth', freq: 190, freq2: 640, dur: 0.9, gain: 0.3, dest: sh, a: 0.01 });
    this.burst({ t, type: 'bandpass', freq: 2200, q: 0.8, dur: 1.0, gain: 0.5, dest: sh, a: 0.01 });
    this.thump(1.4);
  }

  glitch(dur = 1.2, power = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = Math.floor(dur * 22);
    for (let i = 0; i < n; i++) {
      const tt = t + (i / n) * dur + Math.random() * 0.02;
      this.burst({ t: tt, type: Math.random() < 0.5 ? 'bandpass' : 'highpass', freq: rand(300, 7000), q: rand(1, 10), dur: rand(0.01, 0.08), gain: rand(0.1, 0.4) * power, a: 0.001, pan: rand(-1, 1), dest: this.dry });
      if (i % 3 === 0) this.tone({ t: tt, type: Math.random() < 0.5 ? 'square' : 'sawtooth', freq: rand(60, 900), freq2: rand(40, 1500), dur: rand(0.03, 0.12), gain: 0.12 * power, a: 0.001, dest: this.dry, lp: 3000 });
    }
    this.tone({ t, type: 'sawtooth', freq: 40, freq2: 400, dur: dur, gain: 0.2 * power, a: 0.01, lp: 600 });
  }

  fall() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone({ t, type: 'sine', freq: 700, freq2: 40, dur: 1.8, gain: 0.25, a: 0.01 });
    this.burst({ t, buf: this.pink, type: 'lowpass', freq: 3000, sweepTo: 150, dur: 1.8, gain: 0.35, a: 0.05 });
  }

  shutter(dur = 2.6) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.burst({ t, buf: this.brown, type: 'lowpass', freq: 400, dur, gain: 0.5, a: 0.2 });
    for (let k = 0; k < 14; k++) this.burst({ t: t + k * dur / 14, type: 'bandpass', freq: rand(500, 2200), q: 4, dur: 0.07, gain: 0.12, pan: rand(-0.3, 0.3) });
    this._clang(0, 0.14);
  }

  generatorStart() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.tone({ t, type: 'sawtooth', freq: 28, freq2: 62, dur: 3.2, gain: 0.3, lp: 300, a: 0.4 });
    this.burst({ t, buf: this.brown, type: 'lowpass', freq: 200, dur: 3.2, gain: 0.5, a: 0.5 });
    for (let k = 0; k < 6; k++) this.burst({ t: t + 2.8 + k * 0.09, type: 'bandpass', freq: rand(1500, 4000), q: 2, dur: 0.05, gain: 0.25 });
    this._clang(0, 0.2);
  }

  alarm(sec = 8) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    const g = ctx.createGain(); g.gain.value = 0.045;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    o.connect(lp); lp.connect(g); g.connect(this.sfx);
    for (let k = 0; k < sec * 1.4; k++) { o.frequency.setValueAtTime(620, t + k * 0.714); o.frequency.linearRampToValueAtTime(980, t + k * 0.714 + 0.35); o.frequency.linearRampToValueAtTime(620, t + k * 0.714 + 0.7); }
    g.gain.setValueAtTime(0.045, t + sec - 0.4); g.gain.linearRampToValueAtTime(0, t + sec);
    o.start(t); o.stop(t + sec + 0.1);
  }

  // ------------------------------------------------------------ 3D-Quellen
  setListener(x, y, z, yaw) {
    if (!this.ready) return;
    const l = this.ctx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(x, t); l.positionY.setValueAtTime(y, t); l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(fx, t); l.forwardY.setValueAtTime(0, t); l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // kind: 'hum' | 'hiss' | 'growl' | 'wail' | 'drone'
  emitter(kind, { ref = 3, rolloff = 1.6, gain = 0.3 } = {}) {
    if (!this.ready) return null;
    const ctx = this.ctx;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 200;
    const g = ctx.createGain(); g.gain.value = gain;
    p.connect(g); g.connect(this.sfx);
    const stops = [];
    switch (kind) {
      case 'hum': {
        const a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = 60;
        const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = 121;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
        a.connect(lp); b.connect(lp); lp.connect(p); a.start(); b.start(); stops.push(a, b);
        break;
      }
      case 'hiss': {
        const s = ctx.createBufferSource(); s.buffer = this.white; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 4200; f.Q.value = 0.7;
        s.connect(f); f.connect(p); s.start(0, Math.random() * 2); stops.push(s);
        break;
      }
      case 'growl': {
        const a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = 52;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 10; lfo.connect(lg); lg.connect(a.frequency);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 340; f.Q.value = 4;
        a.connect(f); f.connect(p);
        const s = ctx.createBufferSource(); s.buffer = this.pink; s.loop = true;
        const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 500; nf.Q.value = 3; const ng = ctx.createGain(); ng.gain.value = 0.4;
        s.connect(nf); nf.connect(ng); ng.connect(p);
        a.start(); lfo.start(); s.start(0, 1); stops.push(a, lfo, s);
        break;
      }
      case 'wail': {
        const a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = 300;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.6; const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(a.frequency);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 4;
        a.connect(f); f.connect(p); a.start(); lfo.start(); stops.push(a, lfo);
        break;
      }
      default: {
        const a = ctx.createOscillator(); a.type = 'sine'; a.frequency.value = 80;
        a.connect(p); a.start(); stops.push(a);
      }
    }
    const em = {
      panner: p, gain: g,
      setPos: (x, y, z) => { if (p.positionX) { const t = ctx.currentTime; p.positionX.setValueAtTime(x, t); p.positionY.setValueAtTime(y, t); p.positionZ.setValueAtTime(z, t); } else p.setPosition(x, y, z); },
      setGain: v => g.gain.setTargetAtTime(v, ctx.currentTime, 0.08),
      stop: () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.1); setTimeout(() => { stops.forEach(s => { try { s.stop(); } catch (e) { } }); try { p.disconnect(); g.disconnect(); } catch (e) { } }, 500); this.emitters.delete(em); }
    };
    this.emitters.add(em);
    return em;
  }

  stopAllEmitters() { [...this.emitters].forEach(e => e.stop()); }
}
