// RIFTWING — a one-thumb 3D side-scroller for phones held upright.
// three.js for the 3D; everything else (models, terrain, sound) is made in code.
import * as THREE from './lib/three.module.min.js';

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function hash(i, j) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, seed) {
  const i = Math.floor(x), t = x - i, s = t * t * (3 - 2 * t);
  const a = hash(i, seed), b = hash(i + 1, seed);
  return a + (b - a) * s;
}
const fbm = (x, seed) => vnoise(x, seed) * 0.6 + vnoise(x * 2.3, seed + 7) * 0.28 + vnoise(x * 5.1, seed + 13) * 0.12;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- terrain generator
// Heights are stored at every whole x. The front edge of the rock meshes uses
// exactly these values, so what you see is what you hit.
const OFF = 40; // ceiling "off": far above the screen
const SECT = {
  hills:       { f: [-11, -6], slope: 0.7, bases: 0.10 },
  peaks:       { alt: true, fLo: [-11.5, -8.5], fHi: [-5, -1.5], slope: 1.6, bases: 0.08 },
  cave:        { f: [-10, -3.5], c: [3, 10], slope: 1.0, bases: 0.08 },
  stalactites: { f: [-11, -8], alt: false, cAlt: true, cHi: [8, 11], cLo: [-1, 3], slope: 1.8, bases: 0.09 },
};
class Terrain {
  constructor(seed) {
    this.rng = mulberry32(seed);
    this.start = -60; this.F = []; this.C = []; this.pads = [];
    this.d = 0;
    this.f = -8; this.c = OFF; this.fT = -8; this.cT = 8;
    this.fTimer = 0; this.cTimer = 0; this.fHigh = false; this.cLow = false;
    this.sec = 'hills'; this.secLeft = 120; this.secIndex = 0; this.last = 'hills';
    this.padLeft = 0; this.padH = 0; this.sinceBase = -30;
  }
  get end() { return this.start + this.F.length; }
  ensure(i) { while (this.end <= i) this.step(); }
  newSection() {
    const r = this.rng;
    const intro = ['peaks', 'cave', 'stalactites'];
    let s;
    if (this.secIndex < intro.length) s = intro[this.secIndex];
    else {
      const opts = ['hills', 'peaks', 'cave', 'cave', 'stalactites'].filter(o => o !== this.last);
      s = opts[(r() * opts.length) | 0];
    }
    this.secIndex++;
    this.last = s; this.sec = s;
    this.secLeft = 70 + ((r() * 70) | 0);
    this.fTimer = 0; this.cTimer = 0;
  }
  step() {
    const r = this.rng;
    if (--this.secLeft <= 0) this.newSection();
    const S = SECT[this.sec];
    const minGap = 6.6 - 2.1 * this.d;
    // floor
    if (--this.fTimer <= 0) {
      if (S.alt) {
        this.fHigh = !this.fHigh;
        const rg = this.fHigh ? S.fHi : S.fLo;
        this.fT = lerp(rg[0], rg[1], r());
        this.fTimer = this.fHigh ? 2 + ((r() * 3) | 0) : 4 + ((r() * 6) | 0);
      } else {
        this.fT = lerp(S.f[0], S.f[1], r());
        this.fTimer = 3 + ((r() * 8) | 0);
      }
    }
    this.f += clamp(this.fT - this.f, -S.slope, S.slope) * 0.85 + (r() - 0.5) * 0.4;
    this.f = clamp(this.f, -12, -1.2);
    // ceiling
    if (S.c || S.cAlt) {
      if (this.c > 18) this.c = 18;
      if (--this.cTimer <= 0) {
        if (S.cAlt) {
          this.cLow = !this.cLow;
          const rg = this.cLow ? S.cLo : S.cHi;
          this.cT = lerp(rg[0], rg[1], r());
          this.cTimer = this.cLow ? 2 + ((r() * 3) | 0) : 3 + ((r() * 6) | 0);
        } else {
          this.cT = lerp(S.c[0], S.c[1], r());
          this.cTimer = 3 + ((r() * 8) | 0);
        }
      }
      this.c += clamp(this.cT - this.c, -S.slope, S.slope) * 0.85 + (r() - 0.5) * 0.4;
    } else if (this.c < OFF) {
      this.c += 1.4;
      if (this.c > 18) this.c = OFF;
    }
    // flat pads for missile bases
    let f = this.f;
    this.sinceBase++;
    if (this.padLeft > 0) {
      f = this.f = this.padH; this.padLeft--;
    } else if (S.bases && this.sinceBase > 24 - 12 * this.d && r() < S.bases + this.d * 0.08) {
      this.padLeft = 4; this.padH = f; this.sinceBase = 0;
      this.pads.push({ x: this.end + 2, y: f });
    }
    if (this.c - f < minGap) this.c = f + minGap;
    if (this.c < OFF) this.c = Math.min(this.c, 30);
    this.F.push(f); this.C.push(this.c);
  }
  floorAt(x) {
    const i = Math.floor(x);
    this.ensure(i + 1);
    const k = i - this.start;
    if (k < 0) return this.F[0];
    const a = this.F[k], b = this.F[k + 1];
    return a + (b - a) * (x - i);
  }
  ceilAt(x) {
    const i = Math.floor(x);
    this.ensure(i + 1);
    const k = i - this.start;
    if (k < 0) return this.C[0];
    const a = this.C[k], b = this.C[k + 1];
    return a + (b - a) * (x - i);
  }
  trim(x) {
    const n = Math.floor(x) - this.start - 60;
    if (n > 300) { this.F.splice(0, n); this.C.splice(0, n); this.start += n; }
  }
}

// ---------------------------------------------------------------- renderer, camera, view
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const FOG = 0x2a1236;
scene.fog = new THREE.Fog(FOG, 48, 230);
const CAM_Z = 30;
const camera = new THREE.PerspectiveCamera(50, 1, 1, 1500);
camera.position.set(0, 0, CAM_Z);

let halfH = 12, halfW = 7.5, pr = Math.min(window.devicePixelRatio || 1, 2), pxPerProj = 500;
const halfWAt = z => halfW * (CAM_Z - z) / CAM_Z;
const halfHAt = z => halfH * (CAM_Z - z) / CAM_Z;
function resize() {
  const w = window.innerWidth, h = window.innerHeight, aspect = w / h;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  let visH = 15.5 / aspect; // a phone held upright sees ~15 units across
  if (visH < 24) visH = 24; // wide screens see further ahead instead
  halfH = visH / 2; halfW = halfH * aspect;
  camera.aspect = aspect;
  camera.fov = (2 * Math.atan(halfH / CAM_Z) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  pxPerProj = (h * pr) / 2 / Math.tan((camera.fov * Math.PI) / 360);
  for (const p of particleSystems) p.mat.uniforms.uScale.value = pxPerProj;
}

// sky: a gradient behind everything
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#030110'); gr.addColorStop(0.35, '#0f0624'); gr.addColorStop(0.52, '#2a1038');
  gr.addColorStop(0.6, '#5a1c40'); gr.addColorStop(0.68, '#3a1236'); gr.addColorStop(1, '#0c0418');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}

// ---------------------------------------------------------------- lights
scene.add(new THREE.AmbientLight(0x6a5a90, 0.75));
scene.add(new THREE.HemisphereLight(0x7a90ff, 0x50182a, 0.7));
const moon = new THREE.DirectionalLight(0xd0d4ff, 1.7);
moon.position.set(-5, 9, 7);
scene.add(moon);
// A fixed pool of point lights handed out each frame to the brightest things:
// explosions, missile exhaust, laser bolts. The edges of nearby models catch them.
const LIGHTS = 6;
const lightPool = [];
for (let i = 0; i < LIGHTS; i++) {
  const L = new THREE.PointLight(0xffffff, 0, 10, 2);
  scene.add(L); lightPool.push(L);
}
const lightReq = [];
const reqLight = (x, y, z, color, intensity, dist) => lightReq.push({ x, y, z, color, intensity, dist });
function assignLights() {
  lightReq.sort((a, b) => b.intensity - a.intensity);
  for (let i = 0; i < LIGHTS; i++) {
    const L = lightPool[i], q = lightReq[i];
    if (q) { L.position.set(q.x, q.y, q.z); L.color.setHex(q.color); L.intensity = q.intensity; L.distance = q.dist; }
    else L.intensity = 0;
  }
  lightReq.length = 0;
}

// ---------------------------------------------------------------- rock meshes
const rockMat = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 22, specular: 0x30283c, side: THREE.DoubleSide });
const bgMat = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 6, specular: 0x000000, side: THREE.DoubleSide });
const tmpC = new THREE.Color(), tmpC2 = new THREE.Color();

const C = h => new THREE.Color(h);
const PAL = {
  floor: { a: C(0x4e2464), b: C(0x9c3f78), m: C(0x2a8a8c), wall: C(0x3d1a50) },
  ceil:  { a: C(0x262050), b: C(0x4c3a80), m: C(0x2a8a8c), wall: C(0x1e1640) },
  mid:   { a: C(0x34204e), b: C(0x5a2c66), m: C(0x34204e), wall: C(0x20113a) },
  far:   { a: C(0x2a1a48), b: C(0x3c2258), m: C(0x2a1a48), wall: C(0x150a28) },
};

