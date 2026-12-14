// SWELL — a one-thumb 3D arcade game for phones, upright or sideways.
// Hold a finger on the field to blow a bubble there; it swells while you hold and
// you can drag it about. Spike balls bounce around the field: one that touches a
// bubble you're still blowing pops it. Let go and the bubble sets: from then on the
// spike balls bounce off it. Bigger bubbles score more; reach each level's target
// before your bubbles run out. A spike ball boxed into a small enough space fizzles out.
// three.js for the 3D; every model, the field and the sound are made in code.
import * as THREE from './lib/three.module.min.js';

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- the field
// The floor is the x/z plane; the top of the screen is -z. The field is 10 by 16:
// tall when the screen is upright, and turned on its side (x and z swapped) when
// the screen is sideways. Levels are made upright and turned if need be.
const SHORT = 10, LONG = 16;
let land = false;                    // sideways screen
let FW = SHORT, FH = LONG;           // field width (x) and height (z)
const WALL_H = 0.85, RAIL = 0.5;     // obstacle wall height; thickness of the rail round the field
const BALL_R = 0.42;                 // spike ball, to the spike tips
const R_START = 0.3, R_MIN = 0.22, R_MAX = 4.2, GROW = 1.6;   // bubble sizes (radius) and how fast one swells
const KEEP = 0.85;                   // a bubble always stays under the finger: its centre can be pushed at most this much of its radius away
const PER_LEVEL = 10;                // bubbles each level
const FIZZLE_AREA = 2.4;             // a spike ball whose room to roam (for its centre) is smaller than this fizzles
const PTS = 10;                      // points per unit of bubble area
const BONUS = 100;                   // points for each bubble left over when a level is cleared

// rectangles on the floor: { x0, x1, z0, z1 }
const rectGap = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1));
function rectSD(r, x, z) {          // signed distance: negative inside
  const dx = Math.max(r.x0 - x, x - r.x1), dz = Math.max(r.z0 - z, z - r.z1);
  if (dx <= 0 && dz <= 0) return Math.max(dx, dz);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
}
const tpRect = r => ({ x0: r.z0, x1: r.z1, z0: r.x0, z1: r.x1 });

// ---------------------------------------------------------------- levels
// Obstacle walls: bars and blocks, kept well apart so a spike ball can always get
// between them. Then the spike balls, spread out and clear of the walls.
function genLevel(n) {
  const hw = SHORT / 2, hh = LONG / 2;
  for (let attempt = 0; attempt < 300; attempt++) {
    const walls = [], want = Math.min(1 + n, 7);
    for (let guard = 0; guard < 400 && walls.length < want; guard++) {
      let w, h;
      const k = Math.random();
      if (k < 0.25) { w = h = rand(1.0, 1.8); }
      else if (k < 0.62) { w = rand(2, 4.5); h = 0.5; }
      else { w = 0.5; h = rand(2, 5); }
      let x0 = rand(-hw, hw - w), z0 = rand(-hh, hh - h);
      if (x0 < -hw + 1.4) x0 = -hw;
      if (x0 + w > hw - 1.4) x0 = hw - w;
      if (z0 < -hh + 1.4) z0 = -hh;
      if (z0 + h > hh - 1.4) z0 = hh - h;
      const r = { x0, x1: x0 + w, z0, z1: z0 + h };
      if (r.x1 - r.x0 > SHORT - 1.6) continue;        // never wall the field in two
      if (walls.some(o => rectGap(o, r) < 1.4)) continue;
      walls.push(r);
    }
    if (walls.length < want) continue;
    const nb = Math.min(1 + n, 8), speed = Math.min(3 + 0.3 * (n - 1), 5.6);
    const balls = [];
    for (let guard = 0; guard < 400 && balls.length < nb; guard++) {
      const x = rand(-hw + 1, hw - 1), z = rand(-hh + 1, hh - 1);
      if (walls.some(w => rectSD(w, x, z) < 1)) continue;
      if (balls.some(b => Math.hypot(b.x - x, b.z - z) < 2.2)) continue;
      // set off at a slant, never straight along the field
      const a = rand(0.35, Math.PI / 2 - 0.35) + (Math.random() * 4 | 0) * Math.PI / 2;
      balls.push({ x, z, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed });
    }
    if (balls.length < nb) continue;
    return { n, walls, balls, speed };
  }
  return { n, walls: [], balls: [{ x: 0, z: 0, vx: 2, vz: 2.4 }], speed: 3 };
}
const targetFrac = n => Math.min(0.4 + 0.03 * (n - 1), 0.6);

// ---------------------------------------------------------------- renderer, camera, view
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070614);
// The camera looks down on the field from a little south of overhead, so the walls
// and spike balls show their sides. The view is scaled to fit the screen under the HUD.
const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
const TILT = 0.3, CAM_D = 46;
camera.position.set(0, Math.cos(TILT) * CAM_D, Math.sin(TILT) * CAM_D);
camera.lookAt(0, 0, 0);
let pr = Math.min(window.devicePixelRatio || 1, 2), viewW = 400, viewH = 800;
const P0 = new THREE.Matrix4(), fitM = new THREE.Matrix4();
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  viewW = w; viewH = h;
  const turned = (w > h) !== land;
  if (turned) turnField();
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  P0.copy(camera.projectionMatrix);
  // where the field's corners land on screen; scale and slide them into the space under the HUD
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  for (const x of [-FW / 2 - RAIL, FW / 2 + RAIL]) for (const z of [-FH / 2 - RAIL, FH / 2 + RAIL]) for (const y of [0, WALL_H]) {
    v.set(x, y, z).project(camera);
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  const safeTop = $('safeprobe').getBoundingClientRect().height || 0;
  const top = 1 - 2 * (safeTop + (land ? 56 : 66)) / h, bot = -1 + 2 * Math.max(10, h * 0.03) / h, mx = 0.03;
  const s = Math.min((2 - 2 * mx) / (x1 - x0), (top - bot) / (y1 - y0));
  const ty = (top + bot) / 2 - s * (y0 + y1) / 2;
  fitM.set(s, 0, 0, -s * (x0 + x1) / 2, 0, s, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1);
  camera.projectionMatrix.multiplyMatrices(fitM, P0);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  for (const p of particleSystems) p.mat.uniforms.uScale.value = h * pr * 0.5 * camera.projectionMatrix.elements[5];
  // a bubble being blown when the screen turns sets where it is
  if (turned && held) { ptr = null; release(); }
}

