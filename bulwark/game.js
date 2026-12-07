// BULWARK — a one-thumb 3D arcade shooter for phones held upright.
// Forty aliens march back and forth and step lower at every edge. Shoot them
// down from behind shields that crumble under their bombs.
// three.js for the 3D; every model, the scenery and the sound are made in code.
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

// the browser's storage may be missing or blocked (private mode, embedded viewers): carry on without it
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- the field
// Everything that plays sits on the plane z = 0. Units: the field is 22 wide.
const FW = 22, HALF = FW / 2;
const SHIP_Y = 0.95;                 // the cannon's centre
const SHIELD_Y = 3.4;                // bottom of the shields
const COLS = 10, ROWS = 4;
const SP_X = 1.55, SP_Y = 1.45;      // alien spacing
const A_HW = 0.64, A_HH = 0.48;      // alien half width / half height, for hits
const TOP_Y = 27;                    // the top row's height at the start of wave 1
const STEP_X = 0.4, DROP = 0.8;      // one march step; the drop at an edge
const CAM_Z = 40, HORIZON = 8;       // the camera sits at the horizon's height

// ---------------------------------------------------------------- renderer, camera, view
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const FOG = 0x4a2050;
scene.fog = new THREE.Fog(FOG, 70, 620);
const camera = new THREE.PerspectiveCamera(40, 1, 1, 2200);
camera.position.set(0, HORIZON, CAM_Z);

// The camera never turns. Its frustum is shifted ("off-axis") so the play field
// always fills the same part of the screen, wherever the camera slides. When it
// slides with the player, only depth changes: the mountains drift and the models
// are seen from a slightly different angle.
let view = { x0: -12, x1: 12, y0: -8, y1: 40 }, pr = Math.min(window.devicePixelRatio || 1, 2), pxPerUnit = 20;
const shakeOff = { x: 0, y: 0 };
function updateProjection() {
  const cx = camera.position.x, cy = camera.position.y, s = camera.near / CAM_Z;
  const ox = shakeOff.x - cx, oy = shakeOff.y - cy;
  camera.projectionMatrix.makePerspective((view.x0 + ox) * s, (view.x1 + ox) * s, (view.y1 + oy) * s, (view.y0 + oy) * s, camera.near, camera.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight, a = w / h;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  let vw = FW + 1.4, vh = vw / a;
  if (vh < 36) { vh = 36; vw = vh * a; }       // wide screens: fit the height, see more scenery at the sides
  const y0 = clamp(31.5 - vh, -0.2 * vh, -4);  // room for the thumb below the ground, the score above the aliens
  view = { x0: -vw / 2, x1: vw / 2, y0, y1: y0 + vh };
  pxPerUnit = h / vh;
  const mp = atDepth(view.x0 * 0.62, view.y1 - vh * 0.2, MOON_Z);
  moon.position.x = mp.x; moon.position.y = mp.y;
  updateProjection();
  for (const p of particleSystems) p.mat.uniforms.uScale.value = pxPerUnit * pr * CAM_Z;
}

// ---------------------------------------------------------------- lights
scene.add(new THREE.AmbientLight(0x6a5a90, 0.55));
scene.add(new THREE.HemisphereLight(0x8a9aff, 0x401828, 0.6));
const moonLight = new THREE.DirectionalLight(0xd8d4ff, 1.6);
moonLight.position.set(-6, 10, 8);
scene.add(moonLight);
const duskLight = new THREE.DirectionalLight(0xff6a9a, 0.7); // the glow on the horizon, from behind
duskLight.position.set(5, 1, -8);
scene.add(duskLight);
// A fixed pool of point lights handed out each frame to the brightest things:
// explosions, shots, bombs. The edges of nearby models and blocks catch them.
const LIGHTS = 6;
const lightPool = [];
for (let i = 0; i < LIGHTS; i++) {
  const L = new THREE.PointLight(0xffffff, 0, 8, 2);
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

// ---------------------------------------------------------------- scenery
// Converts a spot on the field (fx, fy) to a world point at depth z that the
// camera, in its resting place, sees in the same spot.
const atDepth = (fx, fy, z) => {
  const k = (CAM_Z - z) / CAM_Z;
  return { x: fx * k, y: HORIZON + (fy - HORIZON) * k };
};

// sky: a big gradient plane far away, brightest at the horizon
{
  const z = -1500, geo = new THREE.PlaneGeometry(6000, 3200, 1, 48);
  const pos = geo.attributes.position, col = [];
  const stops = [[-2, 0x2a0e30], [7.6, 0xff7a8a], [9.5, 0xb83a74], [13, 0x5a1c5c], [20, 0x24104a], [32, 0x0c0624], [60, 0x050212]];
  const c = new THREE.Color(), c2 = new THREE.Color();
  geo.translate(0, 1300, 0);
  for (let i = 0; i < pos.count; i++) {
    const fy = HORIZON + (pos.getY(i) - HORIZON) / ((CAM_Z - z) / CAM_Z); // field height this vertex appears at
    let k = 0;
    while (k < stops.length - 2 && fy > stops[k + 1][0]) k++;
    const [ya, ca] = stops[k], [yb, cb] = stops[k + 1];
    c.setHex(ca).lerp(c2.setHex(cb), clamp((fy - ya) / (yb - ya), 0, 1));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
  sky.position.z = z; sky.renderOrder = -10;
  scene.add(sky);
}

// a pale moon, up in the sky's free corner (placed in resize)
const MOON_Z = -1400;
let moon;
{
  const z = MOON_Z, k = (CAM_Z - z) / CAM_Z;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  let gr = g.createRadialGradient(64, 64, 20, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,220,240,0.55)'); gr.addColorStop(0.45, 'rgba(255,150,200,0.12)'); gr.addColorStop(1, 'rgba(255,120,180,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  gr = g.createRadialGradient(56, 56, 2, 64, 64, 22);
  gr.addColorStop(0, '#fff4f6'); gr.addColorStop(1, '#f0b8cc');
  g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 21, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(190,120,160,0.35)';
  for (const [x, y, r] of [[58, 58, 5], [72, 66, 3.5], [62, 74, 3], [70, 54, 2.2]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9 * k, 9 * k), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.z = z; m.renderOrder = -9;
  scene.add(m); moon = m;
}

// mountains: faceted ranges in layers, each further back and paler, so they
// drift by at different speeds when the camera slides
const rangeMat = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 4, specular: 0x000000 });
function buildRange(z, fLo, fHi, color, seed, sharp) {
  const k = (CAM_Z - z) / CAM_Z;
  const span = 46 * k, step = span / 70;
  const hLo = HORIZON + (fLo - HORIZON) * k, hHi = HORIZON + (fHi - HORIZON) * k;
  const P = [], Cl = [], base = new THREE.Color(color), tmp = new THREE.Color();
  const ridge = x => {
    const u = x / (step * 6);
    let n = vnoise(u, seed) * 0.55 + vnoise(u * 2.7, seed + 3) * 0.3 + vnoise(u * 7.1, seed + 9) * 0.15;
    n = Math.pow(n, sharp);
    return hLo + (hHi - hLo) * n;
  };
  const rows = 3, depth = 0.35 * (CAM_Z - z) * 0.25;
  const vert = (x, r) => {
    const t = r / rows, h = ridge(x);
    const j = (hash(Math.round(x * 10), r + seed) - 0.5) * step * 0.8;
    return [x + (r > 0 && r < rows ? j : 0), lerp(h, -4 * k, t * t * 0.4 + t * 0.6) + (r > 0 && r < rows ? (hash(Math.round(x * 7), r + seed * 3) - 0.5) * (hHi - hLo) * 0.12 : 0), z + t * depth];
  };
  for (let x = -span; x < span; x += step) {
    for (let r = 0; r < rows; r++) {
      const a = vert(x, r), b = vert(x + step, r), c = vert(x, r + 1), d = vert(x + step, r + 1);
      const sh = 0.82 + hash(Math.round(x * 13), r + seed * 7) * 0.3 - r * 0.08;
      tmp.copy(base).multiplyScalar(sh);
      for (const v of [a, c, b, b, c, d]) { P.push(...v); Cl.push(tmp.r, tmp.g, tmp.b); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, rangeMat);
  m.renderOrder = -5;
  scene.add(m);
}
buildRange(-520, 15, 27, 0x8a4a86, 11, 1.6);
buildRange(-260, 12, 21, 0x5e2c6c, 23, 1.4);
buildRange(-130, 10, 16.5, 0x3c1c52, 37, 1.3);
buildRange(-60, 8.6, 12.5, 0x22113a, 51, 1.2);

// stars, above the far mountains
{
  const n = 260, z = -1450, k = (CAM_Z - z) / CAM_Z, P = [];
  for (let i = 0; i < n; i++) {
    const fy = rand(16, 44), fx = rand(-32, 32);
    if (fy < 22 && Math.random() < 0.6) continue;
    P.push(fx * k, HORIZON + (fy - HORIZON) * k, z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe8e0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }));
  stars.renderOrder = -8;
  scene.add(stars);
}

// the ground: a faceted plain running from under the camera to the horizon
{
  const geo = new THREE.PlaneGeometry(1800, 860, 90, 86);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -390);
  const pos = geo.attributes.position, col = [];
  const near = new THREE.Color(0x2a1a40), far = new THREE.Color(0x3a1838), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.max(0, -z);
    pos.setX(i, x + (hash(Math.round(x), Math.round(z)) - 0.5) * 8);
    pos.setZ(i, z + (hash(Math.round(z), Math.round(x) + 5) - 0.5) * 4);
    pos.setY(i, -0.15 + hash(Math.round(x * 3), Math.round(z * 3)) * Math.min(3, 0.35 + d * 0.012) * (z > -2 && z < 3 ? 0.2 : 1));
    c.copy(near).lerp(far, Math.min(1, d / 300)).multiplyScalar(0.85 + hash(i, 77) * 0.3);
    col.push(c.r, c.g, c.b);
  }
  // denser near the play line: squash the rows toward z = 0
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < 0) pos.setZ(i, -Math.pow(-z / 820, 1.7) * 820);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 10, specular: 0x221830 }));
  ground.renderOrder = -4;
  scene.add(ground);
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
const smoke = new Particles(400, false);