// Builds a strip of faceted rock: a top surface receding into the screen, and a
// cliff face toward the camera falling away to the bottom (or top) of the screen.
function buildRock(x0, n, step, hFn, cfg) {
  const P = [], Cl = [];
  const R = cfg.rz.length, s = cfg.sign, zb = cfg.z0 || 0, pal = cfg.pal;
  const H = [];
  for (let i = 0; i <= n; i++) H.push(hFn(x0 + i * step));
  const key = i => Math.round((x0 + i * step) * 10);
  const vy = (i, r) => H[i] + s * (cfg.ro[r] - cfg.rj[r] * hash(key(i), r + cfg.seed));
  const vtx = (x, y, z, c, sh) => { P.push(x, y, z); Cl.push(c.r * sh, c.g * sh, c.b * sh); };
  const wallZ = (i, k) => zb + cfg.rz[0] + (hash(key(i), 90 + k + cfg.seed) - 0.35) * cfg.wall[k][1];
  for (let i = 0; i < n; i++) {
    if (cfg.skip && H[i] >= cfg.skip && H[i + 1] >= cfg.skip) continue;
    const xa = x0 + i * step, xb = xa + step;
    // top surface
    for (let r = 0; r < R - 1; r++) {
      const za = zb + cfg.rz[r], zc = zb + cfg.rz[r + 1];
      const hv = hash(key(i), r + 50 + cfg.seed);
      if (hv > 0.9) tmpC.copy(pal.m); else tmpC.copy(pal.a).lerp(pal.b, hv * 0.8);
      const lift = 1 - r * 0.07;
      const ay = vy(i, r), by = vy(i + 1, r), cy = vy(i + 1, r + 1), dy = vy(i, r + 1);
      vtx(xa, ay, za, tmpC, lift); vtx(xb, by, za, tmpC, lift); vtx(xb, cy, zc, tmpC, lift);
      tmpC2.copy(tmpC).multiplyScalar(0.86);
      vtx(xa, ay, za, tmpC2, lift); vtx(xb, cy, zc, tmpC2, lift); vtx(xa, dy, zc, tmpC2, lift);
    }
    // cliff face
    const colA = [], colB = [];
    colA.push([xa, vy(i, 0), zb + cfg.rz[0], 0]); colB.push([xb, vy(i + 1, 0), zb + cfg.rz[0], 0]);
    for (let k = 0; k < cfg.wall.length; k++) {
      const d = cfg.wall[k][0];
      colA.push([xa, H[i] + s * d, wallZ(i, k), -d]);
      colB.push([xb, H[i + 1] + s * d, wallZ(i + 1, k), -d]);
    }
    colA.push([xa, -s * cfg.bottom, zb + cfg.rz[0], 200]); colB.push([xb, -s * cfg.bottom, zb + cfg.rz[0], 200]);
    for (let k = 0; k < colA.length - 1; k++) {
      const hv = hash(key(i), 70 + k + cfg.seed);
      tmpC.copy(pal.wall).lerp(pal.a, hv * 0.5);
      const sh = d => clamp(1 - d / cfg.fade, 0.12, 1);
      const a = colA[k], b = colB[k], c = colB[k + 1], d = colA[k + 1];
      vtx(a[0], a[1], a[2], tmpC, sh(a[3])); vtx(b[0], b[1], b[2], tmpC, sh(b[3])); vtx(c[0], c[1], c[2], tmpC, sh(c[3]));
      tmpC.multiplyScalar(0.88);
      vtx(a[0], a[1], a[2], tmpC, sh(a[3])); vtx(c[0], c[1], c[2], tmpC, sh(c[3])); vtx(d[0], d[1], d[2], tmpC, sh(d[3]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3));
  g.computeVertexNormals();
  return g;
}

const FLOOR_CFG = {
  sign: 1, seed: 3, pal: PAL.floor,
  rz: [2.4, 1.2, 0, -1.4, -3, -5, -7.5], ro: [-0.25, 0, 0, -0.25, -0.6, -1.0, -1.8], rj: [0.15, 0.12, 0.06, 0.4, 0.6, 0.8, 1.0],
  wall: [[-1.4, 0.5], [-3.5, 0.7], [-7, 0.5]], bottom: 70, fade: 11,
};
const CEIL_CFG = { ...FLOOR_CFG, sign: -1, seed: 41, pal: PAL.ceil, skip: 30 };
const MID_CFG = {
  sign: 1, seed: 7, pal: PAL.mid, z0: -28,
  rz: [0, -2, -4.5], ro: [0, -0.6, -1.4], rj: [0.4, 0.8, 1.0], wall: [[-2, 1.2], [-6, 1.5]], bottom: 100, fade: 16,
};
const FAR_CFG = {
  sign: 1, seed: 13, pal: PAL.far, z0: -80,
  rz: [0, -5, -12], ro: [0, -1.5, -3], rj: [1, 2, 2], wall: [[-4, 3], [-12, 3]], bottom: 150, fade: 30,
};

const crystalGeo = new THREE.OctahedronGeometry(0.28, 0).scale(0.55, 2.2, 0.55);
const crystalMat = new THREE.MeshPhongMaterial({ color: 0x40ffe0, emissive: 0x0b7f74, flatShading: true, shininess: 120, specular: 0xffffff });

let terrain;
const CHUNK = 16;
const chunks = new Map();
function makeChunk(k) {
  const x0 = k * CHUNK, grp = new THREE.Group();
  const fl = new THREE.Mesh(buildRock(x0, CHUNK, 1, x => terrain.floorAt(x), FLOOR_CFG), rockMat);
  grp.add(fl);
  let anyCeil = false;
  for (let i = 0; i <= CHUNK; i++) if (terrain.ceilAt(x0 + i) < 30) { anyCeil = true; break; }
  if (anyCeil) grp.add(new THREE.Mesh(buildRock(x0, CHUNK, 1, x => terrain.C[x - terrain.start], CEIL_CFG), rockMat));
  // glowing crystals, set back from the flight line
  for (let j = 0; j < 5; j++) {
    if (hash(k * 7 + j, 77) > 0.55) continue;
    const xi = x0 + Math.floor(hash(k * 7 + j, 78) * CHUNK);
    const r = 3 + ((hash(k * 7 + j, 79) * 3) | 0);
    const ceil = anyCeil && hash(k * 7 + j, 80) < 0.4;
    const base = ceil ? terrain.C[xi - terrain.start] : terrain.floorAt(xi);
    if (ceil && base > 25) continue;
    const m = new THREE.Mesh(crystalGeo, crystalMat);
    const sgn = ceil ? -1 : 1;
    m.position.set(xi + 0.5, base + sgn * (FLOOR_CFG.ro[r] - 0.2), FLOOR_CFG.rz[r] + 0.3);
    const sc = 0.6 + hash(xi, 81) * 0.9;
    m.scale.set(sc, sc * (0.8 + hash(xi, 82) * 0.8), sc);
    m.rotation.set(0, hash(xi, 83) * 3, (hash(xi, 84) - 0.5) * 0.6 + (ceil ? Math.PI : 0));
    grp.add(m);
  }
  scene.add(grp);
  return grp;
}
function disposeGroup(g) {
  scene.remove(g);
  g.traverse(o => { if (o.isMesh && o.geometry !== crystalGeo) o.geometry.dispose(); });
}
function updateChunks() {
  const w = halfWAt(-8) + 2;
  const k0 = Math.floor((G.camX - w) / CHUNK), k1 = Math.floor((G.camX + w) / CHUNK);
  for (let k = k0; k <= k1; k++) if (!chunks.has(k)) chunks.set(k, makeChunk(k));
  for (const [k, g] of chunks) if (k < k0 - 1 || k > k1 + 1) { disposeGroup(g); chunks.delete(k); }
}

// background ranges: further layers drift by slower
const layers = [
  { cfg: MID_CFG, cw: 24, step: 1.5, h: x => -13.5 + fbm(x / 9, 11) * 10, meshes: new Map() },
  { cfg: FAR_CFG, cw: 60, step: 3, h: x => -19 + fbm(x / 24, 23) * 27, meshes: new Map() },
];
function updateLayers() {
  for (const L of layers) {
    const w = halfWAt(L.cfg.z0) + L.cw;
    const k0 = Math.floor((G.camX - w) / L.cw), k1 = Math.floor((G.camX + w) / L.cw);
    for (let k = k0; k <= k1; k++) if (!L.meshes.has(k)) {
      const m = new THREE.Mesh(buildRock(k * L.cw, L.cw / L.step, L.step, L.h, L.cfg), bgMat);
      scene.add(m); L.meshes.set(k, m);
    }
    for (const [k, m] of L.meshes) if (k < k0 - 1 || k > k1 + 1) { scene.remove(m); m.geometry.dispose(); L.meshes.delete(k); }
  }
}

// ---------------------------------------------------------------- particles
const PVS = `attribute float size; attribute vec4 acolor; varying vec4 vC; uniform float uScale;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(1.0, size * uScale / -mv.z); gl_Position = projectionMatrix * mv; vC = acolor; }`;
const PFS_ADD = `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = 1.0 - r; a *= a; gl_FragColor = vec4(vC.rgb * a * vC.a, 1.0); }`;
const PFS_ALPHA = `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - r)); }`;
const particleSystems = [];
class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.d = new Float32Array(max * 16);
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('acolor', this.aCol); g.setAttribute('size', this.aSize);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } }, vertexShader: PVS, fragmentShader: additive ? PFS_ADD : PFS_ALPHA,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
    particleSystems.push(this);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, grav) {
    if (this.n >= this.max) return;
    const d = this.d, o = this.n * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
    d[o + 6] = life; d[o + 7] = life; d[o + 8] = s0; d[o + 9] = s1;
    d[o + 10] = r; d[o + 11] = g; d[o + 12] = b; d[o + 13] = a; d[o + 14] = drag; d[o + 15] = grav;
    this.n++;
  }
  update(dt) {
    const d = this.d;
    let i = 0;
    while (i < this.n) {
      const o = i * 16;
      d[o + 6] -= dt;
      if (d[o + 6] <= 0) {
        this.n--;
        if (i < this.n) d.copyWithin(o, this.n * 16, this.n * 16 + 16);
        continue;
      }
      const k = Math.max(0, 1 - d[o + 14] * dt);
      d[o + 3] *= k; d[o + 4] = d[o + 4] * k + d[o + 15] * dt; d[o + 5] *= k;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      const t = 1 - d[o + 6] / d[o + 7];
      this.pos[i * 3] = d[o]; this.pos[i * 3 + 1] = d[o + 1]; this.pos[i * 3 + 2] = d[o + 2];
      this.col[i * 4] = d[o + 10]; this.col[i * 4 + 1] = d[o + 11]; this.col[i * 4 + 2] = d[o + 12];
      this.col[i * 4 + 3] = d[o + 13] * (1 - t) * Math.min(1, t * 12 + 0.3);
      this.size[i] = d[o + 8] + (d[o + 9] - d[o + 8]) * t;
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
  clear() { this.n = 0; }
}
const glow = new Particles(1400, true);
const smoke = new Particles(500, false);

// stars: far away, so they barely move
const STARS = 380;
const starX = new Float32Array(STARS);
const starGeo = new THREE.BufferGeometry();
const starPos = new Float32Array(STARS * 3), starCol = new Float32Array(STARS * 4), starSize = new Float32Array(STARS);
for (let i = 0; i < STARS; i++) {
  starX[i] = rand(-1, 1);
  starPos[i * 3 + 1] = rand(-60, 180); starPos[i * 3 + 2] = rand(-300, -240);
  const w = Math.random();
  starCol.set([0.8 + w * 0.2, 0.8 + (1 - w) * 0.2, 1, rand(0.35, 1)], i * 4);
  starSize[i] = rand(0.6, 1.8) * (Math.random() < 0.06 ? 2.2 : 1);
}
const starAttr = new THREE.BufferAttribute(starPos, 3).setUsage(THREE.DynamicDrawUsage);
starGeo.setAttribute('position', starAttr);
starGeo.setAttribute('acolor', new THREE.BufferAttribute(starCol, 4));
starGeo.setAttribute('size', new THREE.BufferAttribute(starSize, 1));
const starSys = { mat: new THREE.ShaderMaterial({ uniforms: { uScale: { value: 500 } }, vertexShader: PVS, fragmentShader: PFS_ADD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }) };
particleSystems.push(starSys);
const stars = new THREE.Points(starGeo, starSys.mat);
stars.frustumCulled = false; stars.renderOrder = -1;
scene.add(stars);
function updateStars() {
  for (let i = 0; i < STARS; i++) {
    const z = starPos[i * 3 + 2], span = halfWAt(z) + 10;
    // each star sits at a fixed world spot, wrapped around the camera
    const x = starX[i] * 1000;
    starPos[i * 3] = G.camX + (((x - G.camX) % (2 * span)) + 3 * span) % (2 * span) - span;
  }
  starAttr.needsUpdate = true;
}

// a ringed gas giant and a small moon, very far away
function bandedSphere(radius, colors, seed) {
  const g = new THREE.SphereGeometry(radius, 40, 24);
  const p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / radius;
    const t = clamp(y * 0.5 + 0.5 + (vnoise(y * 9, seed) - 0.5) * 0.15, 0, 1) * (colors.length - 1);
    const a = colors[Math.floor(t)], b = colors[Math.min(colors.length - 1, Math.floor(t) + 1)];
    tmpC.copy(a).lerp(b, t - Math.floor(t));
    const n = 0.8 + vnoise(y * 23, seed + 5) * 0.35;
    col.push(tmpC.r * n, tmpC.g * n, tmpC.b * n);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
const planet = new THREE.Group();
{
  const body = new THREE.Mesh(
    bandedSphere(30, [C(0x3a1a5a), C(0x8a3a6a), C(0xd8885a), C(0x7a3a7a), C(0x2a2a6a)], 5),
    new THREE.MeshPhongMaterial({ vertexColors: true, fog: false, shininess: 5, specular: 0x000000, emissive: 0x12061c }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(38, 56, 64),
    new THREE.MeshBasicMaterial({ color: 0xd8a0ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, fog: false, depthWrite: false }));
  ring.rotation.set(1.2, 0.25, 0.3);
  planet.add(body, ring);
  planet.rotation.z = 0.3;
  planet.position.set(10, 125, -420);
  scene.add(planet);
}
const moonBody = new THREE.Mesh(bandedSphere(5, [C(0x8a8aa0), C(0xb0a0b8), C(0x70708a)], 9),
  new THREE.MeshPhongMaterial({ vertexColors: true, fog: false, shininess: 2, specular: 0x000000, emissive: 0x0a0814 }));
moonBody.position.set(-60, 85, -330);
scene.add(moonBody);
function updateSkyBodies() {
  for (const [o, gapMul] of [[planet, 1.2], [moonBody, 1.6]]) {
    const w = halfWAt(o.position.z);
    if (o.position.x < G.camX - w - 70) o.position.x = G.camX + w * gapMul + 70;
  }
}

// debris shards (lit by the explosions that throw them)
const DEB_MAX = 180;
const debMesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.17),
  new THREE.MeshPhongMaterial({ flatShading: true, shininess: 70, specular: 0x999999 }), DEB_MAX);
debMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
debMesh.frustumCulled = false; debMesh.count = 0;
debMesh.setColorAt(0, tmpC.set(0xffffff));
scene.add(debMesh);
const debris = [];
const dummy = new THREE.Object3D();
function spawnDebris(x, y, n, colors, speed = 6) {
  for (let i = 0; i < n && debris.length < DEB_MAX; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(0.3, 1) * speed;
    debris.push({ x, y, z: rand(-0.4, 0.6), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 2, vz: rand(-2, 3),
      rx: rand(0, 6), ry: rand(0, 6), sx: rand(-12, 12), sy: rand(-12, 12), s: rand(0.5, 1.4),
      life: rand(1.2, 2.4), c: colors[(Math.random() * colors.length) | 0] });
  }
}
function updateDebris(dt) {
  let n = 0;
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    d.vy -= 14 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    d.rx += d.sx * dt; d.ry += d.sy * dt;
    const fl = terrain.floorAt(d.x);
    if (d.y < fl && d.vy < 0) { d.y = fl; d.vy *= -0.35; d.vx *= 0.5; d.sx *= 0.5; }
    if (d.y > terrain.ceilAt(d.x) && d.vy > 0) d.vy *= -0.3;
    if (d.life <= 0) { debris.splice(i, 1); continue; }
  }
  for (const d of debris) {
    dummy.position.set(d.x, d.y, d.z);
    dummy.rotation.set(d.rx, d.ry, 0);
    dummy.scale.setScalar(d.s * Math.min(1, d.life * 2));
    dummy.updateMatrix();
    debMesh.setMatrixAt(n, dummy.matrix);
    debMesh.setColorAt(n, tmpC.setHex(d.c));
    n++;
  }
  debMesh.count = n;
  debMesh.instanceMatrix.needsUpdate = true;
  if (debMesh.instanceColor) debMesh.instanceColor.needsUpdate = true;
}