// ---------------------------------------------------------------- lights and reflections
// A small studio, rendered once into a reflection map: a violet dome with a big soft
// window overhead and coloured strips, so the metal and the bubbles have something to mirror.
{
  const env = new THREE.Scene();
  const dome = new THREE.SphereGeometry(50, 32, 16);
  const cols = [], pos = dome.attributes.position;
  const lo = new THREE.Color(0x0c0a20), hi = new THREE.Color(0x6a70c8), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { c.copy(lo).lerp(hi, clamp(pos.getY(i) / 50 * 0.8 + 0.35, 0, 1)); cols.push(c.r, c.g, c.b); }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  env.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w, h, color, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(30, 22, new THREE.Color(4, 4, 4.4), -12, 34, -10);
  panel(40, 5, new THREE.Color(0.4, 2.2, 3), 30, 10, 20);
  panel(40, 5, new THREE.Color(3, 0.7, 2.2), -32, 8, 18);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.03).texture;
  pm.dispose();
}
scene.add(new THREE.HemisphereLight(0xa8b0ff, 0x1a1030, 0.7));
const LIGHT_DIR = new THREE.Vector3(-0.45, 1, -0.35).normalize();
const keyLight = new THREE.DirectionalLight(0xfff2e8, 1.6);
keyLight.position.copy(LIGHT_DIR).multiplyScalar(20);
scene.add(keyLight);
// where a thing's shadow falls, per unit of height
const SHX = -LIGHT_DIR.x / LIGHT_DIR.y, SHZ = -LIGHT_DIR.z / LIGHT_DIR.y;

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
    this.points.renderOrder = additive ? 4 : 3;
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
      if (d[o + 1] < 0.03) { d[o + 1] = 0.03; d[o + 4] *= -0.3; d[o + 3] *= 0.6; d[o + 5] *= 0.6; }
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
const glow = new Particles(1500, true);
const drops = new Particles(900, false);

// ---------------------------------------------------------------- shadows (soft blobs on the floor)
function radialTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, col] of stops) gr.addColorStop(t, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const flatGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ map: radialTex([[0, 'rgba(0,0,0,0.6)'], [0.5, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false });
// a bubble throws a ring of shadow with a bright spot of focused light inside it
const ringMat = new THREE.MeshBasicMaterial({ map: radialTex([[0, 'rgba(0,0,0,0.05)'], [0.62, 'rgba(0,0,0,0.12)'], [0.84, 'rgba(0,0,0,0.34)'], [0.93, 'rgba(0,0,0,0.12)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false });
const causticMat = new THREE.MeshBasicMaterial({ map: radialTex([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(200,230,255,0.5)'], [1, 'rgba(160,140,255,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
function flat(mat, order) {
  const m = new THREE.Mesh(flatGeo, mat);
  m.position.y = 0.015; m.renderOrder = order;
  scene.add(m);
  return m;
}

// ---------------------------------------------------------------- the floor, the rail, the walls
const floorTex = (() => {
  // soft hexagonal tiles, two units across
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#17153a'; g.fillRect(0, 0, 256, 256);
  const hex = (cx, cy, r) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); };
  const R = 256 / 4 / Math.sqrt(3) * 2 / 2 * 1.0;
  for (let j = -1; j < 6; j++) for (let i = -1; i < 6; i++) {
    const cx = i * 64 + (j % 2 ? 32 : 0), cy = j * 55.4;
    hex(cx, cy, R - 3);
    const v = 30 + ((i * 7 + j * 13) % 5) * 3;
    g.fillStyle = `rgb(${v - 6},${v - 8},${v + 30})`; g.fill();
    g.strokeStyle = 'rgba(150,140,255,0.10)'; g.lineWidth = 2; g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
})();
// hex rows repeat every 2 x 110.8/256*2 units; near enough square for the eye
const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.5 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), floorMat);
scene.add(floor);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0a0918, roughness: 0.9 }));
ground.position.y = -0.02; scene.add(ground);

const wallMat = new THREE.MeshStandardMaterial({ color: 0x4c4a92, roughness: 0.32, metalness: 0.45, envMapIntensity: 1.1 });
const railMat = new THREE.MeshStandardMaterial({ color: 0x2c2a5e, roughness: 0.35, metalness: 0.5 });
const stripMat = new THREE.MeshBasicMaterial({ color: 0xa898ff, transparent: true, opacity: 0.85 });
// a bevelled block standing on the floor
function block(r, h, mat) {
  const b = 0.07, w = r.x1 - r.x0, d = r.z1 - r.z0;
  const s = new THREE.Shape();
  s.moveTo(b, b); s.lineTo(w - b, b); s.lineTo(w - b, d - b); s.lineTo(b, d - b); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 1 });
  // shape (x, y) becomes floor (x, z); the extrusion becomes height
  geo.rotateX(Math.PI / 2); geo.translate(0, h - b, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(r.x0, 0, r.z0);
  return m;
}
const fieldGroup = new THREE.Group(); scene.add(fieldGroup);
const wallShadows = [];
function buildField() {
  for (const c of [...fieldGroup.children]) { fieldGroup.remove(c); c.geometry.dispose(); }
  floor.scale.set(FW, 1, FH);
  floorTex.repeat.set(FW / 2, FH / 2);
  const hw = FW / 2, hh = FH / 2;
  for (const r of [
    { x0: -hw - RAIL, x1: hw + RAIL, z0: -hh - RAIL, z1: -hh }, { x0: -hw - RAIL, x1: hw + RAIL, z0: hh, z1: hh + RAIL },
    { x0: -hw - RAIL, x1: -hw, z0: -hh, z1: hh }, { x0: hw, x1: hw + RAIL, z0: -hh, z1: hh },
  ]) fieldGroup.add(block(r, WALL_H * 0.75, railMat));
  for (const w of walls) {
    fieldGroup.add(block(w, WALL_H, wallMat));
    // a glowing strip along the top
    const s = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.05, w.x1 - w.x0 - 0.26), Math.max(0.05, w.z1 - w.z0 - 0.26)).rotateX(-Math.PI / 2), stripMat);
    s.position.set((w.x0 + w.x1) / 2, WALL_H + 0.005, (w.z0 + w.z1) / 2);
    fieldGroup.add(s);
    // a soft shadow on the floor beside it
    const sh = new THREE.Mesh(flatGeo, blobMat);
    sh.scale.set(w.x1 - w.x0 + 0.9, 1, w.z1 - w.z0 + 0.9);
    sh.position.set((w.x0 + w.x1) / 2 + SHX * 0.35, 0.012, (w.z0 + w.z1) / 2 + SHZ * 0.35);
    sh.renderOrder = 1;
    fieldGroup.add(sh);
  }
}

// ---------------------------------------------------------------- spike balls
// A dark red core with steel spikes on every face of an icosahedron, rolling as it goes.
const ballGeo = (() => {
  const parts = [];
  const core = new THREE.IcosahedronGeometry(BALL_R * 0.6, 2).toNonIndexed();
  const ico = new THREE.IcosahedronGeometry(1, 0), p = ico.attributes.position;
  const dirs = [];
  const seen = new Set();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    const key = v.toArray().map(a => a.toFixed(3)).join();
    if (!seen.has(key)) { seen.add(key); dirs.push(v); }
  }
  // the middle of each face too
  for (let i = 0; i < p.count; i += 3) dirs.push(new THREE.Vector3(p.getX(i) + p.getX(i + 1) + p.getX(i + 2), p.getY(i) + p.getY(i + 1) + p.getY(i + 2), p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)).normalize());
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  const coreCol = new THREE.Color(0xc02040), spikeCol = new THREE.Color(0xe8ecf6);
  const colorize = (g, col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  parts.push(colorize(core, coreCol));
  for (const d of dirs) {
    const long = dirs.indexOf(d) < 12;
    const len = long ? BALL_R * 0.55 : BALL_R * 0.4;
    const cone = new THREE.ConeGeometry(BALL_R * 0.12, len, 6).toNonIndexed();
    cone.translate(0, BALL_R * 0.52 + len / 2, 0);
    q.setFromUnitVectors(up, d); m.makeRotationFromQuaternion(q); cone.applyMatrix4(m);
    parts.push(colorize(cone, spikeCol));
  }
  // join them into one geometry
  let total = 0; for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
})();
const ballMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.25, emissive: 0x500818, envMapIntensity: 1.5 });
let balls = [];
function addBall(o) {
  const mesh = new THREE.Mesh(ballGeo, ballMat.clone());
  mesh.quaternion.setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)));
  scene.add(mesh);
  const b = { x: o.x, z: o.z, vx: o.vx, vz: o.vz, speed: Math.hypot(o.vx, o.vz), mesh, shadow: flat(blobMat, 1), fizz: 0, born: 0, squash: 0 };
  b.shadow.scale.set(BALL_R * 2.3, 1, BALL_R * 2.3);
  balls.push(b);
  return b;
}
function removeBall(b) {
  scene.remove(b.mesh); scene.remove(b.shadow); b.mesh.material.dispose();
  balls = balls.filter(o => o !== b);
}