// explosion light flashes
const flashes = [];
const flash = (x, y, color, i0, dist, dur) => flashes.push({ x, y, color, i0, dist, dur, t: 0 });
function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t += dt;
    if (f.t >= f.dur) { flashes.splice(i, 1); continue; }
    const k = 1 - f.t / f.dur;
    reqLight(f.x, f.y, 1.6, f.color, f.i0 * k * k * (0.85 + Math.random() * 0.3), f.dist);
  }
}

// debris: little faceted chunks that tumble, bounce once and shrink away
const debrisGeo = new THREE.TetrahedronGeometry(1);
const chunkGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
const flatMat = hex => {
  if (!matCache.has(hex)) matCache.set(hex, new THREE.MeshPhongMaterial({ color: hex, flatShading: true, shininess: 60, specular: 0x887799 }));
  return matCache.get(hex);
};
const debris = [];
const DEBRIS_MAX = 110;
function spawnDebris(x, y, z, color, size, speed, box) {
  let d;
  if (debris.length >= DEBRIS_MAX) { d = debris.shift(); scene.remove(d.m); }
  const m = new THREE.Mesh(box ? chunkGeo : debrisGeo, flatMat(color));
  const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * speed;
  d = { m, x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s + speed * 0.4, vz: rand(-0.5, 1) * speed * 0.6,
    rx: rand(-12, 12), ry: rand(-12, 12), size, life: rand(0.9, 1.6), bounced: false };
  m.scale.setScalar(size); m.position.set(x, y, z);
  scene.add(m); debris.push(d);
}
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    if (d.life <= 0) { scene.remove(d.m); debris.splice(i, 1); continue; }
    d.vy -= 20 * dt;
    d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.y < 0.05 && d.vy < 0) {
      d.y = 0.05;
      if (!d.bounced) { d.vy *= -0.35; d.vx *= 0.5; d.vz *= 0.5; d.bounced = true; }
      else { d.vy = 0; d.vx *= 0.9; d.vz *= 0.9; d.rx *= 0.9; d.ry *= 0.9; }
    }
    d.m.position.set(d.x, d.y, d.z);
    d.m.rotation.x += d.rx * dt; d.m.rotation.y += d.ry * dt;
    d.m.scale.setScalar(d.size * Math.min(1, d.life * 2.5));
  }
}

function burst(x, y, color, n, speed, size = 0.35) {
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * speed;
    glow.emit(x, y, rand(-0.3, 0.6), Math.cos(a) * s, Math.sin(a) * s, rand(-1, 2), rand(0.35, 0.8), size, size * 0.25, c.r, c.g, c.b, 1, 2.5, -4);
  }
  glow.emit(x, y, 0.3, 0, 0, 0, 0.25, size * 6, size * 10, c.r * 0.5 + 0.5, c.g * 0.5 + 0.5, c.b * 0.5 + 0.5, 1, 0, 0);
}
function smokePuff(x, y, n, s = 0.9) {
  for (let i = 0; i < n; i++)
    smoke.emit(x + rand(-0.3, 0.3), y + rand(-0.2, 0.3), rand(-0.3, 0.3), rand(-0.6, 0.6), rand(0.2, 1.2), 0, rand(0.6, 1.1), s * 0.6, s * 1.6, 0.2, 0.15, 0.25, 0.45, 1.5, 0.6);
}

// ---------------------------------------------------------------- materials
const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
const phong = (color, opts = {}) => new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 70, specular: 0x9a8ab0, ...opts });

// ---------------------------------------------------------------- the cannon
function buildShip() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const hull = phong(0xb8c4d8), dark = phong(0x3a4258, { shininess: 30 }), accent = phong(0x2ab8e8);
  // a wide, low wedge hull
  const hullGeo = new THREE.CylinderGeometry(0.5, 0.85, 0.42, 6, 1);
  hullGeo.scale(1.15, 1, 0.75);
  const h = new THREE.Mesh(hullGeo, hull); body.add(h);
  // side pods
  for (const s of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.62, 6), dark);
    pod.rotation.z = Math.PI / 2 * 0.0; pod.position.set(s * 0.92, -0.08, 0);
    pod.scale.set(1, 0.7, 1.3);
    body.add(pod);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.5), accent);
    fin.position.set(s * 0.92, 0.18, -0.05); fin.rotation.z = -s * 0.25;
    body.add(fin);
  }
  // turret and barrel
  const tur = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), hull);
  tur.scale.set(1.1, 0.75, 1); tur.position.y = 0.26; body.add(tur);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.62, 6), dark);
  barrel.position.y = 0.6; body.add(barrel);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.1, 6), accent);
  tip.position.y = 0.92; body.add(tip);
  // cockpit glint
  const glass = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshBasicMaterial({ color: 0x8af0ff }));
  glass.scale.set(1.4, 0.6, 0.4); glass.position.set(0, 0.12, 0.42); body.add(glass);
  // the glowing hover strip underneath
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.5), additive(0x40d8ff, 0.9));
  strip.position.y = -0.24; body.add(strip);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.9), additive(0x2088ff, 0.35));
  halo.rotation.x = -Math.PI / 2; halo.position.y = -SHIP_Y + 0.08; g.add(halo);
  body.scale.setScalar(1.2);
  g.userData = { body, halo, strip };
  return g;
}