// shockwave rings
const rings = [];
const ringGeo = new THREE.RingGeometry(0.85, 1, 40);
for (let i = 0; i < 8; i++) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffc080, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.visible = false; m.renderOrder = 4; scene.add(m);
  rings.push({ m, t: 1, dur: 1, size: 1 });
}
function spawnRing(x, y, size, color = 0xffc080) {
  const r = rings.find(r => r.t >= r.dur) || rings[0];
  r.m.position.set(x, y, 0.5); r.m.material.color.setHex(color);
  r.t = 0; r.dur = 0.45 + size * 0.1; r.size = size; r.m.visible = true;
}
function updateRings(dt) {
  for (const r of rings) {
    if (r.t >= r.dur) { r.m.visible = false; continue; }
    r.t += dt;
    const k = r.t / r.dur;
    r.m.scale.setScalar(0.2 + r.size * 3 * (1 - (1 - k) * (1 - k)));
    r.m.material.opacity = (1 - k) * 0.8;
  }
}

// explosion light flashes
const flashes = [];
function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t += dt;
    if (f.t >= f.dur) { flashes.splice(i, 1); continue; }
    const k = 1 - f.t / f.dur;
    reqLight(f.x, f.y, 2.2, f.color, f.i0 * k * k * (0.85 + Math.random() * 0.3), f.dist);
  }
}

// ---------------------------------------------------------------- models
function geoFrom(verts, faces) {
  const p = [];
  for (const f of faces) for (const k of f) p.push(...verts[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}
function prismXZ(poly, yt, yb) {
  const n = poly.length, V = [], F = [];
  poly.forEach((p, i) => V.push([p[0], yt[i], p[1]]));
  poly.forEach((p, i) => V.push([p[0], yb[i], p[1]]));
  for (let i = 1; i < n - 1; i++) { F.push([0, i, i + 1]); F.push([n, n + i + 1, n + i]); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; F.push([i, j, n + j]); F.push([i, n + j, n + i]); }
  return geoFrom(V, F);
}
function prismXY(poly, z0, z1) {
  const n = poly.length, V = [], F = [];
  poly.forEach(p => V.push([p[0], p[1], z0]));
  poly.forEach(p => V.push([p[0], p[1], z1]));
  for (let i = 1; i < n - 1; i++) { F.push([0, i, i + 1]); F.push([n, n + i + 1, n + i]); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; F.push([i, j, n + j]); F.push([i, n + j, n + i]); }
  return geoFrom(V, F);
}
const DS = THREE.DoubleSide;
const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });

// --- the player's ship
const hullMat = new THREE.MeshPhongMaterial({ color: 0xc4cad8, specular: 0xffffff, shininess: 80, flatShading: true, side: DS });
const wingMat = new THREE.MeshPhongMaterial({ color: 0x4a5670, specular: 0xbbbbbb, shininess: 60, flatShading: true, side: DS });
const accentMat = new THREE.MeshPhongMaterial({ color: 0xff6a24, specular: 0xffffff, shininess: 60, flatShading: true, side: DS, emissive: 0x401000 });
const glassMat = new THREE.MeshPhongMaterial({ color: 0x0a2a44, emissive: 0x1890ff, emissiveIntensity: 0.6, specular: 0xffffff, shininess: 140, flatShading: true });
function buildShip() {
  const g = new THREE.Group();
  const V = [
    [1.15, 0, 0], [0.35, 0.2, 0], [0.35, -0.14, 0], [0.35, 0.02, 0.24], [0.35, 0.02, -0.24],
    [-0.85, 0.24, 0], [-0.85, -0.12, 0], [-0.85, 0.04, 0.3], [-0.85, 0.04, -0.3], [-1.0, 0.06, 0],
  ];
  const F = [[0, 1, 3], [0, 3, 2], [0, 2, 4], [0, 4, 1], [1, 5, 7], [1, 7, 3], [3, 7, 6], [3, 6, 2], [2, 6, 8], [2, 8, 4], [4, 8, 5], [4, 5, 1], [5, 9, 7], [7, 9, 6], [6, 9, 8], [8, 9, 5]];
  g.add(new THREE.Mesh(geoFrom(V, F), hullMat));
  for (const s of [1, -1]) {
    const wing = prismXZ([[0.2, 0.22 * s], [-0.72, 0.28 * s], [-0.98, 1.15 * s], [-0.66, 1.15 * s]], [0.04, 0.05, -0.02, -0.02], [-0.06, -0.06, -0.06, -0.06]);
    g.add(new THREE.Mesh(wing, wingMat));
    const tip = prismXZ([[-0.62, 1.0 * s], [-0.98, 1.0 * s], [-1.02, 1.2 * s], [-0.64, 1.2 * s]], [0, 0, 0, 0], [-0.07, -0.07, -0.07, -0.07]);
    g.add(new THREE.Mesh(tip, accentMat));
    const can = prismXZ([[0.7, 0.08 * s], [0.45, 0.1 * s], [0.42, 0.42 * s], [0.52, 0.42 * s]], [0.02, 0.02, 0.0, 0.0], [-0.02, -0.02, -0.03, -0.03]);
    g.add(new THREE.Mesh(can, wingMat));
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.55, 6), wingMat);
    eng.rotation.z = Math.PI / 2; eng.position.set(-0.78, 0.0, 0.2 * s);
    g.add(eng);
  }
  g.add(new THREE.Mesh(prismXY([[-0.35, 0.18], [-0.86, 0.22], [-1.04, 0.66], [-0.84, 0.66]], -0.035, 0.035), accentMat));
  const cock = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glassMat);
  cock.scale.set(1.7, 0.6, 0.75); cock.position.set(0.42, 0.17, 0);
  g.add(cock);
  const flames = [];
  for (const s of [1, -1]) {
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.8, 8), additive(0x66ddff, 0.9));
    fl.rotation.z = Math.PI / 2; fl.position.set(-1.45, 0, 0.2 * s);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.45, 6), additive(0xffffff, 0.9));
    core.rotation.z = Math.PI / 2; core.position.set(-1.27, 0, 0.2 * s);
    g.add(fl, core); flames.push(fl, core);
  }
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), additive(0xff3040));
  navR.position.set(-0.82, -0.02, 1.2);
  const navG = navR.clone(); navG.material = additive(0x30ff70); navG.position.z = -1.2;
  g.add(navR, navG);
  const engineLight = new THREE.PointLight(0x55ccff, 5, 7, 2);
  engineLight.position.set(-1.6, 0, 0.4);
  g.add(engineLight);
  g.userData = { flames, engineLight, navR };
  return g;
}