// ---------------------------------------------------------------- bubbles
// Each bubble is a dome standing on the floor, drawn with its own film of colour:
// a rim that catches the studio light, shifting rainbow bands, a window highlight
// and a sharp glint. A bubble you're still blowing shimmers warm at its rim and wobbles.
const BVS = `uniform float uTime, uJig, uSeed;
varying vec3 vN, vW;
void main(){
  vec3 p = position;
  float w = sin(p.x * 4.0 + uTime * 8.0 + uSeed) * sin(p.z * 3.5 - uTime * 6.5) + 0.5 * sin(p.y * 5.0 + uTime * 11.0);
  p += normal * w * uJig;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const BFS = `uniform float uTime, uHeld, uSeed, uAlpha, uFlash;
varying vec3 vN, vW;
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float f = 1.0 - ndv;
  float fres = 0.05 + 0.95 * pow(f, 2.6);
  float th = f * 1.5 + N.y * 0.35 + uSeed
    + 0.22 * sin(vW.x * 0.9 + uTime * 0.6 + uSeed * 3.0) + 0.22 * sin(vW.z * 1.2 - uTime * 0.45 + uSeed * 5.0);
  vec3 film = 0.5 + 0.5 * cos(6.2831 * (th + vec3(0.0, 0.33, 0.67)));
  vec3 R = reflect(-V, N);
  vec3 sky = mix(vec3(0.16, 0.12, 0.36), vec3(0.62, 0.72, 1.0), clamp(R.y * 0.6 + 0.4, 0.0, 1.0));
  float win = 0.8 * smoothstep(0.93, 0.965, dot(R, normalize(vec3(-0.45, 1.0, -0.35))));
  float spec = pow(max(dot(R, normalize(vec3(-0.25, 1.0, 0.1))), 0.0), 260.0);
  float back = pow(max(dot(R, normalize(vec3(0.8, 0.35, 0.5))), 0.0), 24.0);
  vec3 col = film * sky * 2.2 * fres + film * 0.12;
  col += vec3(1.0) * (win * 0.8 + spec * 1.6) + vec3(1.0, 0.45, 0.85) * back * 0.55;
  col += uHeld * vec3(1.0, 0.62, 0.3) * pow(f, 3.0) * (0.45 + 0.3 * sin(uTime * 11.0));
  col += uFlash * vec3(0.8, 1.0, 1.0) * (0.3 + fres);
  float a = clamp(0.1 + fres * 0.9 + win * 0.75 + spec + back * 0.3 + uFlash * 0.4, 0.0, 1.0) * uAlpha;
  gl_FragColor = vec4(col, a);
}`;
const bubbleGeo = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
let bubbles = [];          // set bubbles: solid to the spike balls
let held = null;           // the bubble being blown
function makeBubble(x, z, r) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uJig: { value: 0 }, uSeed: { value: Math.random() * 6 }, uHeld: { value: 1 }, uAlpha: { value: 1 }, uFlash: { value: 0 } },
    vertexShader: BVS, fragmentShader: BFS, transparent: true, depthWrite: false,
  });
  const mesh = new THREE.Mesh(bubbleGeo, mat);
  mesh.renderOrder = 2;
  scene.add(mesh);
  const b = { x, z, r, mesh, shadow: flat(ringMat, 1), caustic: flat(causticMat, 1), jig: 0, flash: 0, age: 0 };
  placeBubble(b);
  return b;
}
function placeBubble(b) {
  b.mesh.position.set(b.x, 0, b.z);
  b.mesh.scale.set(b.r, b.r * 0.92, b.r);
  const h = b.r * 0.5;
  b.shadow.position.set(b.x + SHX * h, 0.014, b.z + SHZ * h);
  b.shadow.scale.set(b.r * 2.1, 1, b.r * 2.1);
  b.caustic.position.set(b.x + SHX * h * 1.25, 0.016, b.z + SHZ * h * 1.25);
  b.caustic.scale.set(b.r * 0.55, 1, b.r * 0.55);
}
function removeBubble(b) {
  scene.remove(b.mesh); scene.remove(b.shadow); scene.remove(b.caustic);
  b.mesh.material.dispose();
}

// ---------------------------------------------------------------- room to move
let walls = [];
// how far a point is from the nearest edge, wall or set bubble (negative inside one)
function clearance(x, z) {
  let d = Math.min(x + FW / 2, FW / 2 - x, z + FH / 2, FH / 2 - z);
  for (const w of walls) d = Math.min(d, rectSD(w, x, z));
  for (const b of bubbles) d = Math.min(d, Math.hypot(b.x - x, b.z - z) - b.r);
  return d;
}
// nudge a circle out of everything it overlaps (leaving out `skip`; `extra` are more circles in the way)
function pushOut(c, r, skip = null, extra = null) {
  for (let it = 0; it < 10; it++) {
    let moved = false;
    for (const w of walls) {
      const qx = clamp(c.x, w.x0, w.x1), qz = clamp(c.z, w.z0, w.z1);
      let dx = c.x - qx, dz = c.z - qz, d = Math.hypot(dx, dz);
      if (d === 0) {           // centre inside the wall: out the nearest side
        const ex = [c.x - w.x0, w.x1 - c.x, c.z - w.z0, w.z1 - c.z], k = ex.indexOf(Math.min(...ex));
        if (k === 0) c.x = w.x0 - r; else if (k === 1) c.x = w.x1 + r; else if (k === 2) c.z = w.z0 - r; else c.z = w.z1 + r;
        moved = true;
      } else if (d < r) { c.x += dx / d * (r - d); c.z += dz / d * (r - d); moved = true; }
    }
    for (const list of extra ? [bubbles, extra] : [bubbles]) for (const b of list) {
      if (b === skip) continue;
      const dx = c.x - b.x, dz = c.z - b.z, d = Math.hypot(dx, dz) || 1e-6;
      if (d < r + b.r) { c.x += dx / d * (r + b.r - d); c.z += dz / d * (r + b.r - d); moved = true; }
    }
    const nx = FW / 2 > r ? clamp(c.x, -FW / 2 + r, FW / 2 - r) : 0, nz = FH / 2 > r ? clamp(c.z, -FH / 2 + r, FH / 2 - r) : 0;
    if (nx !== c.x || nz !== c.z) { c.x = nx; c.z = nz; moved = true; }
    if (!moved) break;
  }
}
// Set bubbles float up the screen (towards -z), speeding up gently. Anything in the way
// stops them: walls, the top edge, other bubbles, the one being blown and the spike balls.
// A round obstacle or a wall's corner tips them aside, so they slide round it and carry on.
const RISE_ACC = 2.2, RISE_MAX = 2.2;
let trapT = 0;
function floatBubbles(dt) {
  if (!bubbles.length) return;
  const extra = balls.filter(b => !b.fizz).map(b => ({ x: b.x, z: b.z, r: BALL_R }));
  if (held) extra.push(held);
  let moving = false;
  // the highest first, so the ones below stack up under them
  for (const b of [...bubbles].sort((a, c) => a.z - c.z)) {
    b.rise = Math.min(RISE_MAX, (b.rise || 0) + RISE_ACC * dt);
    const c = { x: b.x + b.drift * b.rise * dt, z: b.z - b.rise * dt };   // a slight lean, so one perched on another slips off
    pushOut(c, b.r, b, extra);
    // never pushed further than it meant to go (a spike ball can't shove it about)
    const mx = c.x - b.x, mz = c.z - b.z, m = Math.hypot(mx, mz), lim = b.rise * dt;
    if (m > lim && m > 0) { c.x = b.x + mx / m * lim; c.z = b.z + mz / m * lim; }
    if (clearanceFor(c.x, c.z, b, extra) < b.r - 0.02) { b.rise = 0; continue; }
    // blocked: it slows to what it actually managed
    const went = Math.hypot(c.x - b.x, c.z - b.z);
    b.rise = Math.min(b.rise, went / Math.max(dt, 1e-4) + 0.4);
    if (went > 0.002) { moving = true; b.x = c.x; b.z = c.z; placeBubble(b); }
  }
  // as bubbles drift, look again for boxed-in spike balls now and then
  trapT -= dt;
  if (moving && trapT <= 0) { trapT = 0.3; checkTrapped(); }
}
function clearanceFor(x, z, skip, extra) {
  let d = Math.min(x + FW / 2, FW / 2 - x, z + FH / 2, FH / 2 - z);
  for (const w of walls) d = Math.min(d, rectSD(w, x, z));
  for (const list of [bubbles, extra]) for (const b of list) if (b !== skip) d = Math.min(d, Math.hypot(b.x - x, b.z - z) - b.r);
  return d;
}

// where a bubble of radius r goes for a finger at (fx, fz), and whether it fits there
function fitAt(fx, fz, r) {
  const c = { x: fx, z: fz };
  pushOut(c, r);
  c.ok = Math.hypot(c.x - fx, c.z - fz) <= r * KEEP + 1e-3 && clearance(c.x, c.z) >= r - 0.01;
  return c;
}

// The bubble swells towards the walls and slides away from them as it grows, as long
// as it stays under the finger. Squeezed (into a corner, or dragged against a wall),
// it shrinks to whatever fits. If it can't go where the finger is at all, it stays put.
function solveHeld(dt) {
  const h = held, want = Math.min(R_MAX, h.r + GROW * dt);
  let c = fitAt(finger.x, finger.z, want);
  if (c.ok) { h.x = c.x; h.z = c.z; h.r = want; return; }
  let lo = R_MIN, hi = want, best = fitAt(finger.x, finger.z, lo);
  if (!best.ok) { h.r = clamp(clearance(h.x, h.z), R_MIN, h.r); return; }
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2, m = fitAt(finger.x, finger.z, mid);
    if (m.ok) { lo = mid; best = m; } else hi = mid;
  }
  h.x = best.x; h.z = best.z; h.r = lo;
}

// Which spike balls are boxed in: map the floor in small squares, mark where a ball's
// centre could be, and measure each ball's patch.
const CELL = 0.2;
function checkTrapped() {
  const cw = Math.round(FW / CELL), ch = Math.round(FH / CELL);
  const free = new Uint8Array(cw * ch), label = new Int32Array(cw * ch).fill(-1), sizes = [];
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const x = -FW / 2 + (i + 0.5) * CELL, z = -FH / 2 + (j + 0.5) * CELL;
    free[j * cw + i] = clearance(x, z) >= BALL_R ? 1 : 0;
  }
  const stack = [];
  for (let s = 0; s < cw * ch; s++) {
    if (!free[s] || label[s] >= 0) continue;
    const id = sizes.length; let n = 0;
    label[s] = id; stack.push(s);
    while (stack.length) {
      const c = stack.pop(), i = c % cw, j = (c / cw) | 0; n++;
      if (i > 0 && free[c - 1] && label[c - 1] < 0) { label[c - 1] = id; stack.push(c - 1); }
      if (i < cw - 1 && free[c + 1] && label[c + 1] < 0) { label[c + 1] = id; stack.push(c + 1); }
      if (j > 0 && free[c - cw] && label[c - cw] < 0) { label[c - cw] = id; stack.push(c - cw); }
      if (j < ch - 1 && free[c + cw] && label[c + cw] < 0) { label[c + cw] = id; stack.push(c + cw); }
    }
    sizes.push(n);
  }
  for (const b of balls) {
    if (b.fizz) continue;
    const i0 = clamp(Math.floor((b.x + FW / 2) / CELL), 0, cw - 1), j0 = clamp(Math.floor((b.z + FH / 2) / CELL), 0, ch - 1);
    let area = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= cw || j >= ch) continue;
      const l = label[j * cw + i];
      if (l >= 0) area = Math.max(area, sizes[l] * CELL * CELL);
    }
    if (area < FIZZLE_AREA) startFizzle(b);
  }
}
function freeArea() {
  let n = 0;
  const step = 0.25;
  for (let z = -FH / 2 + step / 2; z < FH / 2; z += step) for (let x = -FW / 2 + step / 2; x < FW / 2; x += step) {
    if (!walls.some(w => rectSD(w, x, z) < 0)) n++;
  }
  return n * step * step;
}

// ---------------------------------------------------------------- turning the screen
// Swap x and z for everything on the field, so the field lies the long way across the screen.
function turnField() {
  land = !land;
  [FW, FH] = [FH, FW];
  walls = walls.map(tpRect);
  for (const b of balls) { [b.x, b.z] = [b.z, b.x]; [b.vx, b.vz] = [b.vz, b.vx]; }
  for (const b of bubbles) { [b.x, b.z] = [b.z, b.x]; placeBubble(b); }
  if (held) { [held.x, held.z] = [held.z, held.x]; [finger.x, finger.z] = [finger.z, finger.x]; placeBubble(held); }
  [cursor.x, cursor.z] = [cursor.z, cursor.x];
  if (G.def) G.def = { ...G.def, walls: G.def.walls.map(tpRect), balls: G.def.balls.map(o => ({ x: o.z, z: o.x, vx: o.vz, vz: o.vx })) };
  buildField();
}

// ---------------------------------------------------------------- audio (synthesized)
let actx = null, master = null, noiseBuf = null, muted = store.get('swell.mute') === '1';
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
function noise(dur, vol, type, f0, f1, q = 1, when = 0) {
  if (!actx) return;
  const t = actx.currentTime + when, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  env(g, t, 0.01, vol, dur); s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.1);
}
let tickT = 0, boingT = 0;
const sfx = {
  pop: () => { noise(0.12, 0.4, 'highpass', 2500, 900, 1); tone('sine', 1400, 180, 0.08, 0.2); noise(0.4, 0.06, 'bandpass', 5000, 3000, 2, 0.04); },
  set: r => { const f = 900 - Math.min(r, 4) * 110; tone('sine', f, f * 1.9, 0.12, 0.14); tone('triangle', f * 1.5, f * 2.6, 0.1, 0.05, 0.06); },
  tick: () => { const t = performance.now(); if (t - tickT < 55) return; tickT = t; tone('triangle', 1700, 1100, 0.035, 0.03); },
  boing: () => { const t = performance.now(); if (t - boingT < 70) return; boingT = t; tone('sine', 260, 420, 0.12, 0.08); },
  clack: () => { tone('square', 2400, 1600, 0.02, 0.025); },
  fizzle: () => { noise(1.1, 0.16, 'bandpass', 5000, 900, 1.5); tone('sawtooth', 300, 50, 1.0, 0.06); tone('sine', 900, 120, 0.6, 0.04, 0.1); },
  refuse: () => { tone('square', 130, 110, 0.12, 0.05); },
  clear: () => { [0, 0.09, 0.18, 0.3, 0.42].forEach((w, i) => tone('triangle', [523, 659, 784, 1047, 1319][i], [523, 659, 784, 1047, 1319][i], 0.2, 0.08, w)); },
  start: () => { [0, 0.09, 0.18].forEach((w, i) => tone('triangle', [440, 554, 659][i], [440, 554, 659][i], 0.16, 0.08, w)); },
  over: () => { [0, 0.18, 0.36].forEach((w, i) => tone('triangle', [392, 330, 262][i], [392, 330, 262][i] * 0.98, 0.3, 0.08, w)); },
};
// the breath of a bubble being blown: a soft rising tone with a hiss under it, its pitch following the size
let blowNodes = null;
function startBlow() {
  if (!actx || blowNodes) return;
  const t = actx.currentTime, out = actx.createGain();
  out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.06, t + 0.08); out.connect(master);
  const o = actx.createOscillator(); o.type = 'triangle'; o.frequency.value = 300;
  const vib = actx.createOscillator(), vg = actx.createGain(); vib.frequency.value = 6; vg.gain.value = 6; vib.connect(vg); vg.connect(o.frequency);
  const og = actx.createGain(); og.gain.value = 0.6; o.connect(og); og.connect(out);
  const s = actx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.2;
  const ng = actx.createGain(); ng.gain.value = 0.35; s.connect(f); f.connect(ng); ng.connect(out);
  o.start(t); vib.start(t); s.start(t, Math.random());
  blowNodes = { out, o, vib, s, f };
}
function setBlow(r) {
  if (!blowNodes || !actx) return;
  const t = actx.currentTime;
  blowNodes.o.frequency.setTargetAtTime(240 + r * 95, t, 0.05);
  blowNodes.f.frequency.setTargetAtTime(1000 + r * 400, t, 0.05);
}
function stopBlow() {
  if (!blowNodes || !actx) { blowNodes = null; return; }
  const t = actx.currentTime, { out, o, vib, s } = blowNodes;
  out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t); out.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  for (const n of [o, vib, s]) n.stop(t + 0.1);
  blowNodes = null;
}
function setMuted(m) {
  muted = m; store.set('swell.mute', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
  $('mute').style.opacity = m ? 0.4 : 1;
}

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', tries: 3, paused: false, t: 0, stateT: 0, score: 0, level: 1, left: PER_LEVEL, levelPts: 0, target: 0,
  best: +(store.get('swell.best') || 0), def: null,
};
const finger = { x: 0, z: 0 };
const cursor = { x: 0, z: 0 };
let kbMode = false;

function clearField() {
  for (const b of bubbles) removeBubble(b);
  bubbles = [];
  if (held) { removeBubble(held); held = null; stopBlow(); }
  for (const b of [...balls]) removeBall(b);
  glow.clear(); drops.clear();
}
function startLevel(def) {
  clearField();
  G.def = def;
  walls = def.walls.map(r => ({ ...r }));
  buildField();
  for (const o of def.balls) addBall(o);
  G.left = PER_LEVEL; G.levelPts = 0;
  G.target = Math.max(100, Math.round(freeArea() * PTS * targetFrac(def.n) / 50) * 50);
  G.stateT = 0;
  drawBubbles(); drawTarget();
}
// a level is made upright; turn it if the screen is sideways
function newLevel(n) {
  const d = genLevel(n);
  if (!land) return d;
  return { ...d, walls: d.walls.map(tpRect), balls: d.balls.map(o => ({ x: o.z, z: o.x, vx: o.vz, vz: o.vx })) };
}
function startGame() {
  G.score = 0; G.level = 1; G.startScore = 0; G.tries = 3;
  // the title screen already shows level 1
  startLevel(G.def && G.def.n === 1 ? G.def : newLevel(1));
  G.state = 'play';
  $('titlescreen').classList.add('hidden');
  $('overscreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  cursor.x = 0; cursor.z = 0;
  banner('LEVEL 1', `REACH ${G.target.toLocaleString()} POINTS`);
  sfx.start();
}
function nextLevel() {
  G.level++;
  G.startScore = G.score;
  startLevel(newLevel(G.level));
  G.state = 'play';
  banner('LEVEL ' + G.level, `REACH ${G.target.toLocaleString()} POINTS`);
  sfx.start();
}
// out of bubbles: the same level again, same walls and spike balls, its points taken back.
// Three retries a game; out of bubbles with none left is game over.
function retryLevel() {
  G.tries--;
  G.score = G.startScore;
  startLevel(G.def);
  G.state = 'play';
  banner('TRY AGAIN', G.tries ? `${G.tries} MORE ${G.tries > 1 ? 'TRIES' : 'TRY'} AFTER THIS` : 'LAST TRY');
  sfx.start();
}
function gameOver() {
  G.state = 'over'; G.stateT = 0;
  const score = G.score, isBest = score > G.best;
  if (isBest) { G.best = score; store.set('swell.best', String(score)); }
  $('finalscore').textContent = score.toLocaleString();
  $('newbest').classList.toggle('hidden', !isBest);
  $('overinfo').textContent = `LEVEL ${G.level} · BEST ${G.best.toLocaleString()}`;
  $('overtap').style.visibility = 'hidden';
  $('overscreen').classList.remove('hidden');
  $('hud').classList.add('hidden');
  sfx.over();
}

// ---------------------------------------------------------------- blowing, setting, popping
function tryBlow(x, z) {
  if (G.state !== 'play' || held) return;
  if (G.left <= 0) { sfx.refuse(); return; }
  x = clamp(x, -FW / 2, FW / 2); z = clamp(z, -FH / 2, FH / 2);
  if (clearance(x, z) < R_START) { sfx.refuse(); return; }
  if (balls.some(b => !b.fizz && Math.hypot(b.x - x, b.z - z) < R_START + BALL_R + 0.05)) { sfx.refuse(); return; }
  finger.x = x; finger.z = z;
  held = makeBubble(x, z, R_START);
  G.left--; drawBubbles();
  startBlow();
}
function release() {
  if (!held) return;
  const b = held; held = null;
  stopBlow();
  b.mesh.material.uniforms.uHeld.value = 0;
  b.flash = 1; b.jig = 0.06; b.rise = 0; b.drift = rand(-0.12, 0.12);
  bubbles.push(b);
  const pts = Math.round(Math.PI * b.r * b.r * PTS);
  G.score += pts; G.levelPts += pts;
  sfx.set(b.r);
  showPts(b, pts);
  G.stateT = 0;   // the out-of-bubbles check waits a moment after the last bubble
  drawTarget();
  checkTrapped();
  if (G.state === 'play' && G.levelPts >= G.target) levelClear();
}
function pop(b) {
  if (held !== b) return;
  held = null;
  stopBlow();
  sfx.pop();
  // droplets spray from the rim, a mist hangs where it was
  const n = Math.round(20 + b.r * 18);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rand(1.5, 4) + b.r * 0.6;
    drops.emit(b.x + Math.cos(a) * b.r, rand(0.1, b.r * 0.7), b.z + Math.sin(a) * b.r, Math.cos(a) * s, rand(1, 4), Math.sin(a) * s, rand(0.35, 0.7), 0.09, 0.04, 0.85, 0.92, 1, 0.75, 2.5, -14);
  }
  for (let i = 0; i < n * 0.6; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * b.r;
    glow.emit(b.x + Math.cos(a) * d, rand(0.1, b.r * 0.6), b.z + Math.sin(a) * d, Math.cos(a) * 1.2, rand(0, 1), Math.sin(a) * 1.2, rand(0.2, 0.45), 0.25, 0.05, 0.7, 0.6, 1, 0.6, 3, 0);
  }
  removeBubble(b);
  shake(0.25);
  if (G.left <= 0) G.stateT = 0;
}
function startFizzle(b) {
  if (b.fizz) return;
  b.fizz = 0.0001;
  sfx.fizzle();
}
function levelClear() {
  G.state = 'clear'; G.stateT = 0;
  if (held) release();
  // every bubble left over is a bonus
  const bonus = G.left * BONUS;
  G.score += bonus;
  if (G.score > G.best) { G.best = G.score; store.set('swell.best', String(G.score)); }
  banner('LEVEL CLEAR', bonus ? `BONUS ${G.left} × ${BONUS} = ${bonus.toLocaleString()}` : `${G.levelPts.toLocaleString()} POINTS`);
  sfx.clear();
  for (let i = 0; i < G.left; i++) tone('triangle', 1568, 1568, 0.06, 0.04, 0.6 + i * 0.07);
  G.left = 0;
  drawBubbles(); drawTarget();
  balls.forEach((b, i) => setTimeout(() => { if (balls.includes(b)) startFizzle(b); }, 250 + i * 160));
}

// ---------------------------------------------------------------- HUD
function banner(text, small, red) {
  const el = $('banner');
  el.innerHTML = text + (small ? `<small>${small}</small>` : '');
  el.classList.toggle('red', !!red);
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function drawBubbles() { $('bubbles').innerHTML = '<i></i>'.repeat(Math.max(0, G.left)); }
function drawTarget() {
  const k = G.target ? Math.min(1, G.levelPts / G.target) : 0;
  $('fill').style.width = (k * 100) + '%';
  $('fill').classList.toggle('done', k >= 1);
  $('target').textContent = `${G.levelPts.toLocaleString()} / ${G.target.toLocaleString()}`;
  $('level').textContent = 'LEVEL ' + G.level;
  $('score').textContent = G.score.toLocaleString();
  $('tries').textContent = 'RETRIES ' + G.tries;
  $('hudbest').textContent = 'BEST ' + Math.max(G.best, G.score).toLocaleString();
}
const pv = new THREE.Vector3();
function showPts(b, pts) {
  pv.set(b.x, b.r * 0.9, b.z).project(camera);
  const el = $('pts');
  el.textContent = '+' + pts.toLocaleString();
  el.style.left = ((pv.x + 1) / 2 * viewW) + 'px';
  el.style.top = ((1 - pv.y) / 2 * viewH) + 'px';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function showTitle() { $('titlebest').textContent = G.best ? `BEST ${G.best.toLocaleString()}` : ''; }

// ---------------------------------------------------------------- input
// Touch (or click) and hold on the field to blow a bubble there; drag to move it; let go to set it.
// On a keyboard: arrows or WASD move an aiming ring, and holding space blows.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
function floorAt(cx, cy) {
  ndc.set(cx / viewW * 2 - 1, -(cy / viewH) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (!ray.ray.intersectPlane(floorPlane, hit)) return null;
  return { x: hit.x, z: hit.z };
}
let ptr = null;            // the finger that's blowing
let tapPtr = null;         // a tap on a screen (title, game over, pause)
const keys = new Set();
function isUI(e) { return e.target.closest && e.target.closest('button, a'); }
window.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  initAudio();
  if (e.pointerType === 'mouse') kbMode = false;
  if (G.paused || G.state !== 'play') { if (tapPtr === null) tapPtr = e.pointerId; return; }
  if (ptr !== null || held) return;
  const p = floorAt(e.clientX, e.clientY);
  if (!p) return;
  ptr = e.pointerId;
  kbMode = false;
  tryBlow(p.x, p.z);
});
window.addEventListener('pointermove', e => {
  if (e.pointerId !== ptr || !held) return;
  const p = floorAt(e.clientX, e.clientY);
  if (p) { finger.x = clamp(p.x, -FW / 2, FW / 2); finger.z = clamp(p.z, -FH / 2, FH / 2); }
});
function endPointer(e) {
  if (e.pointerId === tapPtr) { tapPtr = null; if (e.type === 'pointerup') tap(); }
  if (e.pointerId === ptr) { ptr = null; release(); }
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);
function tap() {
  if (G.paused) { setPaused(false); return; }
  if (G.state === 'title') startGame();
  else if (G.state === 'over' && G.stateT > 1.2) startGame();
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if (k.startsWith('arrow') || 'wasd'.includes(k) && k.length === 1) kbMode = true;
  if ((k === ' ' || k === 'enter') && !e.repeat) {
    if (G.paused || G.state === 'title' || G.state === 'over') tap();
    else if (k === ' ' && G.state === 'play' && ptr === null) { kbMode = true; tryBlow(cursor.x, cursor.z); }
  }
  if (k === 'p' || k === 'escape') { if (G.state !== 'title' && G.state !== 'over') setPaused(!G.paused); }
  if (k === 'm') setMuted(!muted);
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === ' ' && ptr === null) release();
});
window.addEventListener('blur', () => { keys.clear(); if (ptr === null) release(); });
$('mute').addEventListener('click', () => { initAudio(); setMuted(!muted); });
$('pause').addEventListener('click', () => setPaused(!G.paused));
function setPaused(p) {
  if (p && (G.state === 'title' || G.state === 'over')) return;
  if (p && held) { ptr = null; release(); }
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

// the aiming ring for the keyboard
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xb9ecff, transparent: true, opacity: 0.8, depthWrite: false }));
reticle.position.y = 0.03; reticle.renderOrder = 5; scene.add(reticle);

// ---------------------------------------------------------------- the spike balls move
let shakeAmt = 0;
const shake = a => { shakeAmt = Math.max(shakeAmt, a); };
// bounce off a surface whose outward normal is (nx, nz), pushed out by pen
function bounce(b, nx, nz, pen) {
  b.x += nx * pen; b.z += nz * pen;
  const vn = b.vx * nx + b.vz * nz;
  if (vn < 0) {
    b.vx -= 2 * vn * nx; b.vz -= 2 * vn * nz;
    // a touch of wobble, so no ball settles into a loop
    const a = rand(-0.05, 0.05), c = Math.cos(a), s = Math.sin(a);
    [b.vx, b.vz] = [b.vx * c - b.vz * s, b.vx * s + b.vz * c];
    b.squash = 1;
    return true;
  }
  return false;
}
function keepSlanted(b) {
  // never let a ball run straight along the field: it could slide along a wall for ever
  const s = Math.hypot(b.vx, b.vz) || 1, min = 0.22;
  let ux = b.vx / s, uz = b.vz / s;
  if (Math.abs(ux) < min) { ux = Math.sign(ux || 1) * min; uz = Math.sign(uz) * Math.sqrt(1 - min * min); }
  if (Math.abs(uz) < min) { uz = Math.sign(uz || 1) * min; ux = Math.sign(ux) * Math.sqrt(1 - min * min); }
  b.vx = ux * b.speed; b.vz = uz * b.speed;
}
function moveBalls(dt) {
  const STEPS = 4, h = dt / STEPS, R = BALL_R;
  for (let s = 0; s < STEPS; s++) {
    for (const b of balls) {
      if (b.fizz) continue;
      b.x += b.vx * h; b.z += b.vz * h;
      let hitWall = false;
      if (b.x < -FW / 2 + R) hitWall = bounce(b, 1, 0, -FW / 2 + R - b.x) || hitWall;
      if (b.x > FW / 2 - R) hitWall = bounce(b, -1, 0, b.x - (FW / 2 - R)) || hitWall;
      if (b.z < -FH / 2 + R) hitWall = bounce(b, 0, 1, -FH / 2 + R - b.z) || hitWall;
      if (b.z > FH / 2 - R) hitWall = bounce(b, 0, -1, b.z - (FH / 2 - R)) || hitWall;
      for (const w of walls) {
        const qx = clamp(b.x, w.x0, w.x1), qz = clamp(b.z, w.z0, w.z1);
        const dx = b.x - qx, dz = b.z - qz, d = Math.hypot(dx, dz);
        if (d === 0) {
          const ex = [b.x - w.x0, w.x1 - b.x, b.z - w.z0, w.z1 - b.z], k = ex.indexOf(Math.min(...ex));
          hitWall = bounce(b, [-1, 1, 0, 0][k], [0, 0, -1, 1][k], ex[k] + R) || hitWall;
        } else if (d < R) hitWall = bounce(b, dx / d, dz / d, R - d) || hitWall;
      }
      if (hitWall) sfx.tick();
      for (const o of bubbles) {
        const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz) || 1e-6;
        if (d < o.r + R && bounce(b, dx / d, dz / d, o.r + R - d)) { o.jig = Math.max(o.jig, 0.05); sfx.boing(); }
      }
      // touching a bubble that's still being blown pops it (the spikes reach in a little)
      if (held && Math.hypot(b.x - held.x, b.z - held.z) < held.r + R * 0.85) pop(held);
      keepSlanted(b);
    }
    // the balls knock each other apart
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], c = balls[j];
      if (a.fizz || c.fizz) continue;
      const dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz);
      if (d >= 2 * R || d === 0) continue;
      const nx = dx / d, nz = dz / d, pen = (2 * R - d) / 2;
      a.x -= nx * pen; a.z -= nz * pen; c.x += nx * pen; c.z += nz * pen;
      const va = a.vx * nx + a.vz * nz, vc = c.vx * nx + c.vz * nz;
      if (va - vc > 0) {
        a.vx += (vc - va) * nx; a.vz += (vc - va) * nz; c.vx += (va - vc) * nx; c.vz += (va - vc) * nz;
        keepSlanted(a); keepSlanted(c); a.squash = c.squash = 1;
        sfx.clack();
      }
    }
  }
}

// ---------------------------------------------------------------- update
const axis = new THREE.Vector3(), dq = new THREE.Quaternion();
function update(dt) {
  G.t += dt; G.stateT += dt;

  // keyboard aiming
  if (kbMode) {
    let x = 0, z = 0;
    if (keys.has('arrowleft') || keys.has('a')) x -= 1;
    if (keys.has('arrowright') || keys.has('d')) x += 1;
    if (keys.has('arrowup') || keys.has('w')) z -= 1;
    if (keys.has('arrowdown') || keys.has('s')) z += 1;
    const L = Math.hypot(x, z);
    if (L) {
      cursor.x = clamp(cursor.x + x / L * 7 * dt, -FW / 2, FW / 2);
      cursor.z = clamp(cursor.z + z / L * 7 * dt, -FH / 2, FH / 2);
      if (held && ptr === null) { finger.x = cursor.x; finger.z = cursor.z; }
    } else if (held && ptr === null) { cursor.x = finger.x; cursor.z = finger.z; }
  }
  reticle.visible = kbMode && G.state === 'play' && !held;
  reticle.position.x = cursor.x; reticle.position.z = cursor.z;
  reticle.material.opacity = 0.55 + 0.3 * Math.sin(G.t * 6);

  // the bubble being blown
  if (held) {
    solveHeld(dt);
    placeBubble(held);
    setBlow(held.r);
  }
  moveBalls(dt);
  floatBubbles(dt);

  // the balls roll, squash on a bounce, and fizzle away when boxed in
  for (const b of [...balls]) {
    b.born = Math.min(1, b.born + dt * 2.5);
    const sp = Math.hypot(b.vx, b.vz);
    if (b.fizz) {
      b.fizz += dt;
      const k = b.fizz / 1.1;
      if (Math.random() < 0.7) glow.emit(b.x + rand(-0.2, 0.2), 0.4, b.z + rand(-0.2, 0.2), rand(-1.5, 1.5), rand(1, 3), rand(-1.5, 1.5), rand(0.2, 0.4), 0.16, 0.03, 1, rand(0.3, 0.6), 0.2, 0.9, 2, -6);
      if (Math.random() < 0.5) drops.emit(b.x, 0.5, b.z, rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3), rand(0.6, 1.1), 0.25, 0.7, 0.35, 0.33, 0.4, 0.5, 1, 0.5);
      b.mesh.material.emissive.setRGB(0.9 * (1 - k), 0.25 * (1 - k), 0.05);
      const s = Math.max(0.01, 1 - k * k);
      b.mesh.scale.set(s, s, s);
      b.mesh.position.set(b.x, BALL_R * s, b.z);
      b.mesh.rotateY(dt * 14 * k);
      b.shadow.scale.set(BALL_R * 2.3 * s, 1, BALL_R * 2.3 * s);
      if (k >= 1) {
        for (let i = 0; i < 14; i++) glow.emit(b.x, 0.3, b.z, rand(-3, 3), rand(1, 4), rand(-3, 3), rand(0.2, 0.5), 0.2, 0.04, 1, 0.5, 0.2, 1, 2, -8);
        removeBall(b);
      }
      continue;
    }
    if (sp > 0.01) {
      axis.set(b.vz, 0, -b.vx).normalize();
      dq.setFromAxisAngle(axis, sp * dt / (BALL_R * 0.8));
      b.mesh.quaternion.premultiply(dq);
    }
    b.squash = Math.max(0, b.squash - dt * 8);
    const s = b.born * (1 - 0.12 * b.squash);
    b.mesh.scale.set(s, s, s);
    b.mesh.position.set(b.x, BALL_R * s, b.z);
    b.shadow.position.set(b.x + SHX * BALL_R, 0.012, b.z + SHZ * BALL_R);
    b.shadow.scale.set(BALL_R * 2.3 * b.born, 1, BALL_R * 2.3 * b.born);
  }

  // the bubbles shimmer; a set one flashes and settles
  for (const b of held ? [...bubbles, held] : bubbles) {
    const u = b.mesh.material.uniforms;
    b.age += dt;
    u.uTime.value = G.t;
    b.flash = Math.max(0, b.flash - dt * 3);
    u.uFlash.value = b.flash;
    b.jig = Math.max(0, b.jig - dt * 0.12);
    u.uJig.value = b === held ? 0.03 + 0.02 * Math.sin(G.t * 9) : b.jig * (0.6 + 0.4 * Math.sin(b.age * 22));
    u.uAlpha.value = Math.min(1, b.age * 6);
  }

  glow.update(dt); drops.update(dt);

  // shake
  shakeAmt = Math.max(0, shakeAmt - dt * 1.5);
  camera.position.set(rand(-1, 1) * shakeAmt * 0.3, Math.cos(TILT) * CAM_D, Math.sin(TILT) * CAM_D + rand(-1, 1) * shakeAmt * 0.3);
  camera.updateMatrixWorld();

  // out of bubbles and short of the target
  if (G.state === 'play' && G.left <= 0 && !held && G.levelPts < G.target && G.stateT > 0.9) {
    banner('OUT OF BUBBLES', '', true);
    G.state = 'ending'; G.stateT = 0;
  }
  if (G.state === 'ending' && G.stateT > 1.8) { if (G.tries > 0) retryLevel(); else gameOver(); }
  if (G.state === 'clear' && G.stateT > 2.8) nextLevel();
  if (G.state === 'over' && G.stateT > 1.2) $('overtap').style.visibility = 'visible';
}

// ---------------------------------------------------------------- loop
let last = performance.now(), perfAcc = 0, perfN = 0, perfSlow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, raw);
  if (!G.paused) update(dt);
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
// the title screen shows level 1, its spike balls already bouncing
land = window.innerWidth > window.innerHeight;
if (land) { FW = LONG; FH = SHORT; }
startLevel(newLevel(1));
resize();
showTitle();
setMuted(muted);
requestAnimationFrame(frame);
window.__swell = { G, balls: () => balls, bubbles: () => bubbles, held: () => held, walls: () => walls, tryBlow, release, finger, camera, floorAt, checkTrapped, startLevel, genLevel, newLevel, clearance };