// ---------------------------------------------------------------- aliens
// Three kinds: the top row, the second row, and the two bottom rows.
const KINDS = [
  { color: 0xd84ac8, eye: 0xffe870, spark: 0xff7ae0, pts: 30 },
  { color: 0x34b8e0, eye: 0xff5a3a, spark: 0x6ae4ff, pts: 20 },
  { color: 0x86d44a, eye: 0x7affea, spark: 0xb8ff6a, pts: 10 },
];
const kindMats = KINDS.map(k => ({
  body: phong(k.color), dark: phong(new THREE.Color(k.color).multiplyScalar(0.45).getHex(), { shininess: 40 }),
  eye: new THREE.MeshBasicMaterial({ color: k.eye }),
}));
const alienGeos = {
  diamond: new THREE.OctahedronGeometry(0.42, 0),
  core: new THREE.IcosahedronGeometry(0.13, 0),
  fin: new THREE.ConeGeometry(0.09, 0.42, 4),
  shell: new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2),
  plate: new THREE.CylinderGeometry(0.5, 0.42, 0.12, 8),
  claw: new THREE.BoxGeometry(0.34, 0.12, 0.16),
  eye: new THREE.OctahedronGeometry(0.075, 0),
  head: new THREE.IcosahedronGeometry(0.38, 0),
  leg: new THREE.CylinderGeometry(0.035, 0.05, 0.42, 4),
  bigEye: new THREE.OctahedronGeometry(0.12, 0),
};
function buildAlien(kind) {
  const g = new THREE.Group(), M = kindMats[kind], G_ = alienGeos, limbs = [];
  if (kind === 0) {
    // a spinning diamond with a glowing core and four fins
    const b = new THREE.Mesh(G_.diamond, M.body); b.scale.set(1.25, 0.9, 0.85); g.add(b);
    const core = new THREE.Mesh(G_.core, M.eye); core.position.z = 0.3; g.add(core);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, piv = new THREE.Group();
      piv.position.set(Math.cos(a) * 0.38, Math.sin(a) * 0.28, 0);
      piv.rotation.z = a - Math.PI / 2;
      const f = new THREE.Mesh(G_.fin, M.dark); f.position.y = 0.2; piv.add(f);
      g.add(piv); limbs.push({ o: piv, base: a - Math.PI / 2, amp: 0.35, side: i % 2 ? 1 : -1, axis: 'z' });
    }
  } else if (kind === 1) {
    // a domed beetle with two claws
    const s = new THREE.Mesh(G_.shell, M.body); s.scale.set(1.15, 0.75, 0.85); s.position.y = -0.08; g.add(s);
    const p = new THREE.Mesh(G_.plate, M.dark); p.scale.set(1.15, 1, 0.85); p.position.y = -0.12; g.add(p);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(G_.eye, M.eye); e.position.set(sx * 0.17, 0.08, 0.36); g.add(e);
      const piv = new THREE.Group(); piv.position.set(sx * 0.5, -0.14, 0.05);
      const c = new THREE.Mesh(G_.claw, M.dark); c.position.x = sx * 0.15; c.rotation.z = sx * 0.4; piv.add(c);
      g.add(piv); limbs.push({ o: piv, base: 0, amp: 0.45, side: sx, axis: 'z' });
    }
  } else {
    // a one-eyed walker on four legs
    const h = new THREE.Mesh(G_.head, M.body); h.scale.set(1.3, 0.78, 1); h.position.y = 0.06; g.add(h);
    const e = new THREE.Mesh(G_.bigEye, M.eye); e.position.set(0, 0.06, 0.34); e.scale.set(1.2, 0.9, 0.6); g.add(e);
    for (const sx of [-1, 1]) for (const k of [0, 1]) {
      const piv = new THREE.Group(); piv.position.set(sx * (0.18 + k * 0.2), -0.14, k ? -0.08 : 0.08);
      const l = new THREE.Mesh(G_.leg, M.dark); l.position.y = -0.2; piv.add(l);
      piv.rotation.z = sx * (0.25 + k * 0.35);
      g.add(piv); limbs.push({ o: piv, base: sx * (0.25 + k * 0.35), amp: 0.3, side: (k ? -1 : 1) * sx, axis: 'z' });
    }
  }
  g.scale.setScalar(1.22);
  g.userData.limbs = limbs;
  return g;
}

// ---------------------------------------------------------------- shields
// Each shield is a block of little cubes. A bomb or a shot knocks a few out;
// an alien that reaches a shield crushes whatever it touches.
const SB = 0.22, S_COLS = 15, S_ROWS = 10, S_DEPTH = 0.85;
const SHIELD_X = [-7.5, -2.5, 2.5, 7.5];
const S_W = S_COLS * SB, S_H = S_ROWS * SB, S_TOP = SHIELD_Y + S_H;
const shieldMask = [];
for (let j = 0; j < S_ROWS; j++) for (let i = 0; i < S_COLS; i++) {
  const u = ((i + 0.5) / S_COLS) * 2 - 1, v = (j + 0.5) / S_ROWS;
  const dome = v <= 1 - 0.42 * u * u;
  const arch = (u / 0.36) ** 2 + (v / 0.42) ** 2 < 1;
  shieldMask.push(dome && !arch ? 1 : 0);
}
const shieldMat = new THREE.MeshPhongMaterial({ color: 0xffffff, flatShading: true, shininess: 50, specular: 0x6a8a8a });
const shieldGeo = new THREE.BoxGeometry(SB * 0.96, SB * 0.96, S_DEPTH);
const SHIELD_COLOR = 0x46d0a0;
const shields = SHIELD_X.map((cx, si) => {
  const im = new THREE.InstancedMesh(shieldGeo, shieldMat, S_COLS * S_ROWS);
  const c = new THREE.Color();
  for (let j = 0; j < S_ROWS; j++) for (let i = 0; i < S_COLS; i++) {
    const v = j / S_ROWS;
    c.setHex(SHIELD_COLOR).multiplyScalar(0.65 + v * 0.35 + hash(i + si * 31, j) * 0.18);
    im.setColorAt(j * S_COLS + i, c);
  }
  im.frustumCulled = false;
  scene.add(im);
  return { cx, x0: cx - S_W / 2, cells: new Uint8Array(S_COLS * S_ROWS), pop: new Float32Array(S_COLS * S_ROWS), im, dirty: true };
});
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
function writeShield(s) {
  for (let j = 0; j < S_ROWS; j++) for (let i = 0; i < S_COLS; i++) {
    const k = j * S_COLS + i, p = s.cells[k] ? Math.min(1, s.pop[k]) : 0;
    tmpV.set(s.x0 + (i + 0.5) * SB, SHIELD_Y + (j + 0.5) * SB - (1 - p) * 0.4, 0);
    tmpS.setScalar(p < 0.001 ? 0.0001 : p);
    tmpM.compose(tmpV, tmpQ, tmpS);
    s.im.setMatrixAt(k, tmpM);
  }
  s.im.instanceMatrix.needsUpdate = true;
  s.dirty = false;
}
// shields regenerate after every wave: the blocks rise back into place
function rebuildShields(instant) {
  for (const s of shields) {
    for (let k = 0; k < s.cells.length; k++) {
      const was = s.cells[k];
      s.cells[k] = shieldMask[k];
      if (instant) s.pop[k] = 1;
      else if (!was && shieldMask[k]) s.pop[k] = -((k / S_COLS) | 0) * 0.08 - Math.random() * 0.25;
    }
    s.dirty = true;
  }
}
function updateShields(dt) {
  for (const s of shields) {
    let anim = false;
    for (let k = 0; k < s.pop.length; k++) if (s.cells[k] && s.pop[k] < 1) { s.pop[k] = Math.min(1, s.pop[k] + dt * 3); anim = true; }
    if (anim || s.dirty) writeShield(s);
  }
}
// the block at a field point, if there is a standing one
function shieldCell(x, y) {
  if (y < SHIELD_Y || y >= S_TOP) return null;
  for (const s of shields) {
    const i = Math.floor((x - s.x0) / SB);
    if (i < 0 || i >= S_COLS) continue;
    const j = Math.floor((y - SHIELD_Y) / SB), k = j * S_COLS + i;
    if (s.cells[k] && s.pop[k] > 0.5) return { s, i, j };
    return null;
  }
  return null;
}
function breakBlock(s, i, j, chunks) {
  const k = j * S_COLS + i;
  if (!s.cells[k]) return false;
  s.cells[k] = 0; s.dirty = true;
  if (chunks) spawnDebris(s.x0 + (i + 0.5) * SB, SHIELD_Y + (j + 0.5) * SB, rand(-0.3, 0.3), SHIELD_COLOR, SB * 0.6, 5, true);
  return true;
}
// knock out the blocks around a hit: always the one hit, the rest by chance
function blast(x, y, r, dirY) {
  let n = 0;
  for (const s of shields) {
    if (x < s.x0 - r || x > s.x0 + S_W + r) continue;
    for (let j = 0; j < S_ROWS; j++) for (let i = 0; i < S_COLS; i++) {
      const bx = s.x0 + (i + 0.5) * SB, by = SHIELD_Y + (j + 0.5) * SB;
      // bombs bite deeper downward, shots upward
      const dy = (by - y) * (Math.sign(by - y) === dirY ? 0.75 : 1.4), d = Math.hypot(bx - x, dy);
      if (d > r) continue;
      if (d < SB * 0.8 || Math.random() < 1 - d / r * 0.9) if (breakBlock(s, i, j, n < 6)) n++;
    }
  }
  return n;
}
function crushShields(x0, x1, y0, y1) {
  for (const s of shields) {
    if (x1 < s.x0 || x0 > s.x0 + S_W || y0 > S_TOP || y1 < SHIELD_Y) continue;
    for (let j = 0; j < S_ROWS; j++) for (let i = 0; i < S_COLS; i++) {
      const bx = s.x0 + (i + 0.5) * SB, by = SHIELD_Y + (j + 0.5) * SB;
      if (bx > x0 && bx < x1 && by > y0 && by < y1 && breakBlock(s, i, j, Math.random() < 0.3)) sfx.crumble();
    }
  }
}