// --- flying saucer
const saucerHullMat = new THREE.MeshPhongMaterial({ color: 0x8c92a6, specular: 0xffffff, shininess: 100, flatShading: true, side: DS });
const saucerTpl = (() => {
  const g = new THREE.Group();
  const pts = [[0.0, -0.28], [0.35, -0.26], [0.8, -0.12], [1.05, -0.02], [1.08, 0.03], [0.8, 0.12], [0.42, 0.2], [0.0, 0.22]].map(p => new THREE.Vector2(p[0], p[1]));
  const hull = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), saucerHullMat);
  hull.name = 'hull';
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhongMaterial({ color: 0x2aff9a, emissive: 0x16804a, specular: 0xffffff, shininess: 120, flatShading: true, transparent: true, opacity: 0.9 }));
  dome.position.y = 0.17;
  const under = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), additive(0x60ffb0, 0.8));
  under.rotation.x = Math.PI / 2; under.position.y = -0.285;
  g.add(hull, dome, under);
  const lg = new THREE.SphereGeometry(0.06, 6, 4);
  const lm = [additive(0xffd040), additive(0xff3070)];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, m = new THREE.Mesh(lg, lm[i % 2]);
    m.position.set(Math.cos(a) * 1.0, 0.04, Math.sin(a) * 1.0);
    g.add(m);
  }
  g.scale.setScalar(0.8);
  return g;
})();

// --- missile base
const baseTpl = (() => {
  const g = new THREE.Group();
  const concrete = new THREE.MeshPhongMaterial({ color: 0x4a4c58, flatShading: true, shininess: 30, specular: 0x444444 });
  const armour = new THREE.MeshPhongMaterial({ color: 0x6a7058, flatShading: true, shininess: 50, specular: 0x777777 });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.45, 0.3, 8), concrete);
  pad.position.y = 0.1;
  const bunker = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.85, 0.55, 6), armour);
  bunker.position.y = 0.5;
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 8), armour);
  silo.position.set(0.3, 0.95, 0);
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 8), additive(0xff6020, 0.9));
  hatch.position.set(0.3, 1.24, 0);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 4), concrete);
  post.position.set(-0.42, 0.95, 0.1);
  const dish = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.12, 8, 1, true), new THREE.MeshPhongMaterial({ color: 0xa0a4b0, flatShading: true, side: DS, shininess: 90, specular: 0xffffff }));
  dish.position.set(-0.42, 1.22, 0.1); dish.rotation.x = 0.8; dish.name = 'dish';
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), additive(0xff2020));
  lamp.position.set(0, 0.82, 0.45); lamp.name = 'lamp';
  g.add(pad, bunker, silo, hatch, post, dish, lamp);
  return g;
})();

// --- missile
const missileTpl = (() => {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.62, 6), new THREE.MeshPhongMaterial({ color: 0xdedede, flatShading: true, shininess: 90, specular: 0xffffff }));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 6), new THREE.MeshPhongMaterial({ color: 0xd02424, flatShading: true, shininess: 90, specular: 0xffffff }));
  nose.position.y = 0.43;
  g.add(body, nose);
  const finMat = new THREE.MeshPhongMaterial({ color: 0x9a2020, flatShading: true, side: DS });
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(prismXY([[0, -0.32], [0.2, -0.36], [0, -0.12]], -0.012, 0.012), finMat);
    f.rotation.y = (i / 3) * Math.PI * 2;
    g.add(f);
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.55, 6), additive(0xffa030, 0.95));
  flame.rotation.z = Math.PI; flame.position.y = -0.6; flame.name = 'flame';
  g.add(flame);
  return g;
})();

const bombGeo = new THREE.SphereGeometry(0.14, 8, 6).scale(1.5, 1, 1);
const bombMat = new THREE.MeshPhongMaterial({ color: 0x3a3e48, flatShading: true, shininess: 80, specular: 0xffffff });
const orbGeo = new THREE.SphereGeometry(0.17, 8, 6);
const orbMat = additive(0xff50d0);
const boltGeo = new THREE.BoxGeometry(0.85, 0.06, 0.06);
const boltHaloGeo = new THREE.BoxGeometry(1.05, 0.2, 0.2);
const boltMat = additive(0xd8ffff), boltHaloMat = additive(0x2aa8ff, 0.55);

// ---------------------------------------------------------------- audio (synthesized)
let actx = null, master = null, noiseBuf = null, muted = localStorage.getItem('riftwing.mute') === '1';
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = actx.createGain(); master.gain.value = muted ? 0 : 0.55; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startMusic();
}
function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function tone(type, f0, f1, dur, vol, when = 0) {
  if (!actx) return;
  const t = actx.currentTime + when, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, t, 0.005, vol, dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, type, f0, f1, q = 1) {
  if (!actx) return;
  const t = actx.currentTime, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  env(g, t, 0.01, vol, dur); s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.1);
}
const sfx = {
  laser: () => tone('square', 1500, 320, 0.07, 0.025),
  hit: () => tone('square', 260, 120, 0.05, 0.05),
  boom: s => { noise(0.4 + s * 0.4, 0.35 * Math.min(1.4, s), 'lowpass', 1800 * s + 400, 80); tone('sine', 120, 30, 0.3 + s * 0.2, 0.35 * Math.min(1.3, s)); },
  launch: () => noise(0.7, 0.12, 'bandpass', 300, 2200, 2),
  bomb: () => tone('triangle', 900, 180, 0.4, 0.07),
  orb: () => tone('sine', 900, 500, 0.15, 0.05),
  power: () => { [0, 0.07, 0.14, 0.21].forEach((w, i) => tone('square', [660, 880, 1100, 1320][i], [660, 880, 1100, 1320][i], 0.09, 0.045, w)); },
  emp: () => { tone('sawtooth', 1800, 50, 0.9, 0.12); noise(0.9, 0.25, 'highpass', 6000, 300); tone('sine', 90, 30, 0.6, 0.35); },
  sector: () => { [0, 0.12, 0.24].forEach((w, i) => tone('triangle', [523, 659, 784][i], [523, 659, 784][i], 0.25, 0.08, w)); },
};
// a small synth bass line with hats, scheduled just ahead of time
let musicTimer = null, nextNote = 0, step16 = 0;
const BASS = [45, 0, 45, 57, 0, 45, 55, 0, 43, 0, 43, 55, 0, 43, 52, 53, 41, 0, 41, 53, 0, 41, 52, 0, 40, 0, 40, 52, 0, 47, 48, 52];
function startMusic() {
  if (musicTimer) return;
  nextNote = actx.currentTime + 0.1;
  musicTimer = setInterval(() => {
    if (!actx || G.paused) return;
    const sp = 60 / 128 / 4;
    while (nextNote < actx.currentTime + 0.15) {
      const t = nextNote, n = BASS[step16 % BASS.length];
      const loud = G.state === 'title' ? 0.5 : 1;
      if (n) {
        const o = actx.createOscillator(), g = actx.createGain(), f = actx.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12);
        f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(160, t + 0.18);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07 * loud, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + 0.25);
      }
      if (step16 % 4 === 2 && G.state !== 'title') {
        const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
        s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 7000;
        g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + 0.06);
      }
      if (step16 % 8 === 0 && G.state !== 'title') {
        const o = actx.createOscillator(), g = actx.createGain();
        o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
        g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.16);
      }
      nextNote += sp; step16++;
    }
  }, 25);
}
function setMuted(m) {
  muted = m; localStorage.setItem('riftwing.mute', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
  $('mute').style.opacity = m ? 0.4 : 1;
}

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', paused: false, t: 0, camX: 0, speed: 6, dist: 0, score: 0,
  best: +(localStorage.getItem('riftwing.best') || 0), lives: 3, sector: 1, shake: 0,
  fireT: 0, bombT: 0, deadT: 0, invuln: 0, saucerT: 4, overT: 0,
  shield: 0, beam: 0, emps: 0, powerT: 14, pendingBomb: 0,
};
const ship = { rx: -3.8, ry: 0, tx: -3.8, ty: 0, vx: 0, vy: 0, svy: 0, group: buildShip(), gun: 0 };
scene.add(ship.group);
const saucers = [], bases = [], missiles = [], orbs = [], bolts = [], bombs = [], powerups = [];
const diff = () => Math.min(1, (G.sector - 1) / 6);
const shipX = () => G.camX + ship.rx;

