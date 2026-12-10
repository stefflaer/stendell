// Nachbearbeitung: HDR-Rendertarget, Bloom, Tonemapping, Vignette, Filmkorn, Chromatische Aberration, Glitch
import * as THREE from './three.module.min.js';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform float uThr;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = max(max(c.r, c.g), c.b);
  float k = smoothstep(uThr, uThr + 0.9, l);
  gl_FragColor = vec4(c * k, 1.0);
}`;

const BLUR = `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uDir;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * 0.2270270270;
  s += (texture2D(tSrc, vUv + uDir * 1.3846153846).rgb + texture2D(tSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  s += (texture2D(tSrc, vUv + uDir * 3.2307692308).rgb + texture2D(tSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}`;

const COMP = `
precision highp float; varying vec2 vUv;
uniform sampler2D tScene, tBloomA, tBloomB;
uniform vec2 uRes; uniform float uTime, uExposure, uBloom, uVignette, uGrain, uAberr, uGlitch, uFade, uFlash, uSat, uScan, uShake;
uniform vec3 uGrade, uFlashColor;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main(){
  vec2 uv = vUv;
  float t = uTime;
  // Kamerawackeln
  uv += (vec2(hash(vec2(t, 1.0)), hash(vec2(t, 2.0))) - 0.5) * uShake * 0.012;
  // Glitch: horizontale Streifenverschiebung + vertikale Risse
  float gl = uGlitch;
  float blockOff = 0.0;
  if (gl > 0.0) {
    float st = floor(t * 14.0);
    float band = floor(uv.y * 30.0 + st * 7.0);
    float r = hash(vec2(band, st));
    if (r < gl * 0.6) blockOff = (hash(vec2(band, st + 3.0)) - 0.5) * 0.35 * gl;
    float vb = floor(uv.x * 16.0);
    if (hash(vec2(vb, st + 9.0)) < gl * 0.22) uv.y += (hash(vec2(vb, st)) - 0.5) * 0.25 * gl;
    uv.x += blockOff;
    if (hash(vec2(st, 5.0)) < gl * 0.25) uv.y = fract(uv.y + hash(vec2(st, 8.0)) * 0.3);
  }
  // Chromatische Aberration (Linse + Angst + Glitch)
  vec2 cc = uv - 0.5;
  float ab = 0.0016 + uAberr * 0.012 + gl * 0.03;
  vec2 off = cc * ab * (0.4 + dot(cc, cc) * 5.0);
  vec3 col;
  col.r = texture2D(tScene, uv + off).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - off).b;
  vec3 bl = texture2D(tBloomA, uv).rgb * 0.75 + texture2D(tBloomB, uv).rgb * 1.0;
  col += bl * uBloom;
  col *= uExposure * uGrade;
  vec3 c = aces(col);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(lum), c, uSat);
  c = toSrgb(c);
  // Vignette
  float vd = length(cc * vec2(1.0, 0.85));
  float vig = smoothstep(0.82, 0.22, vd * (1.0 + uVignette));
  c *= mix(1.0, vig, clamp(uVignette, 0.0, 1.0) * 0.9 + 0.1);
  // Filmkorn
  float g = hash(uv * uRes + fract(t) * 91.7) - 0.5;
  c += g * uGrain * (1.2 - lum);
  // Scanlines nur bei Glitch / VHS
  float scan = 0.5 + 0.5 * sin(uv.y * uRes.y * 1.6 + t * 20.0);
  c *= 1.0 - uScan * 0.18 * scan;
  if (gl > 0.0) {
    // Farbstiche + Rauschbalken
    float nb = step(0.985 - gl * 0.12, hash(vec2(floor(uv.y * 60.0), floor(t * 20.0))));
    c = mix(c, vec3(hash(uv * 40.0 + t), hash(uv * 31.0 - t), hash(uv * 17.0 + 2.0 * t)), nb * 0.8);
    c.g *= 1.0 - gl * 0.15;
    c += (vec3(hash(vec2(floor(t * 30.0), 1.0)), 0.0, hash(vec2(floor(t * 30.0), 2.0))) - 0.5) * gl * 0.12;
  }
  c = mix(c, uFlashColor, clamp(uFlash, 0.0, 1.0));
  c *= 1.0 - clamp(uFade, 0.0, 1.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export class FX {
  constructor(renderer) {
    this.r = renderer;
    this.scale = 1;
    this.bloomOn = true;
    this.w = 2; this.h = 2;
    const hdr = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    this.type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.msaa = renderer.capabilities.isWebGL2 ? 4 : 0;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false; this.scene.add(this.quad);
    const sm = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mBright = sm(BRIGHT, { tSrc: { value: null }, uThr: { value: 0.85 } });
    this.mBlur = sm(BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.u = {
      tScene: { value: null }, tBloomA: { value: null }, tBloomB: { value: null },
      uRes: { value: new THREE.Vector2(2, 2) }, uTime: { value: 0 }, uExposure: { value: 1 }, uBloom: { value: 0.5 },
      uVignette: { value: 0.5 }, uGrain: { value: 0.06 }, uAberr: { value: 0 }, uGlitch: { value: 0 }, uFade: { value: 0 },
      uFlash: { value: 0 }, uSat: { value: 1 }, uScan: { value: 0 }, uShake: { value: 0 },
      uGrade: { value: new THREE.Vector3(1, 1, 1) }, uFlashColor: { value: new THREE.Vector3(1, 1, 1) }
    };
    this.mComp = sm(COMP, this.u);
    this.params = this.u; // Alias
    this.targets = [];
  }

  _rt(w, h, msaa = 0, type = this.type) {
    const rt = new THREE.WebGLRenderTarget(Math.max(2, w | 0), Math.max(2, h | 0), { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: msaa > 0, samples: msaa, colorSpace: THREE.LinearSRGBColorSpace });
    return rt;
  }

  // w,h = CSS-Pixel, pr = Pixelverhältnis * Skalierung
  resize(w, h, pr) {
    const W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(h * pr));
    this.w = W; this.h = H;
    this.targets.forEach(t => t.dispose());
    this.rtScene = this._rt(W, H, this.msaa);
    this.a1 = this._rt(W / 4, H / 4); this.a2 = this._rt(W / 4, H / 4);
    this.b1 = this._rt(W / 8, H / 8); this.b2 = this._rt(W / 8, H / 8);
    this.targets = [this.rtScene, this.a1, this.a2, this.b1, this.b2];
    this.u.uRes.value.set(W, H);
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }

  render(scene, camera, time) {
    const r = this.r;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);
    if (this.bloomOn) {
      this.mBright.uniforms.tSrc.value = this.rtScene.texture;
      this._pass(this.mBright, this.a1);
      const blur = (src, dst, dx, dy) => {
        this.mBlur.uniforms.tSrc.value = src.texture;
        this.mBlur.uniforms.uDir.value.set(dx / src.width, dy / src.height);
        this._pass(this.mBlur, dst);
      };
      blur(this.a1, this.a2, 1, 0); blur(this.a2, this.a1, 0, 1);
      // zweite, breitere Stufe
      blur(this.a1, this.b1, 1.6, 0); blur(this.b1, this.b2, 0, 1.6); blur(this.b2, this.b1, 1.6, 0); blur(this.b1, this.b2, 0, 1.6);
      this.u.tBloomA.value = this.a1.texture; this.u.tBloomB.value = this.b2.texture;
    } else {
      this.u.tBloomA.value = this.a1.texture; this.u.tBloomB.value = this.b2.texture;
      this.u.uBloom.value = 0;
    }
    this.u.tScene.value = this.rtScene.texture;
    this.u.uTime.value = time;
    this._pass(this.mComp, null);
  }

  dispose() { this.targets.forEach(t => t.dispose()); this.mBright.dispose(); this.mBlur.dispose(); this.mComp.dispose(); }
}