// ---------------------------------------------------------------- shots and bombs
const boltGeo = new THREE.BoxGeometry(0.07, 0.75, 0.07);
const boltHaloGeo = new THREE.BoxGeometry(0.22, 0.95, 0.22);
const boltMat = additive(0xe0ffff), boltHaloMat = additive(0x2aa8ff, 0.55);
const bombGeo = new THREE.OctahedronGeometry(0.16, 0);
const bombMat = new THREE.MeshPhongMaterial({ color: 0xff7030, emissive: 0xc02a10, flatShading: true, shininess: 80 });
const bombHaloGeo = new THREE.SphereGeometry(0.3, 8, 6);
const bombHaloMat = additive(0xff4a20, 0.4);
const orbGeo = new THREE.IcosahedronGeometry(0.14, 0);
const orbMat = new THREE.MeshBasicMaterial({ color: 0xffd0f4 });
const orbHaloGeo = new THREE.SphereGeometry(0.32, 8, 6);
const orbHaloMat = additive(0xff4ad0, 0.5);

// ---------------------------------------------------------------- power-ups and the drone
// Sometimes a hit alien drops a power-up. It drifts down, passing through the
// shields; touch it with the cannon to take it.
const POWER = {
  multi: { color: 0x50e8ff, name: 'TRIPLE SHOT', dur: 12, css: 'pw-m' },
  rapid: { color: 0xffd040, name: 'RAPID FIRE', dur: 12, css: 'pw-r' },
  drone: { color: 0xff5ad8, name: 'DRONE', css: 'pw-d' },
};
function buildDrone(scale = 1) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), phong(0xd8d0e8));
  shell.scale.set(1, 0.8, 1); body.add(shell);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 4, 10), phong(0xff5ad8, { emissive: 0x5a0a48 }));
  ring.rotation.x = Math.PI / 2 - 0.3; body.add(ring);
  for (const sx of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), phong(0x4a3a60));
    pod.position.set(sx * 0.42, 0, 0); pod.scale.set(1.4, 0.8, 0.8); body.add(pod);
  }
  const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xffb8f0 }));
  eye.position.set(0, 0.02, 0.22); body.add(eye);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), additive(0xff4ad0, 0.12));
  body.add(halo);
  g.scale.setScalar(scale);
  g.userData = { body, ring };
  return g;
}
function buildPowerup(type) {
  const P = POWER[type], g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const mat = phong(P.color, { emissive: new THREE.Color(P.color).multiplyScalar(0.35) });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.07, 4, 12), mat);
  spin.add(ring);
  if (type === 'multi') {          // three darts in a fan
    for (const a of [-0.45, 0, 0.45]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 4), mat);
      c.position.set(Math.sin(a) * 0.12, 0, 0); c.rotation.z = -a; spin.add(c);
    }
  } else if (type === 'rapid') {   // two stacked chevrons
    for (const y of [-0.1, 0.12]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 4), mat);
      c.position.y = y; spin.add(c);
    }
  } else spin.add(buildDrone(0.6));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), additive(P.color, 0.18));
  g.add(halo);
  g.userData = { spin, halo };
  return g;
}

// ---------------------------------------------------------------- audio (synthesized)
let actx = null, master = null, noiseBuf = null, muted = store.get('bulwark.mute') === '1';
function initAudio() {
  if (actx) { if (actx.state === 'suspended' && !G.paused && !document.hidden) actx.resume(); return; }
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = actx.createGain(); master.gain.value = muted ? 0 : 0.55; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
let crumbleT = 0;
const sfx = {
  shot: () => { tone('square', 520, 1900, 0.09, 0.03); tone('sine', 1200, 300, 0.12, 0.03); },
  alien: k => { noise(0.28, 0.22, 'bandpass', 2400 - k * 500, 300, 1.5); tone('square', 600 - k * 120, 90, 0.22, 0.06); },
  bomb: () => tone('triangle', 1400, 700, 0.18, 0.018),
  crumble: () => { const t = performance.now(); if (t - crumbleT < 60) return; crumbleT = t; noise(0.18, 0.14, 'lowpass', 1500, 200); },
  thud: () => { noise(0.25, 0.12, 'lowpass', 700, 90); },
  clash: () => tone('square', 1800, 600, 0.08, 0.04),
  boom: () => { noise(1.1, 0.4, 'lowpass', 2600, 60); tone('sine', 140, 28, 0.9, 0.4); tone('sawtooth', 300, 40, 0.6, 0.06); },
  // the march: two alternating low thumps, quicker as the wave thins out
  step: n => { const f = n % 2 ? 61.7 : 73.4; tone('triangle', f * 2, f, 0.13, 0.22); tone('sine', f, f * 0.8, 0.16, 0.18); },
  drop: () => tone('triangle', 98, 55, 0.25, 0.2),
  clear: () => { [0, 0.11, 0.22, 0.4].forEach((w, i) => tone('square', [523, 659, 784, 1047][i], [523, 659, 784, 1047][i], 0.14, 0.05, w)); },
  power: () => { [0, 0.06, 0.12, 0.18].forEach((w, i) => tone('square', [660, 880, 1100, 1320][i], [660, 880, 1100, 1320][i], 0.08, 0.045, w)); },
  droneShot: () => tone('sine', 700, 1300, 0.12, 0.05),
  droneLost: () => { noise(0.6, 0.25, 'lowpass', 2200, 80); tone('sawtooth', 600, 60, 0.5, 0.06); },
  start: () => { [0, 0.09, 0.18].forEach((w, i) => tone('triangle', [392, 523, 659][i], [392, 523, 659][i], 0.16, 0.08, w)); },
};
function setMuted(m) {
  muted = m; store.set('bulwark.mute', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
  $('mute').style.opacity = m ? 0.4 : 1;
}

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', paused: false, t: 0, score: 0, wave: 1, lives: 3,
  best: +(store.get('bulwark.best') || 0),
  stateT: 0, invuln: 0, fireCD: 0, bombT: 2, shake: 0, stepN: 0,
  multi: 0, rapid: 0, lastDrop: -99,
};
const ship = { x: 0, tx: 0, vx: 0, alive: true, group: buildShip() };
scene.add(ship.group);
const F = { x: 0, y: TOP_Y, dir: 1, timer: 0, enter: 0 };   // the formation
let aliens = [];
const bolts = [], bombs = [], orbs = [], powerups = [];
let drone = null;

const alienX = a => F.x + (a.col - (COLS - 1) / 2) * SP_X;
const alienY = a => F.y - a.row * SP_Y;
const aliveCount = () => { let n = 0; for (const a of aliens) if (a.alive) n++; return n; };
// march speed: one step every this many seconds; quicker as aliens fall and wave by wave
function stepInterval() {
  const n = aliveCount(), base = Math.max(0.22, 0.48 * Math.pow(0.9, G.wave - 1));
  return Math.max(0.03, base * (0.07 + 0.93 * Math.pow(n / (COLS * ROWS), 1.15)));
}

function newWave(fromTitle) {
  for (const a of aliens) scene.remove(a.m);
  aliens = [];
  F.x = 0; F.dir = 1; F.timer = 0;
  F.y = TOP_Y - Math.min(G.wave - 1, 5) * 0.8;   // each new wave starts a little lower
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const kind = r === 0 ? 0 : r === 1 ? 1 : 2;
    const m = buildAlien(kind);
    const a = { col: c, row: r, kind, alive: true, m, vx: 0, vy: 0, tx: 0, ty: 0, pend: -1, hop: 0, phase: Math.random() * 6, yaw: 0, roll: 0, pitch: 0 };
    a.tx = a.vx = alienX(a); a.ty = alienY(a); a.vy = a.ty + 14 + r * 1.5 + c * 0.2;  // they fly in from above
    m.position.set(a.vx, a.vy, 0);
    scene.add(m); aliens.push(a);
  }
  F.enter = fromTitle ? 0 : 1.4;
  G.bombT = 2.2;
}