function explode(x, y, size, debrisColors = [0x8a8a9a, 0x555566, 0xff8a30]) {
  const n = (26 * size) | 0;
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(2, 9) * Math.sqrt(size), w = Math.random();
    glow.emit(x, y, rand(0, 1), Math.cos(a) * sp, Math.sin(a) * sp, rand(-2, 3), rand(0.25, 0.7), rand(0.18, 0.35) * size, 0.04,
      1, 0.55 + w * 0.45, 0.2 + w * 0.6, 1, 2.2, -3);
  }
  for (let i = 0; i < 6 + size * 4; i++) {
    glow.emit(x + rand(-0.3, 0.3) * size, y + rand(-0.3, 0.3) * size, 0.6, rand(-1.5, 1.5), rand(-1, 2), 0, rand(0.3, 0.55),
      rand(0.8, 1.3) * size, rand(2, 3) * size, 1, rand(0.35, 0.6), 0.12, 0.9, 1.5, 1);
  }
  glow.emit(x, y, 1, 0, 0, 0, 0.18, 1.5 * size, 4 * size, 1, 0.95, 0.8, 1, 0, 0);
  for (let i = 0; i < 6 + size * 6; i++) {
    const g = rand(0.08, 0.2);
    smoke.emit(x + rand(-0.4, 0.4), y + rand(-0.4, 0.4), rand(-0.5, 0.5), rand(-1.5, 1.5), rand(-0.5, 2), 0, rand(1, 2.2),
      rand(0.5, 0.9) * size, rand(1.8, 3) * size, g, g * 0.8, g * 1.1, 0.7, 1.2, 0.6);
  }
  spawnDebris(x, y, (5 + size * 6) | 0, debrisColors, 4 + size * 3);
  spawnRing(x, y, size);
  flashes.push({ x, y, color: 0xffa040, i0: 140 * size, t: 0, dur: 0.45 + size * 0.25, dist: 9 + 6 * size });
  G.shake = Math.min(1.2, G.shake + 0.3 * size);
  sfx.boom(size);
}
function sparks(x, y, color = [0.6, 0.9, 1], n = 6) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(2, 6);
    glow.emit(x, y, 0.3, Math.cos(a) * sp, Math.sin(a) * sp, rand(-1, 1), rand(0.15, 0.35), 0.15, 0.03, color[0], color[1], color[2], 1, 3, -6);
  }
  glow.emit(x, y, 0.4, 0, 0, 0, 0.12, 0.6, 1.2, color[0], color[1], color[2], 0.8, 0, 0);
}
function addScore(n) { G.score += n; }
function banner(text, sub = '') {
  const b = $('banner');
  b.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

function gapAt(x) {
  const f = terrain.floorAt(x), c = Math.min(terrain.ceilAt(x), halfH - 0.8);
  return [f, c];
}
function safeY(x) {
  let lo = -halfH, hi = halfH;
  for (let k = -1.5; k <= 3; k += 0.5) {
    const [f, c] = gapAt(x + k);
    lo = Math.max(lo, f); hi = Math.min(hi, c);
  }
  return hi > lo ? (lo + hi) / 2 : (terrain.floorAt(x) + Math.min(terrain.ceilAt(x), halfH)) / 2;
}

function newWorld() {
  for (const g of chunks.values()) disposeGroup(g);
  chunks.clear();
  terrain = new Terrain((Math.random() * 1e9) | 0);
  G.camX = 0;
}
function startGame() {
  initAudio();
  G.state = 'play'; G.score = 0; G.lives = 3; G.sector = 1; G.dist = 0; G.speed = 6;
  G.saucerT = 3.5; G.invuln = 1.5; G.fireT = 0; G.bombT = 0;
  G.shield = 0; G.beam = 0; G.emps = 0; G.powerT = 14; G.pendingBomb = 0;
  for (const p of powerups) p.dead = true;
  terrain.d = 0;
  for (const p of terrain.pads) p.used = true; // no surprise silos left from the attract run
  ship.group.visible = true;
  $('titlescreen').classList.add('hidden'); $('overscreen').classList.add('hidden'); $('hud').classList.remove('hidden');
  updateLives();
  banner('SECTOR 1', 'DRAG TO FLY · TAP TO BOMB');
}
function updateLives() {
  const svg = '<svg viewBox="0 0 22 11"><path d="M21 5.5 L6 1 L1 2.5 L3 5.5 L1 8.5 L6 10 Z" fill="#9fe8ff"/></svg>';
  $('lives').innerHTML = svg.repeat(Math.max(0, G.lives));
}
function shipDestroyed() {
  const x = shipX(), y = ship.ry;
  explode(x, y, 2.2, [0xc4cad8, 0x4a5670, 0xff6a24, 0xc4cad8]);
  ship.group.visible = false;
  G.shield = 0; G.beam = 0; G.pendingBomb = 0; beamSound(false);
  G.lives--; updateLives();
  G.state = 'dead'; G.deadT = 1.8;
}
function respawn() {
  if (G.lives <= 0) { gameOver(); return; }
  ship.rx = ship.tx = -halfW * 0.5;
  ship.ry = ship.ty = safeY(shipX());
  ship.vx = ship.vy = ship.svy = 0;
  ship.group.visible = true;
  G.state = 'play'; G.invuln = 2.5;
  const sx = shipX();
  for (const m of missiles) if (Math.abs(m.x - sx) < 8) { m.dead = true; explode(m.x, m.y, 0.5); }
  for (const o of orbs) if (Math.abs(o.x - sx) < 8) o.dead = true;
}
function hurtShip() {
  if (G.invuln > 0) return;
  if (G.shield > 0) { G.shieldHit = 0.25; return; } // the shield takes it
  shipDestroyed();
}
function gameOver() {
  G.state = 'over'; G.overT = 0; G.emps = 0;
  const score = Math.floor(G.score), isBest = score > G.best;
  if (isBest) { G.best = score; localStorage.setItem('riftwing.best', String(score)); }
  $('finalscore').textContent = score.toLocaleString();
  $('newbest').classList.toggle('hidden', !isBest);
  $('overinfo').textContent = `SECTOR ${G.sector} · BEST ${G.best.toLocaleString()}`;
  $('overtap').style.visibility = 'hidden';
  $('overscreen').classList.remove('hidden');
  $('hud').classList.add('hidden');
}
function showTitle() {
  $('titlebest').textContent = G.best ? `BEST ${G.best.toLocaleString()}` : '';
}

// ---------------------------------------------------------------- input
const keys = new Set();
let touch = null;
const worldPerPx = () => (2 * halfH) / window.innerHeight;
function isUI(e) { return e.target.closest && e.target.closest('button, a'); }
window.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  initAudio();
  if (touch) return;
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
});
window.addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id) return;
  const k = worldPerPx() * 1.35, dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  touch.x = e.clientX; touch.y = e.clientY;
  if (G.state === 'play' && !G.paused) { ship.tx += dx * k; ship.ty -= dy * k; }
});
function endTouch(e) {
  if (!touch || e.pointerId !== touch.id) return;
  const moved = Math.hypot(e.clientX - touch.sx, e.clientY - touch.sy), dt = performance.now() - touch.t;
  touch = null;
  if (moved < 14 && dt < 300) tap();
}
window.addEventListener('pointerup', endTouch);
window.addEventListener('pointercancel', e => { if (touch && e.pointerId === touch.id) touch = null; });
function tap() {
  if (G.paused) { setPaused(false); return; }
  if (G.state === 'title') startGame();
  else if (G.state === 'over') { if (G.overT > 1) startGame(); }
  else if (G.state === 'play') {
    if (G.emps > 0) {
      // wait a moment to see if a second tap follows
      if (G.pendingBomb > 0) { G.pendingBomb = 0; fireEMP(); } else G.pendingBomb = 0.3;
    } else dropBomb();
  }
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === ' ' || k === 'b' || k === 'x' || k === 'enter') {
    e.preventDefault();
    if (G.state === 'play' && !G.paused && k !== 'enter') dropBomb(); else tap();
  }
  if (k === 'p' || k === 'escape') { if (G.state === 'play' || G.state === 'dead') setPaused(!G.paused); }
  if (k === 'm') setMuted(!muted);
  if (k === 'e' && G.state === 'play' && !G.paused) fireEMP();
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
$('mute').addEventListener('click', () => { initAudio(); setMuted(!muted); });
$('pause').addEventListener('click', () => setPaused(!G.paused));
function setPaused(p) {
  if (p && !(G.state === 'play' || G.state === 'dead')) return;
  G.paused = p;
  $('pausescreen').classList.toggle('hidden', !p);
  if (actx) p ? actx.suspend() : actx.resume();
}
// a phone keeps a hidden page's sound playing: go silent on every screen while hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { setPaused(true); if (actx) actx.suspend(); }
  else if (actx && !G.paused) actx.resume();
});
window.addEventListener('pagehide', () => { if (actx) actx.suspend(); });


// ---------------------------------------------------------------- weapons
function fireLaser() {
  const x = shipX() + 1.15, y = ship.ry + Math.sin(ship.group.rotation.z) * 1.1;
  const core = new THREE.Mesh(boltGeo, boltMat), halo = new THREE.Mesh(boltHaloGeo, boltHaloMat);
  core.add(halo); core.position.set(x, y, 0); core.renderOrder = 3; scene.add(core);
  bolts.push({ x, y, vx: G.speed + 32, m: core, life: 1.2 });
  glow.emit(x, y, 0.3, G.speed, 0, 0, 0.08, 0.5, 0.9, 0.5, 0.9, 1, 1, 0, 0);
  if (G.state !== 'title') sfx.laser();
}
function dropBomb() {
  if (G.state !== 'play' || G.bombT > 0 || bombs.length >= 3) return;
  G.bombT = 0.4;
  const m = new THREE.Mesh(bombGeo, bombMat);
  const x = shipX() - 0.1, y = ship.ry - 0.3;
  m.position.set(x, y, 0); scene.add(m);
  bombs.push({ x, y, vx: G.speed + 2 + ship.vx * 0.3, vy: ship.vy * 0.3 - 1, m, t: 0 });
  sfx.bomb();
}

// ---------------------------------------------------------------- spawning
function spawnSaucers() {
  const d = diff(), x0 = G.camX + halfW + 1.5;
  const [f, c] = gapAt(x0);
  const lo = f + 1.4, hi = c - 1.4;
  if (hi < lo) return;
  const formation = Math.random() < 0.25 + d * 0.25;
  const count = formation ? 3 : 1;
  const pattern = Math.random() < 0.35 + d * 0.2 ? 'hunter' : 'wave';
  const baseY = rand(lo, hi), speed = -rand(1.5, 3) - d * 1.5;
  for (let i = 0; i < count; i++) {
    const g = saucerTpl.clone();
    const hull = g.getObjectByName('hull'); hull.material = saucerHullMat.clone();
    g.rotation.x = 0.38;
    scene.add(g);
    saucers.push({ x: x0 + i * 1.9, y: baseY, by: baseY, vx: speed, pattern, ph: i * 0.9 + rand(0, 6), amp: rand(1, 2.4), w: rand(1.5, 2.6),
      hp: 2, m: g, hull, flash: 0, fireT: rand(1.2, 2.8) });
  }
}
function spawnBase(p) {
  const g = baseTpl.clone();
  g.position.set(p.x, p.y, 0);
  scene.add(g);
  bases.push({ x: p.x, y: p.y, m: g, hp: 3, cool: 0.8 + Math.random(), dish: g.getObjectByName('dish'), flash: 0 });
}
function launchMissile(b) {
  const m = missileTpl.clone();
  scene.add(m);
  missiles.push({ x: b.x + 0.3, y: b.y + 1.2, a: Math.PI / 2 + rand(-0.1, 0.1), sp: 2.2, m, life: 6, flame: m.getObjectByName('flame') });
  for (let i = 0; i < 10; i++) smoke.emit(b.x + 0.3, b.y + 1.1, 0, rand(-2, 2), rand(0, 1), 0, rand(0.6, 1.2), 0.4, 1.4, 0.3, 0.28, 0.3, 0.8, 2, 0);
  flashes.push({ x: b.x, y: b.y + 1, color: 0xff8030, i0: 40, t: 0, dur: 0.4, dist: 8 });
  sfx.launch();
}