function startGame() {
  initAudio();
  G.state = 'play'; G.score = 0; G.wave = 1; G.lives = 3; G.invuln = 0; G.fireCD = 0;
  clearShots(); clearPowers(); G.lastDrop = -99;
  ship.x = ship.tx = 0; ship.alive = true; ship.group.visible = true;
  newWave(false);
  rebuildShields(false);
  $('titlescreen').classList.add('hidden'); $('overscreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  banner('WAVE 1', 'TEN ACROSS · FOUR DEEP');
  sfx.start();
  drawLives();
}
function clearShots() {
  for (const b of bolts) scene.remove(b.m);
  for (const b of bombs) scene.remove(b.m);
  for (const o of orbs) scene.remove(o.m);
  bolts.length = 0; bombs.length = 0; orbs.length = 0;
}
function clearPowers() {
  for (const p of powerups) scene.remove(p.m);
  powerups.length = 0;
  if (drone) { scene.remove(drone.m); drone = null; }
  G.multi = G.rapid = 0;
}
function banner(text, small) {
  const el = $('banner');
  el.innerHTML = text + (small ? `<small>${small}</small>` : '');
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function drawLives() {
  const svg = '<svg viewBox="0 0 20 13"><path d="M2 12 L5 7 L8 7 L9 1 L11 1 L12 7 L15 7 L18 12 Z" fill="#c4d4ea"/><rect x="4" y="11" width="12" height="1.6" fill="#5ae0ff"/></svg>';
  $('lives').innerHTML = svg.repeat(Math.max(0, G.lives - (ship.alive ? 1 : 0)));
}
function gameOver() {
  G.state = 'over'; G.stateT = 0;
  const score = G.score, isBest = score > G.best;
  if (isBest) { G.best = score; store.set('bulwark.best', String(score)); }
  $('finalscore').textContent = score.toLocaleString();
  $('newbest').classList.toggle('hidden', !isBest);
  $('overinfo').textContent = `WAVE ${G.wave} · BEST ${G.best.toLocaleString()}`;
  $('overtap').style.visibility = 'hidden';
  $('overscreen').classList.remove('hidden');
  $('hud').classList.add('hidden');
}
function showTitle() {
  $('titlebest').textContent = G.best ? `BEST ${G.best.toLocaleString()}` : '';
}

// ---------------------------------------------------------------- input
// Drag anywhere to move: the cannon follows your thumb's movement, not its
// position, so your thumb never hides it. A quick tap fires. A second finger
// touching down while you drag fires at once.
const keys = new Set();
let touch = null;
function isUI(e) { return e.target.closest && e.target.closest('button, a'); }
window.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  initAudio();
  if (touch) { if (G.state === 'play' && !G.paused) fire(); return; }
  touch = { id: e.pointerId, x: e.clientX, sx: e.clientX, sy: e.clientY, t: performance.now() };
});
window.addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id) return;
  const dx = e.clientX - touch.x;
  touch.x = e.clientX;
  if (G.state === 'play' && !G.paused) ship.tx = clamp(ship.tx + dx / pxPerUnit * 1.4, -HALF + 0.9, HALF - 0.9);
});
function endTouch(e) {
  if (!touch || e.pointerId !== touch.id) return;
  const moved = Math.hypot(e.clientX - touch.sx, e.clientY - touch.sy), dt = performance.now() - touch.t;
  touch = null;
  if (moved < 14 && dt < 320) tap();
}
window.addEventListener('pointerup', endTouch);
window.addEventListener('pointercancel', e => { if (touch && e.pointerId === touch.id) touch = null; });
function tap() {
  if (G.paused) { setPaused(false); return; }
  if (G.state === 'title') startGame();
  else if (G.state === 'over') { if (G.stateT > 1.2) startGame(); }
  else if (G.state === 'play') fire();
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === ' ' || k === 'enter' || k === 'arrowup' || k === 'w' || k === 'x') {
    e.preventDefault();
    if (G.state === 'play' && !G.paused && k !== 'enter') fire(); else if (!e.repeat) tap();
  }
  if (k === 'arrowleft' || k === 'arrowright') e.preventDefault();
  if (k === 'p' || k === 'escape') { if (G.state === 'play') setPaused(!G.paused); }
  if (k === 'm') setMuted(!muted);
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
$('mute').addEventListener('click', () => { initAudio(); setMuted(!muted); });
$('pause').addEventListener('click', () => setPaused(!G.paused));
function setPaused(p) {
  if (p && G.state !== 'play') return;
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

// ---------------------------------------------------------------- firing
// Normally two shots can be in the air. Rapid fire: quicker, and five in the air.
// Triple shot: three at a time in a fan, and three times as many in the air.
const BOLT_V = 30;
function fire() {
  if (!ship.alive || G.fireCD > 0 || F.enter > 0) return;
  const angles = G.multi > 0 ? [-0.17, 0, 0.17] : [0];
  const maxB = (G.rapid > 0 ? 5 : 2) * angles.length;
  if (bolts.length + angles.length > maxB) return;
  G.fireCD = G.rapid > 0 ? 0.12 : 0.3;
  const x = ship.x, y = SHIP_Y + 1.25;
  for (const a of angles) {
    const core = new THREE.Mesh(boltGeo, boltMat), halo = new THREE.Mesh(boltHaloGeo, boltHaloMat);
    core.add(halo); core.position.set(x, y, 0); core.rotation.z = -a; core.renderOrder = 3; scene.add(core);
    bolts.push({ x, y, vx: Math.sin(a) * BOLT_V, vy: Math.cos(a) * BOLT_V, m: core });
  }
  ship.recoil = 1;
  glow.emit(x, y - 0.1, 0.3, 0, 2, 0, 0.12, 0.9, 0.2, 0.6, 0.95, 1, 1, 0, 0);
  flash(x, y, 0x60e0ff, 18, 5, 0.12);
  sfx.shot();
}
// the alien at the bottom of a column drops a bomb
function dropBomb() {
  const maxB = Math.min(2 + G.wave, 6);
  if (bombs.length >= maxB) return;
  const bottoms = new Map();
  for (const a of aliens) if (a.alive && (!bottoms.has(a.col) || bottoms.get(a.col).row < a.row)) bottoms.set(a.col, a);
  const list = [...bottoms.values()];
  if (!list.length) return;
  let a;
  if (Math.random() < 0.4) {  // sometimes the one above the player
    a = list.reduce((b, c) => (Math.abs(c.vx - ship.x) < Math.abs(b.vx - ship.x) ? c : b));
  } else a = list[(Math.random() * list.length) | 0];
  const m = new THREE.Mesh(bombGeo, bombMat), halo = new THREE.Mesh(bombHaloGeo, bombHaloMat);
  m.add(halo); m.scale.set(1, 1.6, 1);
  const x = a.vx, y = a.vy - 0.45;
  m.position.set(x, y, 0); scene.add(m);
  bombs.push({ x, y, m, vy: -(7 + Math.min(G.wave - 1, 6) * 0.6), t: Math.random() * 3, wob: rand(-1, 1) });
  a.hop = Math.max(a.hop, 0.6);
  sfx.bomb();
}

function spawnPowerup(x, y, type) {
  if (!type) {
    const opts = drone ? ['multi', 'rapid'] : ['multi', 'rapid', 'drone'];
    type = opts[(Math.random() * opts.length) | 0];
  }
  const m = buildPowerup(type);
  m.position.set(x, y, 0.3); scene.add(m);
  powerups.push({ type, x, y, m, t: 0, landed: 0 });
  G.lastDrop = G.t;
}
function takePowerup(p) {
  const P = POWER[p.type];
  if (p.type === 'drone') {
    if (!drone) {
      const m = buildDrone(1.35);
      m.position.set(p.x, p.y, 0); scene.add(m);
      drone = { x: p.x, y: p.y, vx: 0, side: ship.x > 0 ? -1 : 1, cd: 0.8, m, target: null };
    }
  } else G[p.type] = P.dur;   // taking the same again starts its time over
  burst(ship.x, SHIP_Y + 0.3, P.color, 30, 7, 0.4);
  flash(ship.x, SHIP_Y + 0.5, P.color, 50, 6, 0.5);
  sfx.power();
}
function destroyDrone() {
  if (!drone) return;
  const { x, y } = drone;
  burst(x, y, 0xff5ad8, 30, 9, 0.45); burst(x, y, 0xffffff, 10, 5, 0.3);
  for (let i = 0; i < 8; i++) spawnDebris(x, y, rand(-0.2, 0.4), i % 2 ? 0xd8d0e8 : 0xff5ad8, rand(0.07, 0.13), 7);
  flash(x, y, 0xff5ad8, 80, 8, 0.6);
  G.shake = Math.max(G.shake, 0.3);
  scene.remove(drone.m); drone = null;
  sfx.droneLost();
}
// the drone's attack: a slow orb that steers itself toward the nearest alien
function droneFire() {
  const m = new THREE.Mesh(orbGeo, orbMat), halo = new THREE.Mesh(orbHaloGeo, orbHaloMat);
  m.add(halo); m.position.set(drone.x, drone.y + 0.3, 0); m.renderOrder = 3; scene.add(m);
  orbs.push({ x: drone.x, y: drone.y + 0.3, vx: 0, vy: 11, m, life: 4, target: null });
  burst(drone.x, drone.y + 0.3, 0xff5ad8, 6, 3, 0.3);
  sfx.droneShot();
}
function nearestAlien(x, y) {
  let best = null, bd = Infinity;
  for (const a of aliens) if (a.alive) { const d = (a.vx - x) ** 2 + (a.vy - y) ** 2; if (d < bd) { bd = d; best = a; } }
  return best;
}
function updatePowers(dt, st) {
  if (st === 'play') { G.multi = Math.max(0, G.multi - dt); G.rapid = Math.max(0, G.rapid - dt); }
  for (let i = powerups.length - 1; i >= 0; i--) {
    const p = powerups[i];
    p.t += dt;
    if (p.y > 0.55) p.y = Math.max(0.55, p.y - 3.5 * dt);
    else p.landed += dt;                         // it lies on the ground a moment, blinking, then goes
    p.m.position.set(p.x, p.y + Math.sin(p.t * 4) * 0.08, 0.3);
    const sp = p.m.userData.spin;
    sp.rotation.y += dt * 2.6; sp.rotation.x = Math.sin(p.t * 1.7) * 0.4;
    p.m.userData.halo.material.opacity = 0.14 + Math.sin(p.t * 8) * 0.06;
    p.m.visible = p.landed < 1.5 || ((p.t * 10) | 0) % 2 === 0;
    reqLight(p.x, p.y, 1, POWER[p.type].color, 5, 4);
    if (ship.alive && (st === 'play') && Math.abs(p.x - ship.x) < 1.05 && Math.abs(p.y - SHIP_Y) < 0.85) {
      takePowerup(p); scene.remove(p.m); powerups.splice(i, 1); continue;
    }
    if (p.landed > 3) { scene.remove(p.m); powerups.splice(i, 1); }
  }

  // the drone flies just above the shields, beside the cannon on its open side
  if (drone) {
    const d = drone;
    if (ship.x > HALF - 3.2) d.side = -1; else if (ship.x < -HALF + 3.2) d.side = 1;
    const tx = clamp(ship.x + d.side * 1.3, -HALF + 0.6, HALF - 0.6), ty = S_TOP + 1.2;
    const want = clamp((tx - d.x) * 6, -18, 18);
    d.vx += (want - d.vx) * (1 - Math.exp(-dt * 8));
    d.x += d.vx * dt;
    d.y += (ty - d.y) * (1 - Math.exp(-dt * 4));
    const body = d.m.userData.body;
    d.m.position.set(d.x, d.y + Math.sin(G.t * 2.4) * 0.12, 0.2);
    body.rotation.z = -d.vx * 0.05; body.rotation.y = Math.sin(G.t * 0.9) * 0.4;
    d.m.userData.ring.rotation.z += dt * 3;
    reqLight(d.x, d.y, 0.9, 0xff5ad8, 5, 4);
    if (st === 'play' && F.enter <= 0) {
      d.cd -= dt;
      if (d.cd <= 0 && aliveCount()) { droneFire(); d.cd = 1.3; }
    }
  }

  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    o.life -= dt;
    if (!o.target || !o.target.alive) o.target = nearestAlien(o.x, o.y);
    if (o.target) {
      const dx = o.target.vx - o.x, dy = o.target.vy - o.y, L = Math.hypot(dx, dy) || 1;
      const k = 1 - Math.exp(-dt * 3.5);
      o.vx += (dx / L * 13 - o.vx) * k; o.vy += (dy / L * 13 - o.vy) * k;
    }
    o.x += o.vx * dt; o.y += o.vy * dt;
    let hit = false;
    if (shieldCell(o.x, o.y)) {
      hit = true; blast(o.x, o.y, 0.28, 1); burst(o.x, o.y, 0xff8ae0, 8, 4, 0.25); sfx.crumble();
    }
    if (!hit) for (const a of aliens) {
      if (a.alive && Math.abs(o.x - a.vx) < A_HW + 0.1 && Math.abs(o.y - a.vy) < A_HH + 0.1) { killAlien(a); hit = true; break; }
    }
    if (hit || o.life <= 0 || o.y > view.y1 + 1) {
      if (!hit) burst(o.x, o.y, 0xff5ad8, 6, 2, 0.25);
      scene.remove(o.m); orbs.splice(i, 1); continue;
    }
    o.m.position.set(o.x, o.y, 0);
    o.m.rotation.x += dt * 6; o.m.rotation.y += dt * 4;
    glow.emit(o.x, o.y, 0, 0, 0, 0, 0.3, 0.35, 0.05, 1, 0.35, 0.85, 0.6, 0, 0);
    reqLight(o.x, o.y, 0.6, 0xff5ad8, 5, 4);
  }
}

function killAlien(a) {
  a.alive = false;
  scene.remove(a.m);
  const K = KINDS[a.kind];
  G.score += K.pts;
  burst(a.vx, a.vy, K.spark, 30, 9, 0.5);
  burst(a.vx, a.vy, 0xffffff, 8, 5, 0.3);
  for (let i = 0; i < 7; i++) spawnDebris(a.vx, a.vy, rand(-0.2, 0.4), i % 3 ? K.color : new THREE.Color(K.color).multiplyScalar(0.45).getHex(), rand(0.08, 0.16), 7);
  flash(a.vx, a.vy, K.spark, 60, 7, 0.45);
  G.shake = Math.max(G.shake, 0.12);
  sfx.alien(a.kind);
  // now and then, a power-up: one falling at a time, a few seconds apart
  if (G.state === 'play' && !powerups.length && G.t - G.lastDrop > 7 && Math.random() < 0.12) spawnPowerup(a.vx, a.vy);
  if (aliveCount() === 0) waveCleared();
}
function waveCleared() {
  G.state = 'clear'; G.stateT = 0;
  for (const b of bombs) { burst(b.x, b.y, 0xff7030, 6, 3, 0.25); scene.remove(b.m); }
  bombs.length = 0;
  banner(`WAVE ${G.wave} CLEAR`, 'SHIELDS REBUILDING');
  sfx.clear();
}
function hitShip() {
  if (!ship.alive || G.invuln > 0) return;
  ship.alive = false; ship.group.visible = false;
  G.lives--;
  G.multi = G.rapid = 0;
  drawLives();
  burst(ship.x, SHIP_Y, 0x60e0ff, 40, 12, 0.5);
  burst(ship.x, SHIP_Y, 0xffb040, 30, 8, 0.45);
  smokePuff(ship.x, SHIP_Y, 10, 1.3);
  for (let i = 0; i < 14; i++) spawnDebris(ship.x, SHIP_Y, rand(-0.2, 0.5), i % 2 ? 0xb8c4d8 : 0x3a4258, rand(0.1, 0.2), 9);
  flash(ship.x, SHIP_Y + 0.5, 0xffa040, 160, 12, 0.9);
  G.shake = 0.6;
  sfx.boom();
  G.state = G.lives > 0 ? 'dead' : 'dying'; G.stateT = 0;
}
// the aliens reached the bottom: it's over, whatever lives are left
function overrun() {
  if (G.state !== 'play') return;
  G.lives = 1; G.invuln = 0;
  hitShip();
  banner('OVERRUN');
}