// ---------------------------------------------------------------- power-ups
// Fly through one to take it: a shield, a thick laser beam, or an EMP to keep
// for later (double-tap to set it off).
const SHIELD_TIME = 10, BEAM_TIME = 8, EMP_MAX = 3;
const POWER = {
  shield: { color: 0x40e0ff, name: 'SHIELD', sub: 'FOR 10 SECONDS' },
  beam:   { color: 0xff4ccf, name: 'MEGA BEAM', sub: 'FOR 8 SECONDS' },
  emp:    { color: 0xffe14a, name: 'EMP', sub: 'DOUBLE-TAP TO FIRE' },
};
const FRESNEL_VS = `varying vec3 vN; varying vec3 vV;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const FRESNEL_FS = `uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); f = pow(f, 2.2); gl_FragColor = vec4(uColor * (0.1 + f * 1.5) * uAlpha, 1.0); }`;
const fresnelMat = color => new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
  vertexShader: FRESNEL_VS, fragmentShader: FRESNEL_FS,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});
const powerTpl = {};
for (const [type, P] of Object.entries(POWER)) {
  const g = new THREE.Group();
  const coreGeo = type === 'shield' ? new THREE.IcosahedronGeometry(0.3, 0)
    : type === 'beam' ? new THREE.OctahedronGeometry(0.28, 0).scale(1.9, 0.7, 0.7)
    : new THREE.DodecahedronGeometry(0.27, 0);
  const core = new THREE.Mesh(coreGeo, new THREE.MeshPhongMaterial({ color: P.color, emissive: P.color, emissiveIntensity: 0.45, flatShading: true, shininess: 120, specular: 0xffffff }));
  core.name = 'core';
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 12), fresnelMat(P.color));
  g.add(core, shell);
  const rings = type === 'emp' ? 3 : 2;
  for (let i = 0; i < rings; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.5 + i * 0.06, 0.025, 4, 28), additive(P.color, 0.85));
    r.rotation.set(i * 1.1, i * 0.7, 0); r.name = 'ring' + i;
    g.add(r);
  }
  powerTpl[type] = g;
}
function spawnPowerup() {
  const x = G.camX + halfW + 1.5;
  const [f, c] = gapAt(x);
  if (c - f < 3) return false;
  const roll = Math.random();
  const type = roll < 0.36 ? 'shield' : roll < 0.7 ? 'beam' : 'emp';
  const m = powerTpl[type].clone();
  scene.add(m);
  powerups.push({ type, x, y: rand(f + 1.5, c - 1.5), m, ph: rand(0, 6) });
  return true;
}
function collectPowerup(p) {
  p.dead = true;
  const P = POWER[p.type];
  if (p.type === 'shield') G.shield = SHIELD_TIME;
  else if (p.type === 'beam') { G.beam = BEAM_TIME; beamSound(true); }
  else G.emps = Math.min(EMP_MAX, G.emps + 1);
  banner(P.name, P.sub);
  const c = new THREE.Color(P.color);
  for (let i = 0; i < 24; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(2, 5);
    glow.emit(p.x, p.y, 0.3, Math.cos(a) * sp, Math.sin(a) * sp, 0, rand(0.3, 0.6), 0.3, 0.05, c.r, c.g, c.b, 1, 2, 0);
  }
  spawnRing(p.x, p.y, 0.7, P.color);
  flashes.push({ x: p.x, y: p.y, color: P.color, i0: 50, t: 0, dur: 0.4, dist: 8 });
  addScore(100);
  sfx.power();
}
function updatePowerups(dt, active, playing, right, left) {
  if (playing) {
    G.powerT -= dt;
    if (G.powerT <= 0) G.powerT = spawnPowerup() ? rand(20, 30) : 2;
  }
  for (const p of powerups) {
    p.ph += dt * 2;
    p.x -= 0.8 * dt;
    const [f, c] = gapAt(p.x);
    p.y = clamp(p.y + Math.cos(p.ph) * 0.6 * dt, f + 1, Math.max(f + 1, c - 1));
    p.m.position.set(p.x, p.y + Math.sin(p.ph) * 0.2, 0);
    p.m.getObjectByName('core').rotation.set(p.ph * 0.7, p.ph, 0);
    for (let i = 0; i < 3; i++) { const r = p.m.getObjectByName('ring' + i); if (r) { r.rotation.x += dt * (1.5 + i); r.rotation.y += dt * (1 + i * 0.5); } }
    reqLight(p.x, p.y, 1, POWER[p.type].color, 6, 5);
    if (playing && shipHits(p.x, p.y, 0.8, 0.8)) collectPowerup(p);
    if (p.x < left - 2) p.dead = true;
  }
}

// --- shield bubble around the ship
const shieldGroup = new THREE.Group();
const shieldShell = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), fresnelMat(0x40e0ff));
const shieldWire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.02, 1), new THREE.MeshBasicMaterial({ color: 0x40e0ff, wireframe: true, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
shieldGroup.add(shieldShell, shieldWire);
shieldGroup.scale.set(1.6, 0.95, 1.3);
shieldGroup.visible = false;
scene.add(shieldGroup);
function updateShield(dt) {
  const on = G.shield > 0 && G.state === 'play';
  shieldGroup.visible = on && (G.shield > 2 || ((G.shield * 8) | 0) % 2 === 0);
  if (!on) return;
  if (G.shieldHit > 0) G.shieldHit -= dt;
  const hit = G.shieldHit > 0 ? 1 : 0;
  shieldGroup.position.copy(ship.group.position);
  shieldWire.rotation.y += dt * 0.8; shieldWire.rotation.x += dt * 0.3;
  shieldShell.material.uniforms.uAlpha.value = 0.5 + Math.sin(G.t * 9) * 0.1 + hit * 1.2;
  shieldWire.material.opacity = 0.1 + hit * 0.5;
  reqLight(shipX(), ship.ry, 1.5, 0x40e0ff, 6 + hit * 30, 6);
}

// --- the thick laser beam
const beamGroup = new THREE.Group();
const beamBox = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
const beamLayers = [
  [new THREE.Mesh(beamBox, additive(0xffffff, 0.95)), 0.13],
  [new THREE.Mesh(beamBox, additive(0xff4ccf, 0.6)), 0.42],
  [new THREE.Mesh(beamBox, additive(0x8a2aff, 0.22)), 0.85],
];
for (const [m] of beamLayers) { m.renderOrder = 3; beamGroup.add(m); }
beamGroup.visible = false;
scene.add(beamGroup);
function updateBeam(dt) {
  const x0 = shipX() + 1.1, y = ship.ry + Math.sin(ship.group.rotation.z) * 1.1;
  const right = G.camX + halfW + 1;
  let x1 = x0, blocked = false;
  while (x1 < right) {
    x1 += 0.2;
    if (y < terrain.floorAt(x1) || y > terrain.ceilAt(x1)) { blocked = true; break; }
  }
  const len = x1 - x0;
  beamGroup.visible = true;
  beamGroup.position.set(x0, y, 0);
  const fade = G.beam < 1 ? G.beam : 1;
  for (const [m, w] of beamLayers) {
    const t = w * (0.85 + Math.random() * 0.3) * fade;
    m.scale.set(len, t, t);
  }
  for (let k = 0; k < 3; k++) reqLight(x0 + len * (k + 0.5) / 3, y, 1, 0xff4ccf, 12, 6);
  if (Math.random() < 0.6) glow.emit(x0, y, 0.3, G.speed, rand(-1, 1), 0, 0.12, 0.8, 1.4, 1, 0.5, 0.9, 1, 0, 0);
  if (blocked) {
    for (let i = 0; i < 2; i++) {
      const a = rand(Math.PI * 0.5, Math.PI * 1.5), sp = rand(2, 6);
      glow.emit(x1, y, 0.3, Math.cos(a) * sp, Math.sin(a) * sp, rand(-1, 1), rand(0.2, 0.4), 0.2, 0.04, 1, 0.6, 0.9, 1, 2, -5);
    }
    if (Math.random() < 0.3) smoke.emit(x1, y, 0, rand(-0.5, 0.5), rand(0.5, 1.5), 0, rand(0.6, 1), 0.3, 1, 0.3, 0.2, 0.3, 0.6, 1, 0);
  }
  // it cuts through everything in its path
  const inBeam = (ex, ey, r) => ex > x0 - r && ex < x1 + r && Math.abs(ey - y) < r + 0.25;
  for (const s of saucers) if (!s.dead && inBeam(s.x, s.y, 0.5)) {
    s.hp -= 7 * dt; s.flash = 0.05;
    if (s.hp <= 0) { s.dead = true; explode(s.x, s.y, 1.2); addScore(150); }
  }
  for (const m of missiles) if (!m.dead && inBeam(m.x, m.y, 0.3)) { m.dead = true; explode(m.x, m.y, 0.7, [0xdedede, 0xd02424]); addScore(50); }
  for (const o of orbs) if (!o.dead && inBeam(o.x, o.y, 0.2)) { o.dead = true; sparks(o.x, o.y, [1, 0.3, 0.8], 10); addScore(10); }
  for (const ba of bases) if (!ba.dead && ba.x > x0 - 1 && ba.x < x1 + 1 && Math.abs(ba.y + 0.6 - y) < 0.95) {
    ba.hp -= 4 * dt;
    if (Math.random() < 0.4) sparks(ba.x - 0.6, y, [1, 0.7, 0.3], 2);
    if (ba.hp <= 0) killBase(ba);
  }
}

// --- the EMP: a shockwave from the ship that destroys every enemy it reaches
const empShell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), fresnelMat(0x7ad8ff));
const empRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64), additive(0xd8f4ff, 0.9));
empShell.visible = empRing.visible = false;
empShell.renderOrder = empRing.renderOrder = 4;
scene.add(empShell, empRing);
let emp = null;
function fireEMP() {
  if (G.state !== 'play' || G.emps <= 0 || emp) return;
  G.emps--;
  emp = { cx: ship.rx, y: ship.ry, r: 0.5, max: Math.hypot(halfW * 2, halfH * 2) + 2 };
  flashes.push({ x: shipX(), y: ship.ry, color: 0x9ae4ff, i0: 260, t: 0, dur: 0.8, dist: 26 });
  G.shake = Math.min(1.2, G.shake + 0.6);
  sfx.emp();
}
function updateEMP(dt) {
  if (!emp) { empShell.visible = empRing.visible = false; return; }
  emp.r += 24 * dt;
  const cx = G.camX + emp.cx, k = emp.r / emp.max;
  if (k >= 1) { emp = null; empShell.visible = empRing.visible = false; return; }
  empShell.visible = empRing.visible = true;
  empShell.position.set(cx, emp.y, 0); empShell.scale.set(emp.r, emp.r, emp.r * 0.25);
  empShell.material.uniforms.uAlpha.value = (1 - k) * 1.3;
  empRing.position.set(cx, emp.y, 0.6); empRing.scale.setScalar(emp.r);
  empRing.material.opacity = (1 - k) * 0.9;
  for (let i = 0; i < 24; i++) {
    const a = rand(0, Math.PI * 2);
    glow.emit(cx + Math.cos(a) * emp.r, emp.y + Math.sin(a) * emp.r, 0.5, Math.cos(a) * 3, Math.sin(a) * 3, 0, rand(0.15, 0.3), rand(0.2, 0.4), 0.05, 0.6, 0.9, 1, 1, 1, 0);
  }
  for (let i = 0; i < 2; i++) {
    const a = rand(0, Math.PI * 2);
    reqLight(cx + Math.cos(a) * emp.r, emp.y + Math.sin(a) * emp.r, 1.5, 0x9ae4ff, 40 * (1 - k), 10);
  }
  const reached = (x, y) => Math.hypot(x - cx, y - emp.y) < emp.r;
  for (const s of saucers) if (!s.dead && reached(s.x, s.y)) { s.dead = true; explode(s.x, s.y, 1.2); addScore(150); }
  for (const m of missiles) if (!m.dead && reached(m.x, m.y)) { m.dead = true; explode(m.x, m.y, 0.7, [0xdedede, 0xd02424]); addScore(50); }
  for (const o of orbs) if (!o.dead && reached(o.x, o.y)) { o.dead = true; sparks(o.x, o.y, [0.6, 0.9, 1], 8); addScore(10); }
  for (const ba of bases) if (!ba.dead && reached(ba.x, ba.y + 0.5)) killBase(ba);
}

// --- a steady hum while the beam is on
let beamOsc = null;
function beamSound(on) {
  if (!actx) return;
  if (on && !beamOsc) {
    const o = actx.createOscillator(), o2 = actx.createOscillator(), f = actx.createBiquadFilter(), g = actx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 110; o2.type = 'square'; o2.frequency.value = 221;
    f.type = 'lowpass'; f.frequency.value = 1400;
    g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.045, actx.currentTime + 0.1);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(); o2.start();
    beamOsc = { o, o2, g };
  } else if (!on && beamOsc) {
    const b = beamOsc, t = actx.currentTime;
    b.g.gain.setValueAtTime(b.g.gain.value, t); b.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    b.o.stop(t + 0.2); b.o2.stop(t + 0.2);
    beamOsc = null;
  }
}

// ---------------------------------------------------------------- update
const shipPts = [[1.05, 0], [0.4, 0.15], [0.4, -0.12], [-0.3, 0.18], [-0.3, -0.12], [-0.85, 0.2], [-0.85, -0.1], [-0.95, 0.58]];
const inEll = (px, py, ex, ey, rx, ry) => ((px - ex) / rx) ** 2 + ((py - ey) / ry) ** 2 < 1;
function shipHits(ex, ey, rx, ry) {
  const sx = shipX(), sy = ship.ry;
  if (Math.abs(ex - sx) > 2 + rx || Math.abs(ey - sy) > 1.2 + ry) return false;
  const a = ship.group.rotation.z, ca = Math.cos(a), sa = Math.sin(a), cr = Math.cos(ship.group.rotation.x);
  for (const [lx, ly0] of shipPts) {
    const ly = ly0 * cr;
    if (inEll(sx + lx * ca - ly * sa, sy + lx * sa + ly * ca, ex, ey, rx, ry)) return true;
  }
  return false;
}
function shipTerrainHit() {
  const sx = shipX(), sy = ship.ry;
  const a = ship.group.rotation.z, ca = Math.cos(a), sa = Math.sin(a), cr = Math.cos(ship.group.rotation.x);
  for (const [lx, ly0] of shipPts) {
    const ly = ly0 * cr * 0.85;
    const px = sx + lx * 0.9 * ca - ly * sa, py = sy + lx * 0.9 * sa + ly * ca;
    if (py < terrain.floorAt(px) || py > terrain.ceilAt(px)) return true;
  }
  return false;
}

function updateShip(dt) {
  const grp = ship.group;
  if (G.state === 'title') {
    // attract mode: the ship flies itself
    ship.tx = -halfW * 0.5 + Math.sin(G.t * 0.4) * 1.2;
    ship.ty = safeY(shipX() + 1.5) + Math.sin(G.t * 1.3) * 0.6;
  } else if (G.state === 'play' && !G.paused) {
    const kv = 11 * dt;
    if (keys.has('arrowup') || keys.has('w')) ship.ty += kv;
    if (keys.has('arrowdown') || keys.has('s')) ship.ty -= kv;
    if (keys.has('arrowleft') || keys.has('a')) ship.tx -= kv;
    if (keys.has('arrowright') || keys.has('d')) ship.tx += kv;
  }
  ship.tx = clamp(ship.tx, -halfW + 1.3, halfW * 0.35);
  ship.ty = clamp(ship.ty, -halfH + 0.9, halfH - 0.9);
  const k = Math.min(1, dt * 13);
  const nx = ship.rx + (ship.tx - ship.rx) * k, ny = ship.ry + (ship.ty - ship.ry) * k;
  ship.vx = (nx - ship.rx) / Math.max(dt, 1e-4); ship.vy = (ny - ship.ry) / Math.max(dt, 1e-4);
  ship.rx = nx; ship.ry = ny;
  ship.svy = lerp(ship.svy, ship.vy, Math.min(1, dt * 7));
  const vy = ship.svy;
  // the tilt and dip that show it is a 3D ship
  grp.rotation.x = clamp(0.3 - vy * 0.055, -0.45, 0.95) + Math.sin(G.t * 1.7) * 0.04;
  grp.rotation.z = clamp(vy * 0.04, -0.42, 0.42) + Math.sin(G.t * 1.1) * 0.02;
  grp.rotation.y = clamp(-ship.vx * 0.02, -0.25, 0.25);
  grp.position.set(shipX(), ship.ry + Math.sin(G.t * 2.1) * 0.04, 0);
  // engines
  const boost = clamp(1 + ship.vx * 0.06, 0.6, 1.6);
  for (const f of grp.userData.flames) f.scale.set(1, (0.75 + Math.random() * 0.5) * boost, 1);
  grp.userData.engineLight.intensity = grp.visible ? 4 + Math.random() * 2 : 0;
  grp.userData.navR.visible = (G.t % 1) < 0.5;
  if (grp.visible && Math.random() < 0.7) {
    const wx = shipX() - 1.6;
    glow.emit(wx, ship.ry + rand(-0.05, 0.05), rand(-0.2, 0.4), -rand(1, 3), 0, 0, rand(0.15, 0.3), 0.32, 0.05, 0.3, 0.75, 1, 0.8, 1, 0);
  }
  if (G.invuln > 0) {
    G.invuln -= dt;
    if (G.state === 'play') grp.visible = G.invuln <= 0 || ((G.invuln * 10) | 0) % 2 === 0;
  }

  // guns
  if ((G.state === 'play' || G.state === 'title') && !G.paused) {
    G.fireT -= dt;
    if (G.beam > 0 && G.state === 'play') updateBeam(dt);
    else if (G.fireT <= 0) { fireLaser(); G.fireT = G.state === 'title' ? 0.35 : 0.15; }
  }
  if (G.bombT > 0) G.bombT -= dt;

  // terrain
  if (G.state === 'play') {
    if (shipTerrainHit()) {
      if (G.invuln > 0 || G.shield > 0) {
        const [f, c] = gapAt(shipX());
        ship.ry = ship.ty = clamp(ship.ry, f + 0.6, Math.max(f + 0.6, c - 0.6));
      } else shipDestroyed();
    }
  }
}

function updateEntities(dt) {
  const d = diff(), playing = G.state === 'play', active = G.state === 'play' || G.state === 'dead';
  const sx = shipX(), sy = ship.ry, right = G.camX + halfW, left = G.camX - halfW;

  // spawns
  if (active) {
    G.saucerT -= dt;
    if (G.saucerT <= 0) { spawnSaucers(); G.saucerT = rand(2.4, 4.2) - d * 1.4; }
  }
  for (const p of terrain.pads) {
    if (p.used || p.x > right + 3) continue;
    p.used = true;
    if (active && p.x > right - 2) spawnBase(p);
  }
  if (terrain.pads.length > 40) terrain.pads = terrain.pads.filter(p => !p.used);

  // saucers
  for (const s of saucers) {
    s.x += s.vx * dt;
    s.ph += s.w * dt;
    if (s.pattern === 'hunter' && s.x > sx) s.by += clamp(sy - s.by, -1.6 * dt, 1.6 * dt);
    let y = s.by + Math.sin(s.ph) * s.amp;
    const [f, c] = gapAt(s.x);
    y = clamp(y, f + 1, Math.max(f + 1, c - 0.9));
    s.y = lerp(s.y, y, Math.min(1, dt * 6));
    s.m.position.set(s.x, s.y, 0);
    s.m.rotation.y += dt * 3;
    if (s.flash > 0) { s.flash -= dt; s.hull.material.emissive.setHex(s.flash > 0 ? 0xff6040 : 0x000000); }
    reqLight(s.x, s.y - 0.4, 1, 0x40ff90, 3, 4);
    if (active && G.sector >= 2 && s.x > sx + 2.5 && s.x < right - 0.5) {
      s.fireT -= dt;
      if (s.fireT <= 0) {
        s.fireT = rand(2.6, 4.4) - d * 1.2;
        const a = Math.atan2(sy - s.y, sx - s.x), sp = 4.5 + d * 2.5;
        const m = new THREE.Mesh(orbGeo, orbMat); m.position.set(s.x, s.y, 0); scene.add(m);
        orbs.push({ x: s.x, y: s.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, m, life: 5 });
        sfx.orb();
      }
    }
    if (playing && shipHits(s.x, s.y, 0.95, 0.38)) {
      s.dead = true; explode(s.x, s.y, 1.2);
      hurtShip();
    }
    if (s.x < left - 3) s.dead = true;
  }

  // bases
  for (const b of bases) {
    b.dish.rotation.y += dt * 2;
    b.m.getObjectByName('lamp').visible = (G.t * 2 + b.x) % 1 < 0.5;
    if (b.flash > 0) b.flash -= dt;
    b.cool -= dt;
    const dx = b.x - sx;
    if (active && b.cool <= 0 && b.x < right - 0.5 && dx > -2 && dx < 12 && missiles.length < 5) {
      launchMissile(b); b.cool = rand(2.2, 3.4) - d * 1.1;
    }
    if (b.x < left - 4) b.dead = true;
  }

  // missiles
  for (const m of missiles) {
    m.life -= dt;
    m.sp = Math.min(7.5 + d * 2, m.sp + 5 * dt);
    if (active && m.life < 5.6) {
      const want = Math.atan2(sy - m.y, sx + 1 - m.x);
      let da = want - m.a;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      m.a += clamp(da, -1.25 * dt, 1.25 * dt);
    }
    m.x += Math.cos(m.a) * m.sp * dt; m.y += Math.sin(m.a) * m.sp * dt;
    m.m.position.set(m.x, m.y, 0);
    m.m.rotation.set(0, 0, m.a - Math.PI / 2);
    m.m.rotateY(G.t * 6);
    m.flame.scale.set(1, 0.7 + Math.random() * 0.6, 1);
    const tx = m.x - Math.cos(m.a) * 0.6, ty = m.y - Math.sin(m.a) * 0.6;
    reqLight(tx, ty, 0.8, 0xff8a30, 14 + Math.random() * 6, 6);
    glow.emit(tx, ty, 0, -Math.cos(m.a) * 2, -Math.sin(m.a) * 2, 0, 0.2, 0.35, 0.1, 1, 0.6, 0.2, 1, 1, 0);
    if (Math.random() < 0.6) smoke.emit(tx, ty, rand(-0.1, 0.1), rand(-0.3, 0.3), rand(0, 0.5), 0, rand(0.8, 1.4), 0.25, 1.1, 0.5, 0.48, 0.52, 0.45, 1, 0.3);
    if (m.y < terrain.floorAt(m.x) - 0.2 && m.life < 5.7 || m.y > terrain.ceilAt(m.x)) { m.dead = true; explode(m.x, m.y, 0.6, [0xdedede, 0xd02424]); }
    if (playing && shipHits(m.x, m.y, 0.32, 0.32)) {
      m.dead = true; explode(m.x, m.y, 0.8, [0xdedede, 0xd02424]);
      hurtShip();
    }
    if (m.life <= 0 || m.x < left - 3 || m.y > halfH + 3) { m.dead = true; if (m.life <= 0) explode(m.x, m.y, 0.5); }
  }

  // enemy orbs
  for (const o of orbs) {
    o.life -= dt; o.x += o.vx * dt; o.y += o.vy * dt;
    o.m.position.set(o.x, o.y, 0);
    o.m.scale.setScalar(0.85 + Math.sin(G.t * 30) * 0.15);
    reqLight(o.x, o.y, 0.8, 0xff50d0, 5, 4);
    if (Math.random() < 0.5) glow.emit(o.x, o.y, 0, 0, 0, 0, 0.25, 0.4, 0.05, 1, 0.3, 0.8, 0.8, 0, 0);
    if (o.y < terrain.floorAt(o.x) || o.y > terrain.ceilAt(o.x)) { o.dead = true; sparks(o.x, o.y, [1, 0.3, 0.8]); }
    if (playing && shipHits(o.x, o.y, 0.2, 0.2)) {
      o.dead = true; sparks(o.x, o.y, [1, 0.3, 0.8], 12);
      hurtShip();
    }
    if (o.life <= 0 || o.x < left - 2) o.dead = true;
  }

  // laser bolts
  for (const b of bolts) {
    const px = b.x;
    b.life -= dt; b.x += b.vx * dt;
    b.m.position.set(b.x, b.y, 0);
    reqLight(b.x, b.y, 0.9, 0x40c8ff, 3, 4);
    if (b.y < terrain.floorAt(b.x) || b.y > terrain.ceilAt(b.x)) { b.dead = true; sparks(b.x - 0.4, b.y); continue; }
    const seg = (ex, ey, rx, ry) => ex > px - rx && ex < b.x + 0.5 + rx && Math.abs(ey - b.y) < ry;
    for (const s of saucers) if (!s.dead && seg(s.x, s.y, 0.9, 0.45)) {
      b.dead = true; s.hp--; s.flash = 0.08; sfx.hit();
      if (s.hp <= 0) { s.dead = true; explode(s.x, s.y, 1.2); if (G.state !== 'title') addScore(150); } else sparks(s.x - 0.6, b.y);
      break;
    }
    if (b.dead) continue;
    for (const m of missiles) if (!m.dead && seg(m.x, m.y, 0.3, 0.4)) {
      b.dead = m.dead = true; explode(m.x, m.y, 0.7, [0xdedede, 0xd02424]); addScore(50); break;
    }
    if (b.dead) continue;
    for (const o of orbs) if (!o.dead && seg(o.x, o.y, 0.2, 0.25)) { b.dead = o.dead = true; sparks(o.x, o.y, [1, 0.3, 0.8], 10); addScore(10); break; }
    if (b.dead) continue;
    for (const ba of bases) if (!ba.dead && seg(ba.x, ba.y + 0.6, 1.0, 0.7)) {
      b.dead = true; ba.hp--; sfx.hit(); sparks(ba.x - 0.8, b.y, [1, 0.7, 0.3]);
      if (ba.hp <= 0) killBase(ba);
      break;
    }
    if (b.life <= 0 || b.x > right + 3) b.dead = true;
  }

  // bombs
  for (const b of bombs) {
    b.t += dt;
    b.vy -= 15 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    b.m.position.set(b.x, b.y, 0);
    b.m.rotation.z = Math.atan2(b.vy, b.vx - G.speed * 0.6);
    if (((b.t * 8) | 0) % 2) reqLight(b.x, b.y, 0.6, 0xff2020, 2, 3);
    let hit = b.y < terrain.floorAt(b.x) || b.y > terrain.ceilAt(b.x);
    for (const ba of bases) if (!ba.dead && inEll(b.x, b.y, ba.x, ba.y + 0.5, 1.3, 0.8)) hit = true;
    for (const s of saucers) if (!s.dead && inEll(b.x, b.y, s.x, s.y, 0.9, 0.4)) hit = true;
    if (hit || b.t > 4) {
      b.dead = true;
      explode(b.x, b.y, 1.4, [0x5a3070, 0x8a4a80, 0x3a3e48]);
      const R = 2.4;
      for (const ba of bases) if (!ba.dead && Math.hypot(ba.x - b.x, ba.y + 0.4 - b.y) < R + 0.6) killBase(ba);
      for (const s of saucers) if (!s.dead && Math.hypot(s.x - b.x, s.y - b.y) < R) { s.dead = true; explode(s.x, s.y, 1.2); addScore(150); }
      for (const m of missiles) if (!m.dead && Math.hypot(m.x - b.x, m.y - b.y) < R) { m.dead = true; explode(m.x, m.y, 0.6); addScore(50); }
    }
  }

  updatePowerups(dt, active, playing, right, left);
  updateEMP(dt);

  // tidy up
  for (const list of [saucers, bases, missiles, orbs, bolts, bombs, powerups]) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].dead) { scene.remove(list[i].m); list.splice(i, 1); }
  }
}
function killBase(ba) {
  ba.dead = true;
  explode(ba.x, ba.y + 0.5, 1.9, [0x6a7058, 0x4a4c58, 0xff6020]);
  setTimeout(() => explode(ba.x + rand(-0.6, 0.6), ba.y + 0.8, 0.9), 140);
  addScore(300);
}

function update(dt) {
  G.t += dt;
  const spd = G.state === 'over' ? G.speed * 0.6 : G.speed;
  G.camX += spd * dt;
  if (G.state === 'play' || G.state === 'dead') {
    G.dist += spd * dt;
    G.score += spd * dt;
    const sec = 1 + Math.floor(G.dist / 320);
    if (sec > G.sector) {
      G.sector = sec;
      addScore(500 * (sec - 1));
      banner(`SECTOR ${sec}`, `BONUS ${500 * (sec - 1)}`);
      sfx.sector();
    }
    G.speed = Math.min(11.5, 6 + (G.sector - 1) * 0.7);
    terrain.d = diff();
  }
  if (G.state === 'dead') { G.deadT -= dt; if (G.deadT <= 0) respawn(); }
  if (G.pendingBomb > 0) { G.pendingBomb -= dt; if (G.pendingBomb <= 0) dropBomb(); }
  if (G.state === 'play') {
    if (G.shield > 0) G.shield -= dt;
    if (G.beam > 0) { G.beam -= dt; if (G.beam <= 0) beamSound(false); }
  }
  updateShield(dt);
  if (!(G.beam > 0 && G.state === 'play')) beamGroup.visible = false;
  if (G.state === 'over') {
    G.overT += dt;
    if (G.overT > 1) $('overtap').style.visibility = 'visible';
  }
  terrain.trim(G.camX - halfW - 20);
  updateChunks(); updateLayers(); updateStars(); updateSkyBodies();
  updateShip(dt);
  updateEntities(dt);
  glow.update(dt); smoke.update(dt); updateDebris(dt); updateRings(dt); updateFlashes(dt);
  // camera shake
  G.shake = Math.max(0, G.shake - dt * 2.2);
  const s = G.shake * G.shake * 0.6;
  camera.position.set(G.camX + rand(-s, s), rand(-s, s), CAM_Z);
  camera.rotation.z = rand(-s, s) * 0.02;
  // HUD
  const sc = Math.floor(G.score);
  if (sc !== G.shownScore) { G.shownScore = sc; $('score').textContent = sc.toLocaleString(); }
  const bestNow = Math.max(G.best, sc);
  if (bestNow !== G.shownBest) { G.shownBest = bestNow; $('hudbest').textContent = 'BEST ' + bestNow.toLocaleString(); }
  let pw = '';
  if (G.shield > 0) pw += `<span class="pw-s">SHIELD ${Math.ceil(G.shield)}</span>`;
  if (G.beam > 0) pw += `<span class="pw-b">BEAM ${Math.ceil(G.beam)}</span>`;
  if (G.emps > 0) pw += `<span class="pw-e">EMP ×${G.emps}</span>`;
  if (pw !== G.shownPw) { G.shownPw = pw; $('powers').innerHTML = pw; }
  if (G.sector !== G.shownSector) { G.shownSector = G.sector; $('sector').textContent = 'SECTOR ' + G.sector; }
}

// ---------------------------------------------------------------- loop
let last = performance.now(), perfAcc = 0, perfN = 0, perfSlow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, raw);
  if (!G.paused) update(dt);
  assignLights();
  renderer.render(scene, camera);
  // if the phone struggles, render fewer pixels
  perfAcc += raw; perfN++;
  if (perfN >= 90) {
    const avg = perfAcc / perfN;
    if (avg > 0.024 && pr > 1) { perfSlow++; if (perfSlow >= 2) { pr = Math.max(1, pr - 0.25); resize(); perfSlow = 0; } }
    else perfSlow = 0;
    perfAcc = 0; perfN = 0;
  }
}

window.addEventListener('resize', resize);
newWorld();
resize();
showTitle();
setMuted(muted);
ship.ry = ship.ty = safeY(shipX());
requestAnimationFrame(frame);
window.__riftwing = { G, ship, terrain: () => terrain, startGame, powerups, spawnPowerup };