// ---------------------------------------------------------------- update
function updateFormation(dt, active) {
  if (F.enter > 0) F.enter = Math.max(0, F.enter - dt);
  const iv = stepInterval();
  F.timer += dt * (active ? 1 : 0.55);
  if (F.timer >= iv && F.enter <= 0) {
    F.timer -= iv;
    if (F.timer > iv) F.timer = 0;
    let minX = Infinity, maxX = -Infinity;
    for (const a of aliens) if (a.alive) { const x = alienX(a); minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    const edge = HALF - A_HW - 0.15;
    let dropped = false;
    if ((F.dir > 0 && maxX + STEP_X > edge) || (F.dir < 0 && minX - STEP_X < -edge)) {
      F.y -= active ? DROP : 0; F.dir = -F.dir; dropped = true;
      if (!active) F.y = TOP_Y;
      if (active) sfx.drop();
    } else F.x += F.dir * STEP_X;
    if (active) sfx.step(G.stepN++);
    // the step ripples up the formation, bottom row first
    const lag = Math.min(0.05, iv * 0.15);
    for (const a of aliens) if (a.alive) { a.pend = (ROWS - 1 - a.row) * lag; a.dropped = dropped; }
  }
  const t = G.t;
  for (const a of aliens) {
    if (!a.alive) continue;
    if (a.pend >= 0) {
      a.pend -= dt;
      if (a.pend < 0) { a.tx = alienX(a); a.ty = alienY(a); a.hop = 1; if (a.dropped) a.pitch = 0.5; }
    }
    // glide toward the logical spot with a little dip, a lean into the march and a turn to face it
    const k = 1 - Math.exp(-dt * (F.enter > 0 ? 3.5 : 22));
    a.vx += (a.tx - a.vx) * k;
    a.vy += (a.ty - a.vy) * k;
    a.hop = Math.max(0, a.hop - dt * 6);
    a.yaw += (F.dir * 0.38 - a.yaw) * (1 - Math.exp(-dt * 5));
    a.roll += (-F.dir * 0.16 - a.roll) * (1 - Math.exp(-dt * 6));
    a.pitch *= Math.exp(-dt * 4);
    const dip = Math.sin(a.hop * Math.PI) * 0.14;
    a.m.position.set(a.vx, a.vy - dip + Math.sin(t * 2 + a.phase) * 0.04, Math.sin(t * 1.3 + a.phase) * 0.08);
    a.m.rotation.set(0.15 + a.pitch + dip * 1.2, a.yaw + (a.kind === 0 ? Math.sin(t * 1.7 + a.phase) * 0.35 : 0), a.roll + Math.sin(a.hop * Math.PI) * F.dir * -0.18);
    // limbs: flick on every step
    const flick = (G.stepN % 2 ? 1 : -1);
    for (const l of a.m.userData.limbs) {
      const want = l.base + l.side * l.amp * flick * 0.5;
      l.o.rotation[l.axis] += (want - l.o.rotation[l.axis]) * (1 - Math.exp(-dt * 18));
    }
  }
}

function update(dt) {
  G.t += dt;
  G.stateT += dt;
  const st = G.state;
  // aliens march on every screen; on the title they just pace back and forth up top
  if (st === 'title') updateFormation(dt, false);
  else if (st === 'play') updateFormation(dt, true);
  else if (st === 'clear' || st === 'dead' || st === 'dying' || st === 'over') updateFormation(0, true);

  // the cannon
  if (st === 'play' && ship.alive) {
    let kx = 0;
    if (keys.has('arrowleft') || keys.has('a')) kx -= 1;
    if (keys.has('arrowright') || keys.has('d')) kx += 1;
    // keys: aim a little ahead while held; stop where it is when let go
    if (kx) { ship.tx = clamp(ship.x + kx * 1.2, -HALF + 0.9, HALF - 0.9); ship.keyMove = true; }
    else if (ship.keyMove) { ship.tx = ship.x + ship.vx * 0.03; ship.keyMove = false; }
    if ((keys.has(' ') || keys.has('arrowup') || keys.has('w') || keys.has('x'))) fire();
  }
  const maxV = 16;
  const want = clamp((ship.tx - ship.x) * 14, -maxV, maxV);
  ship.vx += (want - ship.vx) * (1 - Math.exp(-dt * 16));
  ship.x = clamp(ship.x + ship.vx * dt, -HALF + 0.9, HALF - 0.9);
  ship.recoil = Math.max(0, (ship.recoil || 0) - dt * 7);
  const sg = ship.group, body = sg.userData.body;
  sg.position.set(ship.x, SHIP_Y + Math.sin(G.t * 3) * 0.05, 0);
  body.rotation.z = -ship.vx * 0.035;                 // bank into the move
  body.rotation.y = ship.vx * 0.03;
  body.rotation.x = -0.08 + ship.recoil * 0.12;       // kick back when it fires
  body.position.y = -ship.recoil * 0.08;
  sg.userData.halo.material.opacity = 0.28 + Math.sin(G.t * 9) * 0.06;
  if (G.invuln > 0) { G.invuln -= dt; sg.visible = ship.alive && ((G.invuln * 10) | 0) % 2 === 0; if (G.invuln <= 0) sg.visible = ship.alive; }
  if (ship.alive && st !== 'title') reqLight(ship.x, 0.4, 0.8, 0x40c8ff, 3.5, 4);
  if (st === 'title') { sg.position.x = ship.x = Math.sin(G.t * 0.6) * 3; body.rotation.z = -Math.cos(G.t * 0.6) * 0.15; }
  G.fireCD -= dt;

  // shots
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i], y0 = b.y, x0 = b.x;
    b.x += b.vx * dt; b.y += b.vy * dt;
    let hit = false;
    const n = Math.max(1, Math.ceil((b.y - y0) / 0.1));
    for (let k = 0; k <= n && !hit; k++) {
      const x = lerp(x0, b.x, k / n), y = lerp(y0, b.y, k / n) + 0.35;
      if (shieldCell(x, y)) {
        hit = true; blast(x, y, 0.32, 1);
        burst(x, y, 0x80f0d0, 8, 4, 0.25); flash(x, y, 0x60e0ff, 25, 5, 0.2); sfx.crumble();
      }
    }
    if (!hit) for (const a of aliens) {
      if (!a.alive) continue;
      if (Math.abs(b.x - a.vx) < A_HW && b.y + 0.35 > a.vy - A_HH && y0 - 0.35 < a.vy + A_HH) { killAlien(a); hit = true; break; }
    }
    if (!hit) for (let j = bombs.length - 1; j >= 0; j--) {
      const o = bombs[j];
      if (Math.abs(b.x - o.x) < 0.3 && b.y + 0.4 > o.y && y0 - 0.4 < o.y) {
        burst(o.x, o.y, 0xffc060, 14, 5, 0.3); flash(o.x, o.y, 0xffa040, 30, 5, 0.25);
        scene.remove(o.m); bombs.splice(j, 1); hit = true; G.score += 5; sfx.clash(); break;
      }
    }
    if (hit || b.y > view.y1 + 1 || Math.abs(b.x) > HALF + 2) { scene.remove(b.m); bolts.splice(i, 1); continue; }
    b.m.position.set(b.x, b.y, 0);
    reqLight(b.x, b.y, 0.6, 0x50d8ff, 6, 4);
  }

  // bombs
  if (st === 'play' && F.enter <= 0) {
    G.bombT -= dt;
    if (G.bombT <= 0) {
      dropBomb();
      const gap = Math.max(0.35, 1.15 - 0.1 * (G.wave - 1));
      G.bombT = rand(0.5, 1.5) * gap;
    }
  }
  for (let i = bombs.length - 1; i >= 0; i--) {
    const o = bombs[i], y0 = o.y;
    o.t += dt;
    o.y += o.vy * dt;
    o.m.position.set(o.x + Math.sin(o.t * 9) * 0.05 * o.wob, o.y, 0);
    o.m.rotation.y += dt * 9; o.m.rotation.z = Math.sin(o.t * 7) * 0.3;
    if (((o.t * 10) | 0) % 2) reqLight(o.x, o.y, 0.6, 0xff5020, 4, 3.5);
    let gone = false;
    for (let y = y0; y >= o.y && !gone; y -= 0.1) {
      if (shieldCell(o.x, y - 0.2)) {
        gone = true; blast(o.x, y - 0.2, 0.5, -1);
        burst(o.x, y - 0.2, 0xff8040, 12, 5, 0.3); smokePuff(o.x, y, 2, 0.6);
        flash(o.x, y, 0xff7030, 45, 6, 0.3); sfx.crumble();
      }
    }
    if (!gone && ship.alive && G.invuln <= 0 && Math.abs(o.x - ship.x) < 0.95 && o.y < SHIP_Y + 0.55 && o.y > SHIP_Y - 0.55) {
      gone = true; hitShip();
    }
    if (!gone && drone && Math.abs(o.x - drone.x) < 0.7 && Math.abs(o.y - drone.y) < 0.55) {
      gone = true; destroyDrone();
    }
    if (!gone && o.y < 0.15) {
      gone = true;
      burst(o.x, 0.2, 0xff7030, 10, 4, 0.3); smokePuff(o.x, 0.2, 3, 0.8);
      flash(o.x, 0.4, 0xff6020, 35, 6, 0.35); sfx.thud();
    }
    if (gone) { scene.remove(o.m); bombs.splice(i, 1); }
  }

  // aliens against the shields and the ground line
  if (st === 'play') {
    let lowest = Infinity;
    for (const a of aliens) {
      if (!a.alive) continue;
      const bot = a.vy - A_HH;
      if (bot < S_TOP) crushShields(a.vx - A_HW, a.vx + A_HW, bot, a.vy + A_HH);
      lowest = Math.min(lowest, bot);
      if (ship.alive && Math.abs(a.vx - ship.x) < A_HW + 0.8 && bot < SHIP_Y + 0.4) hitShip();
      if (drone && Math.abs(a.vx - drone.x) < A_HW + 0.45 && bot < drone.y + 0.55) destroyDrone();
    }
    if (lowest < SHIP_Y + 0.5) overrun();
  }

  // state timers
  if (st === 'dead' && G.stateT > 2) {
    ship.alive = true; ship.group.visible = true; ship.x = ship.tx = 0; ship.vx = 0;
    G.invuln = 2; G.state = 'play'; drawLives();
    clearShots();
  }
  if (st === 'dying' && G.stateT > 2.2) gameOver();
  if (st === 'clear' && G.stateT > 2.4) {
    G.wave++; G.state = 'play';
    clearShots();
    newWave(false); rebuildShields(false);
    banner(`WAVE ${G.wave}`);
    sfx.start();
  }
  if (st === 'over' && G.stateT > 1.2) $('overtap').style.visibility = 'visible';

  updatePowers(dt, st);

  // effects
  updateShields(dt);
  updateDebris(dt);
  glow.update(dt); smoke.update(dt);
  updateFlashes(dt);

  // the camera slides a little with the cannon, so the depth shows
  const camTX = ship.x * 0.32;
  camera.position.x += (camTX - camera.position.x) * (1 - Math.exp(-dt * 3));
  G.shake = Math.max(0, G.shake - dt * 1.6);
  const s = G.shake * G.shake * 1.2;
  shakeOff.x = rand(-s, s); shakeOff.y = rand(-s, s);
  updateProjection();

  // HUD
  if (G.score !== G.shownScore) { G.shownScore = G.score; $('score').textContent = G.score.toLocaleString(); }
  const bestNow = Math.max(G.best, G.score);
  if (bestNow !== G.shownBest) { G.shownBest = bestNow; $('hudbest').textContent = 'BEST ' + bestNow.toLocaleString(); }
  let pw = '';
  if (G.multi > 0) pw += `<span class="pw-m">TRIPLE SHOT ${Math.ceil(G.multi)}</span>`;
  if (G.rapid > 0) pw += `<span class="pw-r">RAPID FIRE ${Math.ceil(G.rapid)}</span>`;
  if (drone) pw += '<span class="pw-d">DRONE</span>';
  if (pw !== G.shownPw) { G.shownPw = pw; $('powers').innerHTML = pw; }
  if (G.wave !== G.shownWave) { G.shownWave = G.wave; $('sector').textContent = 'WAVE ' + G.wave; }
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
resize();
newWave(true);
rebuildShields(true);
showTitle();
setMuted(muted);
requestAnimationFrame(frame);
window.__bulwark = { G, F, ship, powerups, spawnPowerup, orbs, drone: () => drone, aliens: () => aliens, shields, bolts, bombs, startGame, fire, killAlien };
