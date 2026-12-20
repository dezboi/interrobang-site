// BLASTWAY — a one-thumb 3D arcade game for phones, upright or sideways.
// You look down on a maze of hallways. Drop bombs: each one sends a wave of fire down the hallway it sits in
// (both ways, and across the crossing if it sits at an intersection). Creatures roam the hallways after you.
// Catch every creature in a blast without being caught in one yourself.
// three.js for the 3D; every model, the hallways and the sound are made in code.
import * as THREE from './lib/three.module.min.js';

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const randi = n => (Math.random() * n) | 0;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
function hash(i, j) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = randi(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// the browser's storage may be missing or blocked (private mode, embedded viewers): carry on without it
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- the hallways
// The level is a grid of crossings (intersections), COLS across and ROWS down when the screen is upright,
// joined by hallways. Positions are kept in grid units ("cells"): u across, v down, with a crossing at every
// whole number. Anything that walks is always on a hallway, so one of u and v is a whole number.
// When the screen is turned sideways the whole field is turned with it: the logic never changes.
const COLS = 4, ROWS = 6;
const S = 2.4, HALL = 1.5, GAP = S - HALL, BORD = 0.5, WH = 0.8;   // crossing spacing, hall width, wall gap, rim, wall height
const FW = (COLS - 1) * S + HALL + 2 * BORD, FH = (ROWS - 1) * S + HALL + 2 * BORD;
const toX = u => (u - (COLS - 1) / 2) * S, toZ = v => (v - (ROWS - 1) / 2) * S;
const EPS = 1e-5;
const isWhole = a => Math.abs(a - Math.round(a)) < EPS;
const isNode = e => isWhole(e.u) && isWhole(e.v);

let M = null;   // the current level's hallways: M.h[r][c] joins crossing (c,r) to (c+1,r); M.v[r][c] joins (c,r) to (c,r+1)
function hasEdge(c, r, ax, sg) {
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return false;
  if (ax === 'h') return sg > 0 ? c < COLS - 1 && M.h[r][c] : c > 0 && M.h[r][c - 1];
  return sg > 0 ? r < ROWS - 1 && M.v[r][c] : r > 0 && M.v[r - 1][c];
}
// a maze that always joins every crossing, with loops added so that there is somewhere to run to
function genMaze() {
  const h = [], v = [];
  for (let r = 0; r < ROWS; r++) h.push(new Array(COLS - 1).fill(false));
  for (let r = 0; r < ROWS - 1; r++) v.push(new Array(COLS).fill(false));
  const seen = new Set(), key = (c, r) => r * COLS + c;
  const stack = [[randi(COLS), randi(ROWS)]];
  seen.add(key(stack[0][0], stack[0][1]));
  while (stack.length) {
    const [c, r] = stack[stack.length - 1];
    const nb = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]).filter(([dc, dr]) => {
      const nc = c + dc, nr = r + dr;
      return nc >= 0 && nr >= 0 && nc < COLS && nr < ROWS && !seen.has(key(nc, nr));
    });
    if (!nb.length) { stack.pop(); continue; }
    const [dc, dr] = nb[0], nc = c + dc, nr = r + dr;
    if (dr === 0) h[r][Math.min(c, nc)] = true; else v[Math.min(r, nr)][c] = true;
    seen.add(key(nc, nr)); stack.push([nc, nr]);
  }
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++) if (!h[r][c] && Math.random() < 0.45) h[r][c] = true;
  for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++) if (!v[r][c] && Math.random() < 0.45) v[r][c] = true;
  return { h, v };
}
const DIRS = [['h', 1], ['h', -1], ['v', 1], ['v', -1]];
// how many hallway steps every crossing is from (c0, r0); -1 if unreachable. A hallway with a bomb in it is shut.
function bfs(c0, r0, respectBombs) {
  const dist = new Int16Array(COLS * ROWS).fill(-1), q = [r0 * COLS + c0];
  dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h] % COLS, r = (q[h] / COLS) | 0;
    for (const [ax, sg] of DIRS) {
      if (!hasEdge(c, r, ax, sg)) continue;
      const nc = ax === 'h' ? c + sg : c, nr = ax === 'v' ? r + sg : r, n = nr * COLS + nc;
      if (dist[n] >= 0) continue;
      if (respectBombs && edgeShut(c, r, nc, nr)) continue;
      dist[n] = dist[q[h]] + 1; q.push(n);
    }
  }
  return dist;
}
// is there a bomb anywhere on the hallway between two neighbouring crossings (ends included)?
function edgeShut(c0, r0, c1, r1) {
  for (const b of bombs) {
    if (b.u >= Math.min(c0, c1) - EPS && b.u <= Math.max(c0, c1) + EPS && b.v >= Math.min(r0, r1) - EPS && b.v <= Math.max(r0, r1) + EPS) return true;
  }
  return false;
}

// a level: the hallways, where you start, and where each creature starts (far from you)
const START = { c: 1, r: ROWS - 1 };
function genLevel(n) {
  M = genMaze();
  const d = bfs(START.c, START.r, false);
  const nodes = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (d[r * COLS + c] > 0) nodes.push({ c, r, d: d[r * COLS + c] });
  shuffle(nodes);
  nodes.sort((a, b) => (b.d >= 4) - (a.d >= 4) || (b.d >= 4 && a.d >= 4 ? 0 : b.d - a.d));
  const count = Math.min(2 + n, 9);
  return { n, maze: M, creatures: nodes.slice(0, count).map(({ c, r }) => ({ c, r })), speed: Math.min(0.85 + (n - 1) * 0.07, 1.8), wander: Math.max(0.08, 0.45 - (n - 1) * 0.05) };
}

// ---------------------------------------------------------------- game numbers
const PSPEED = 2.5;          // your walking pace, in cells a second
const FUSE = 2.4;            // seconds from dropping a bomb to the blast
const REACH = 1.4;           // how far a blast runs down a hallway, in cells (a crossing is one cell on)
const REACH_UP = 1.6;        // extra reach while FIRE lasts
const FIRE_TIME = 12, REMOTE_TIME = 14;
const MAX_BOMBS = 2;
const BR = 0.22;             // a bomb fills a little of the hallway: nothing can walk into it
const FRONT = 11;            // how fast the wave of fire runs, in cells a second
const FLAME_LIFE = 0.8;      // seconds a blast lasts
const CATCH = 0.42;          // a creature this close to you has caught you

// ---------------------------------------------------------------- renderer, camera, view
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060e);
const camera = new THREE.PerspectiveCamera(32, 1, 1, 200);
// The camera looks down on the field from the south, tipped so the walls and models show their sides. It drifts
// a little with you; the view is corrected so the field stays put on screen and only the depth shifts.
const TILT = 0.55, CAM_D = 38;
const camBase = new THREE.Vector3(0, Math.cos(TILT) * CAM_D, Math.sin(TILT) * CAM_D);
camera.position.copy(camBase);
camera.lookAt(0, 0, 0);
let pr = Math.min(window.devicePixelRatio || 1, 2), land = false;
const P0 = new THREE.Matrix4(), fitM = new THREE.Matrix4();
const fit = { s: 1, tx: 0, ty: 0 };
const shakeOff = { x: 0, y: 0 };
const field = new THREE.Group();   // everything on the field turns with it when the screen does
scene.add(field);
function updateProjection() {
  const cdx = camera.position.x - camBase.x;
  const tx = fit.tx + fit.s * P0.elements[0] * cdx / CAM_D + shakeOff.x;
  fitM.set(fit.s, 0, 0, tx, 0, fit.s, 0, fit.ty + shakeOff.y, 0, 0, 1, 0, 0, 0, 0, 1);
  camera.projectionMatrix.multiplyMatrices(fitM, P0);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  land = w > h;
  field.rotation.y = land ? Math.PI / 2 : 0;
  field.updateMatrixWorld(true);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.position.copy(camBase);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  P0.copy(camera.projectionMatrix);
  // where the field's outer corners land on screen, then scale and slide them into the space under the HUD
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  for (const x of [-FW / 2, FW / 2]) for (const z of [-FH / 2, FH / 2]) for (const y of [0, WH + 0.2]) {
    v.set(x, y, z).applyMatrix4(field.matrixWorld).project(camera);
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  const safeTop = $('safeprobe').getBoundingClientRect().height || 0;
  const top = 1 - 2 * (safeTop + 84) / h, bot = -1 + 2 * Math.max(12, h * 0.05) / h, mx = 0.03;
  const s = Math.min((2 - 2 * mx) / (x1 - x0), (top - bot) / (y1 - y0));
  fit.s = s; fit.tx = -s * (x0 + x1) / 2; fit.ty = (top + bot) / 2 - s * (y0 + y1) / 2;
  updateProjection();
  for (const p of particleSystems) p.mat.uniforms.uScale.value = h * pr * 0.5 * camera.projectionMatrix.elements[5];
}
// the field's x and z (turned if the screen is) as a point on the screen, in pixels
const _v = new THREE.Vector3();
function toScreen(x, y, z) {
  _v.set(x, y, z).applyMatrix4(field.matrixWorld).project(camera);
  return { x: (_v.x * 0.5 + 0.5) * window.innerWidth, y: (-_v.y * 0.5 + 0.5) * window.innerHeight };
}

// ---------------------------------------------------------------- lights
scene.add(new THREE.AmbientLight(0x4a5a8a, 0.42));
scene.add(new THREE.HemisphereLight(0x8aa0d0, 0x20141a, 0.4));
const keyLight = new THREE.DirectionalLight(0xc8d4ff, 0.75);
keyLight.position.set(-5, 12, 7);
scene.add(keyLight);
// A fixed pool of point lights handed out each frame to the brightest things: the wave of fire, bombs, the
// creatures' eyes. The bevelled edges of the walls and the faces of the models catch them.
const LIGHTS = 8;
const lightPool = [];
for (let i = 0; i < LIGHTS; i++) {
  const L = new THREE.PointLight(0xffffff, 0, 7, 2);
  field.add(L); lightPool.push(L);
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
    field.add(this.points);
    particleSystems.push(this);
  }
  // gravity pulls along y (up is +y)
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
      if (d[o + 1] < 0.03) { d[o + 1] = 0.03; d[o + 4] *= -0.3; }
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
const glow = new Particles(2400, true);
const smoke = new Particles(500, false);

// light flashes
const flashes = [];
const flash = (x, z, color, i0, dist, dur, y = 0.9) => flashes.push({ x, y, z, color, i0, dist, dur, t: 0 });
function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t += dt;
    if (f.t >= f.dur) { flashes.splice(i, 1); continue; }
    const k = 1 - f.t / f.dur;
    reqLight(f.x, f.y, f.z, f.color, f.i0 * k * k * (0.85 + Math.random() * 0.3), f.dist);
  }
}

// debris: little faceted chunks that tumble, bounce once and shrink away
const debrisGeo = new THREE.TetrahedronGeometry(1);
const chunkGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
const flatMat = hex => {
  if (!matCache.has(hex)) matCache.set(hex, new THREE.MeshPhongMaterial({ color: hex, flatShading: true, shininess: 70, specular: 0x8899aa }));
  return matCache.get(hex);
};
const debris = [];
const DEBRIS_MAX = 120;
function spawnDebris(x, y, z, color, size, speed, box) {
  if (debris.length >= DEBRIS_MAX) { const d = debris.shift(); field.remove(d.m); }
  const m = new THREE.Mesh(box ? chunkGeo : debrisGeo, flatMat(color));
  const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * speed;
  const d = { m, x, y, z, vx: Math.cos(a) * s, vy: rand(0.4, 1.2) * speed, vz: Math.sin(a) * s,
    rx: rand(-12, 12), ry: rand(-12, 12), size, life: rand(0.9, 1.6), bounced: false };
  m.scale.setScalar(size); m.position.set(x, y, z);
  field.add(m); debris.push(d);
}
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    if (d.life <= 0) { field.remove(d.m); debris.splice(i, 1); continue; }
    d.vy -= 18 * dt;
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

const tmpC = new THREE.Color();
function burst(x, y, z, color, n, speed, size = 0.3) {
  const c = tmpC.set(color);
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * speed;
    glow.emit(x, y, z, Math.cos(a) * s, rand(0.2, 1.2) * speed * 0.6, Math.sin(a) * s, rand(0.3, 0.75), size, size * 0.25, c.r, c.g, c.b, 1, 2.5, -6);
  }
  glow.emit(x, y, z, 0, 0, 0, 0.22, size * 6, size * 10, c.r * 0.5 + 0.5, c.g * 0.5 + 0.5, c.b * 0.5 + 0.5, 1, 0, 0);
}
function smokePuff(x, y, z, n, s = 0.8) {
  for (let i = 0; i < n; i++)
    smoke.emit(x + rand(-0.3, 0.3), y + rand(-0.1, 0.2), z + rand(-0.3, 0.3), rand(-0.5, 0.5), rand(0.4, 1.3), rand(-0.5, 0.5), rand(0.6, 1.1), s * 0.6, s * 1.6, 0.16, 0.15, 0.2, 0.5, 1.5, 0.4);
}

// ---------------------------------------------------------------- materials
const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const phong = (color, opts = {}) => new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 70, specular: 0x9aa8c0, ...opts });

// a soft round shadow under people, creatures and bombs
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function blobShadow(size) {
  const m = new THREE.Mesh(shadowGeo, shadowMat);
  m.scale.set(size, 1, size); m.position.y = 0.02; m.renderOrder = 1;
  return m;
}
const haloTex = (() => {
  const Z = 64, c = document.createElement('canvas'); c.width = c.height = Z;
  const g = c.getContext('2d'), img = g.createImageData(Z, Z);
  for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) {
    const u = Math.abs((i + 0.5) / Z * 2 - 1), v = Math.abs((j + 0.5) / Z * 2 - 1);
    const a = Math.pow(clamp((1 - Math.max(u, v)) * 3, 0, 1), 1.6);
    const o = (j * Z + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
})();
const dispose = o => o.traverse(c => { if (c.geometry && !c.userData.sharedGeo) c.geometry.dispose(); });

// ---------------------------------------------------------------- the floor and the space around it
{
  // steel deck plates with seams and rivets
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2a3242'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 38 + hash(i, j) * 10;
    g.fillStyle = `rgb(${v - 4},${v + 2},${v + 16})`;
    g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
  }
  g.strokeStyle = '#141a24'; g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  g.fillStyle = '#56627a';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const [dx, dy] of [[8, 8], [56, 8], [8, 56], [56, 56]]) { g.beginPath(); g.arc(i * 64 + dx, j * 64 + dy, 2, 0, 7); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(FW / 3, FH / 3);
  tex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ map: tex, shininess: 45, specular: 0x4a5670 }));
  floor.renderOrder = -2;
  field.add(floor);
  // outside the field: a dark pit with a faint grid
  const g2 = document.createElement('canvas'); g2.width = g2.height = 64;
  const x = g2.getContext('2d');
  x.fillStyle = '#05070d'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#0b111d'; x.lineWidth = 2; x.strokeRect(0, 0, 64, 64);
  const t2 = new THREE.CanvasTexture(g2); t2.colorSpace = THREE.SRGBColorSpace; t2.wrapS = t2.wrapT = THREE.RepeatWrapping; t2.repeat.set(40, 40);
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t2 }));
  pit.position.y = -2.5; pit.renderOrder = -3;
  scene.add(pit);
}

// ---------------------------------------------------------------- walls
// Walls are bevelled blocks of dark metal: the bevels catch the light of every blast. A thin glowing strip runs
// along the top of each.
const wallMat = new THREE.MeshPhongMaterial({ color: 0x3e4a64, specular: 0xc8d8f8, shininess: 100, flatShading: true });
const stripMat = additive(0x6a8cff, 0.4);
const wallGeos = new Map();
function wallGeo(w, d) {
  const key = w.toFixed(3) + 'x' + d.toFixed(3);
  if (!wallGeos.has(key)) {
    const b = 0.07, hw = w / 2 - b, hd = d / 2 - b;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hd); shape.lineTo(hw, -hd); shape.lineTo(hw, hd); shape.lineTo(-hw, hd); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: WH - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
    geo.rotateX(-Math.PI / 2); geo.translate(0, b, 0);
    const strip = new THREE.BoxGeometry(Math.max(0.05, w - 0.36), 0.03, Math.max(0.05, d - 0.36)).translate(0, WH + 0.012, 0);
    wallGeos.set(key, { geo, strip });
  }
  return wallGeos.get(key);
}
function wallBlock(x0, x1, z0, z1) {
  const g = new THREE.Group(), { geo, strip } = wallGeo(x1 - x0, z1 - z0);
  g.add(new THREE.Mesh(geo, wallMat));
  g.add(new THREE.Mesh(strip, stripMat));
  g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  g.traverse(c => { if (c.isMesh) c.userData.sharedGeo = true; });
  return g;
}
const wallGroup = new THREE.Group(); field.add(wallGroup);
// the rim, the pillars between the crossings, and a block wherever a hallway is missing
function buildWalls() {
  wallGroup.clear();
  const x0 = -FW / 2, x1 = FW / 2, z0 = -FH / 2, z1 = FH / 2;
  const add = (a, b, c, d) => wallGroup.add(wallBlock(a, b, c, d));
  add(x0, x1, z0, z0 + BORD); add(x0, x1, z1 - BORD, z1);
  add(x0, x0 + BORD, z0 + BORD, z1 - BORD); add(x1 - BORD, x1, z0 + BORD, z1 - BORD);
  const h2 = HALL / 2;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cx = toX(c), cz = toZ(r);
    if (c < COLS - 1 && r < ROWS - 1) add(cx + h2, cx + h2 + GAP, cz + h2, cz + h2 + GAP);    // pillar
    if (c < COLS - 1 && !M.h[r][c]) add(cx + h2, cx + h2 + GAP, cz - h2, cz + h2);             // missing hallway across
    if (r < ROWS - 1 && !M.v[r][c]) add(cx - h2, cx + h2, cz + h2, cz + h2 + GAP);             // missing hallway down
  }
}

// ---------------------------------------------------------------- the player
// A person in a light armoured suit and a helmet with a cyan visor, with a pack of bombs on their back. Faces
// north at rest (-z). Built from jointed parts so the legs and arms swing as they walk.
function buildPlayer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const suit = phong(0x34405a, { shininess: 40 }), plate = phong(0xc4cede), dark = phong(0x22283a, { shininess: 30 });
  const accent = phong(0xffa030, { emissive: 0x6a3000 });
  const visor = new THREE.MeshPhongMaterial({ color: 0x0a2a40, emissive: 0x1890c0, specular: 0xffffff, shininess: 120, flatShading: true });
  const hips = new THREE.Group(); hips.position.y = 0.62; body.add(hips);
  hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.2), dark));
  const legs = [];
  for (const s of [-1, 1]) {
    const thigh = new THREE.Group(); thigh.position.set(s * 0.1, -0.04, 0); hips.add(thigh);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.3, 0.15), suit); t.position.y = -0.15; thigh.add(t);
    const knee = new THREE.Group(); knee.position.y = -0.3; thigh.add(knee);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.27, 0.13), plate); sh.position.y = -0.13; knee.add(sh);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.24), dark); boot.position.set(0, -0.27, -0.04); knee.add(boot);
    legs.push({ thigh, knee });
  }
  const torso = new THREE.Group(); torso.position.y = 0.66; body.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.22), plate); chest.position.y = 0.2; torso.add(chest);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.18), suit); belly.position.y = 0.02; torso.add(belly);
  const light = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.02), accent); light.position.set(0, 0.25, -0.12); torso.add(light);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.14), dark); pack.position.set(0, 0.2, 0.17); torso.add(pack);
  for (const s of [-1, 1]) {   // two little bombs strapped to the pack
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), accent); b.position.set(s * 0.08, 0.1, 0.26); torso.add(b);
  }
  const head = new THREE.Group(); head.position.y = 0.5; torso.add(head);
  const helm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), plate); helm.scale.set(1, 1.08, 1.05); head.add(helm);
  const v = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.06), visor); v.position.set(0, 0.01, -0.13); head.add(v);
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.25, 0.33, 0); torso.add(sh);
    const up = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.11), suit); up.position.y = -0.11; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.22; sh.add(el);
    const fo = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.1), plate); fo.position.y = -0.1; el.add(fo);
    arms.push({ sh, el, s });
  }
  body.scale.setScalar(1.35);
  g.userData = { body, hips, torso, head, legs, arms };
  return g;
}

// ---------------------------------------------------------------- the creatures
// Six-legged crawlers with a green shell, a spiked back and two glowing eyes. They skitter along the hallways.
const cMat = {
  shell: phong(0x58c04a, { shininess: 80, specular: 0xd0ffc0 }), dark: phong(0x1f3a2a, { shininess: 40 }),
  belly: phong(0xb6d86a), eye: new THREE.MeshBasicMaterial({ color: 0xffd23a }), halo: additive(0xffc020, 0.45),
};
const cGeo = {
  abdomen: new THREE.IcosahedronGeometry(0.34, 1), head: new THREE.IcosahedronGeometry(0.2, 1), eye: new THREE.SphereGeometry(0.06, 8, 6),
  eyeHalo: new THREE.SphereGeometry(0.13, 8, 6), spike: new THREE.ConeGeometry(0.06, 0.2, 5), mand: new THREE.ConeGeometry(0.035, 0.18, 4).rotateX(-Math.PI / 2),
  upper: new THREE.CylinderGeometry(0.035, 0.03, 0.34, 5).rotateZ(Math.PI / 2).translate(0.17, 0, 0), lower: new THREE.CylinderGeometry(0.03, 0.018, 0.36, 5).translate(0, -0.18, 0),
};
function buildCreature() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const ab = new THREE.Mesh(cGeo.abdomen, cMat.shell); ab.scale.set(1, 0.78, 1.25); ab.position.set(0, 0.36, 0.1); body.add(ab);
  for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(cGeo.spike, cMat.dark); sp.position.set(0, 0.64 - i * 0.03, -0.1 + i * 0.22); sp.rotation.x = 0.25 * (i - 1); body.add(sp); }
  const head = new THREE.Group(); head.position.set(0, 0.34, -0.4); body.add(head);
  const hm = new THREE.Mesh(cGeo.head, cMat.shell); hm.scale.set(1, 0.85, 0.9); head.add(hm);
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(cGeo.eye, cMat.eye); e.position.set(s * 0.1, 0.06, -0.15); head.add(e);
    const h = new THREE.Mesh(cGeo.eyeHalo, cMat.halo); h.position.copy(e.position); head.add(h);
    const m = new THREE.Mesh(cGeo.mand, cMat.dark); m.position.set(s * 0.07, -0.08, -0.2); m.rotation.y = s * 0.3; head.add(m);
    eyes.push(h);
  }
  const legs = [];
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(s * 0.26, 0.34, -0.12 + i * 0.24); piv.scale.x = s; body.add(piv);
    const up = new THREE.Mesh(cGeo.upper, cMat.dark); piv.add(up);
    const knee = new THREE.Group(); knee.position.x = 0.34; piv.add(knee);
    knee.add(new THREE.Mesh(cGeo.lower, cMat.dark));
    legs.push({ piv, knee, ph: (i + (s > 0 ? 0 : 1)) % 2 * Math.PI, i });
  }
  g.add(blobShadow(1.1));
  g.traverse(c => { if (c.isMesh) c.userData.sharedGeo = true; });
  body.scale.setScalar(1.3);
  g.userData = { body, head, legs, eyes };
  return g;
}

// ---------------------------------------------------------------- bombs
const bombGeo = { ball: new THREE.SphereGeometry(0.3, 14, 10), cap: new THREE.CylinderGeometry(0.09, 0.11, 0.1, 8), band: new THREE.TorusGeometry(0.3, 0.035, 5, 16), spark: new THREE.SphereGeometry(0.1, 8, 6), led: new THREE.SphereGeometry(0.06, 8, 6) };
const bombMat = { ball: phong(0x161a26, { shininess: 130, specular: 0xffffff }), cap: phong(0x6a7488), fuseBand: phong(0xffa030, { emissive: 0x6a3000 }), remoteBand: phong(0x30c8ff, { emissive: 0x0a4a60 }) };
function buildBomb(remote) {
  const g = new THREE.Group(), body = new THREE.Group(); body.position.y = 0.3; g.add(body);
  body.add(new THREE.Mesh(bombGeo.ball, bombMat.ball));
  const cap = new THREE.Mesh(bombGeo.cap, bombMat.cap); cap.position.y = 0.3; body.add(cap);
  const band = new THREE.Mesh(bombGeo.band, remote ? bombMat.remoteBand : bombMat.fuseBand); band.rotation.x = Math.PI / 2; body.add(band);
  const tip = new THREE.Mesh(remote ? bombGeo.led : bombGeo.spark, additive(remote ? 0x40d8ff : 0xffb040, 1));
  tip.position.set(0.05, 0.42, 0); body.add(tip);
  if (remote) { const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 4), bombMat.cap); ant.position.set(0.05, 0.4, 0); body.add(ant); tip.position.y = 0.53; }
  g.add(blobShadow(0.9));
  g.traverse(c => { if (c.isMesh) c.userData.sharedGeo = true; });
  g.userData = { body, tip, band };
  return g;
}

// ---------------------------------------------------------------- power-ups
const POWER = {
  fire: { color: 0xff7a2a, label: 'FIRE · LONGER BLASTS' },
  remote: { color: 0x40d8ff, label: 'REMOTE · TAP TO DETONATE' },
};
function buildPowerup(type) {
  const P = POWER[type], g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const mat = phong(P.color, { emissive: new THREE.Color(P.color).multiplyScalar(0.4) });
  if (type === 'fire') {          // a flame: a tall teardrop on a ring
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 6), mat); f.position.y = 0.04; spin.add(f);
    const f2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), phong(0xffd060, { emissive: 0x805010 })); f2.position.y = -0.1; spin.add(f2);
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 4, 14).rotateX(Math.PI / 2), mat));
  } else {                        // a remote: a little box with an aerial and a button
    spin.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.46, 0.12), mat));
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 4), phong(0xc4cede)); ant.position.set(0.09, 0.35, 0); spin.add(ant);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 8).rotateX(Math.PI / 2), phong(0xff3a50, { emissive: 0x801020 })); btn.position.set(0, 0.04, 0.08); spin.add(btn);
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 4, 14).rotateX(Math.PI / 2), mat));
  }
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 8), additive(P.color, 0.18));
  g.add(halo);
  g.add(blobShadow(0.9));
  g.userData = { spin, halo };
  return g;
}

// ---------------------------------------------------------------- audio (synthesized)
let actx = null, master = null, noiseBuf = null, muted = store.get('blastway.mute') === '1';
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
const sfx = {
  drop: () => { tone('sine', 220, 90, 0.12, 0.22); noise(0.06, 0.08, 'lowpass', 1200, 300); },
  dropRemote: () => { tone('sine', 220, 90, 0.12, 0.22); tone('square', 1500, 1500, 0.05, 0.04, 0.08); tone('square', 2000, 2000, 0.05, 0.04, 0.16); },
  tick: k => tone('square', 900 + k * 500, 900 + k * 500, 0.035, 0.03),
  beep: () => tone('square', 1400, 1400, 0.04, 0.03),
  click: () => { tone('square', 2400, 800, 0.06, 0.07); },
  boom: () => { noise(1.0, 0.42, 'lowpass', 3000, 60); tone('sine', 150, 28, 0.8, 0.42); tone('sawtooth', 320, 40, 0.5, 0.06); },
  whoosh: () => noise(0.5, 0.2, 'bandpass', 500, 2600, 1.5),
  kill: () => { noise(0.3, 0.2, 'bandpass', 2200, 300, 2); tone('square', 520, 90, 0.28, 0.07); tone('sawtooth', 200, 60, 0.3, 0.05); },
  squeal: () => { tone('sawtooth', 900, 420, 0.25, 0.04); },
  die: () => { noise(0.9, 0.3, 'lowpass', 2400, 80); tone('sawtooth', 330, 50, 0.9, 0.12); tone('square', 220, 40, 0.7, 0.06); },
  deny: () => tone('square', 140, 110, 0.14, 0.07),
  power: () => { [0, 0.06, 0.12, 0.18].forEach((w, i) => tone('square', [660, 880, 1100, 1320][i], [660, 880, 1100, 1320][i], 0.08, 0.045, w)); },
  appear: () => tone('triangle', 700, 1400, 0.2, 0.05),
  clear: () => { [0, 0.1, 0.2, 0.34, 0.5].forEach((w, i) => tone('square', [523, 659, 784, 1047, 1319][i], [523, 659, 784, 1047, 1319][i], 0.16, 0.05, w)); },
  start: () => { [0, 0.09, 0.18].forEach((w, i) => tone('triangle', [392, 523, 659][i], [392, 523, 659][i], 0.16, 0.08, w)); },
  step: n => noise(0.05, 0.03, 'bandpass', n % 2 ? 700 : 560, 300, 3),
  skitter: () => noise(0.05, 0.02, 'highpass', 3500, 2500, 1),
  expire: () => tone('triangle', 800, 300, 0.2, 0.05),
};
function setMuted(m) {
  muted = m; store.set('blastway.mute', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
  $('mute').style.opacity = m ? 0.4 : 1;
}

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', paused: false, t: 0, stateT: 0, score: 0, level: 1, lives: 3,
  best: +(store.get('blastway.best') || 0),
  fireT: 0, remoteT: 0, wake: 0, shake: 0, def: null, combo: 0, comboT: 0, powT: 0, demoT: 1.5, stepN: 0, skT: 0,
};
const player = { u: START.c, v: START.r, fax: 'v', fsg: -1, yaw: 0, alive: true, group: buildPlayer(), shadow: blobShadow(1.1), walk: 0, run: 0, yawRate: 0 };
field.add(player.group); field.add(player.shadow);
let creatures = [], bombs = [], explosions = [], powerups = [], navDist = null, navT = 0;

const yawOf = (ax, sg) => ax === 'h' ? -sg * Math.PI / 2 : (sg > 0 ? Math.PI : 0);

function clearActors() {
  for (const c of creatures) { field.remove(c.m); dispose(c.m); }
  for (const b of bombs) field.remove(b.m);
  for (const e of explosions) { field.remove(e.group); dispose(e.group); }
  for (const p of powerups) field.remove(p.m);
  creatures = []; bombs = []; explosions = []; powerups = [];
  glow.clear(); smoke.clear();
  for (const d of debris) field.remove(d.m);
  debris.length = 0; flashes.length = 0;
}

// put a level in play: hallways, creatures, and the player at the start
function startLevel(def) {
  clearActors();
  G.def = def; M = def.maze;
  buildWalls();
  for (const p of def.creatures) {
    const m = buildCreature();
    const c = { u: p.c, v: p.r, ax: null, sg: 1, m, speed: def.speed * rand(0.9, 1.1), wander: def.wander, phase: rand(0, 6), yaw: rand(0, 6), run: 0, id: creatures.length };
    m.position.set(toX(c.u), 0, toZ(c.v));
    field.add(m); creatures.push(c);
  }
  G.fireT = 0; G.remoteT = 0; G.wake = 0; G.combo = 0; G.comboT = 0; G.powT = 4; G.cleared = false;
  player.u = START.c; player.v = START.r; player.fax = 'v'; player.fsg = -1; player.yaw = 0; player.alive = true; player.run = 0;
  player.group.visible = true; player.shadow.visible = true;
  navDist = null; navT = 0;
  spawnPower();
  drawChips();
}

function startGame() {
  initAudio();
  G.score = 0; G.level = 1; G.lives = 3;
  startLevel(G.def && G.state === 'title' ? G.def : genLevel(1));
  G.state = 'play'; G.stateT = 0;
  $('titlescreen').classList.add('hidden'); $('overscreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  banner('LEVEL 1', `${creatures.length} CREATURES`);
  sfx.start();
  drawLives();
}
function banner(text, small, red) {
  const el = $('banner');
  el.innerHTML = text + (small ? `<small>${small}</small>` : '');
  el.classList.toggle('red', !!red);
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function drawLives() {
  const svg = '<svg viewBox="0 0 16 16"><circle cx="8" cy="3" r="2.2" fill="#c4cede"/><rect x="6.6" y="2.4" width="2.8" height="1" fill="#40d0ff"/><path d="M5 6 H11 L10.5 10 H9.5 L10 15 H8.6 L8 11 L7.4 15 H6 L6.5 10 H5.5 Z" fill="#c4cede"/></svg>';
  $('lives').innerHTML = svg.repeat(Math.max(0, G.lives - 1));
}
function drawBombs() {
  const free = MAX_BOMBS - bombs.length;
  let s = '';
  for (let i = 0; i < MAX_BOMBS; i++) s += `<i class="${i < free ? '' : 'used'}"></i>`;
  if ($('bombs').dataset.s !== s) { $('bombs').dataset.s = s; $('bombs').innerHTML = s; }
}
function drawChips() {
  for (const [id, t, max] of [['fire', G.fireT, FIRE_TIME], ['remote', G.remoteT, REMOTE_TIME]]) {
    const el = $('c' + id), on = t > 0;
    el.classList.toggle('hidden', !on);
    if (on) { el.style.setProperty('--p', (t / max * 100).toFixed(0) + '%'); el.classList.toggle('low', t < 3); }
  }
}
function gameOver() {
  G.state = 'over'; G.stateT = 0;
  const score = G.score, isBest = score > G.best;
  if (isBest) { G.best = score; store.set('blastway.best', String(score)); }
  $('finalscore').textContent = score.toLocaleString();
  $('newbest').classList.toggle('hidden', !isBest);
  $('overinfo').textContent = `LEVEL ${G.level} · BEST ${G.best.toLocaleString()}`;
  $('overtap').style.visibility = 'hidden';
  $('overscreen').classList.remove('hidden');
  $('hud').classList.add('hidden');
}
function showTitle() { $('titlebest').textContent = G.best ? `BEST ${G.best.toLocaleString()}` : ''; }
const fade = on => $('fade').classList.toggle('on', on);
function popup(text, x, y, z, color) {
  const p = toScreen(x, y, z), el = document.createElement('div');
  el.className = 'pop'; el.textContent = text; el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  if (color) el.style.color = color;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

// ---------------------------------------------------------------- input
// Touch anywhere and push: a stick appears under your thumb and you walk the way you push it, along the
// hallways. A quick tap, or a tap from a second finger, drops a bomb (or, with the REMOTE, sets it off).
const keys = new Set();
let stick = null;
const taps = new Map();
const STICK_R = 46;
function isUI(e) { return e.target.closest && e.target.closest('button, a'); }
window.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  initAudio();
  if (stick) { taps.set(e.pointerId, performance.now()); return; }
  stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0, t: performance.now(), moved: 0 };
  if (G.state === 'play') showStick();
});
window.addEventListener('pointermove', e => {
  if (!stick || e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const L = Math.hypot(dx, dy);
  stick.moved = Math.max(stick.moved, L);
  if (L > STICK_R) { stick.ox += dx * (1 - STICK_R / L); stick.oy += dy * (1 - STICK_R / L); dx *= STICK_R / L; dy *= STICK_R / L; }
  stick.dx = dx; stick.dy = dy;
  if (!$('stick').classList.contains('hidden')) showStick();
});
function endStick(e) {
  if (taps.has(e.pointerId)) { const t0 = taps.get(e.pointerId); taps.delete(e.pointerId); if (performance.now() - t0 < 320) tap(); return; }
  if (!stick || e.pointerId !== stick.id) return;
  const quick = stick.moved < 14 && performance.now() - stick.t < 320;
  stick = null;
  $('stick').classList.add('hidden');
  if (quick) tap();
}
window.addEventListener('pointerup', endStick);
window.addEventListener('pointercancel', e => {
  taps.delete(e.pointerId);
  if (stick && e.pointerId === stick.id) { stick = null; $('stick').classList.add('hidden'); }
});
function showStick() {
  const el = $('stick');
  el.classList.remove('hidden');
  el.style.left = stick.ox + 'px'; el.style.top = stick.oy + 'px';
  $('knob').style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
}
function tap() {
  if (G.paused) { setPaused(false); return; }
  if (G.state === 'title') startGame();
  else if (G.state === 'over' && G.stateT > 1.2) { G.def = null; startGame(); }
  else if (G.state === 'play') dropBomb();
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if ((k === ' ' || k === 'enter' || k === 'x' || k === 'z') && !e.repeat) tap();
  if (k === 'p' || k === 'escape') { if (G.state !== 'title' && G.state !== 'over') setPaused(!G.paused); }
  if (k === 'm') setMuted(!muted);
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
$('mute').addEventListener('click', () => { initAudio(); setMuted(!muted); });
$('pause').addEventListener('click', () => setPaused(!G.paused));
function setPaused(p) {
  if (p && (G.state === 'title' || G.state === 'over')) return;
  G.paused = p;
  $('pausescreen').classList.toggle('hidden', !p);
  if (p) { stick = null; taps.clear(); $('stick').classList.add('hidden'); }
  if (actx) p ? actx.suspend() : actx.resume();
}
// a phone keeps a hidden page's sound playing: go silent on every screen while hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { setPaused(true); if (actx) actx.suspend(); }
  else if (actx && !G.paused) actx.resume();
});
window.addEventListener('pagehide', () => { if (actx) actx.suspend(); });

// what the player is pushing, as a direction on the field (turned back if the screen is sideways) and how hard
function readInput() {
  let sx = 0, sy = 0;
  if (keys.has('arrowleft') || keys.has('a')) sx -= 1;
  if (keys.has('arrowright') || keys.has('d')) sx += 1;
  if (keys.has('arrowup') || keys.has('w')) sy -= 1;
  if (keys.has('arrowdown') || keys.has('s')) sy += 1;
  let m = 0;
  if (sx || sy) { const L = Math.hypot(sx, sy); sx /= L; sy /= L; m = 1; }
  else if (stick) {
    const L = Math.hypot(stick.dx, stick.dy);
    if (L > 8) { sx = stick.dx / L; sy = stick.dy / L; m = 1; }
  }
  if (!m) return { x: 0, z: 0, m: 0 };
  // a screen turned sideways turns the field a quarter turn: the field's x is screen up, its z is screen right
  return land ? { x: -sy, z: sx, m } : { x: sx, z: sy, m };
}

// ---------------------------------------------------------------- walking along the hallways
// Move e (anything with u and v) along ax ('h' across, 'v' down) in direction sg, up to dist cells. It stops at the
// end of a hallway, at a bomb, and (if asked) at the next crossing or at one named crossing. Returns the distance moved.
function walk(e, ax, sg, dist, stopAt, haltAtNode) {
  let moved = 0;
  const A = ax === 'h' ? 'u' : 'v', B = ax === 'h' ? 'v' : 'u';
  e[B] = Math.round(e[B]);
  let guard = 0;
  while (dist > 1e-7 && guard++ < 8) {
    const a = e[A], rn = Math.round(a);
    let target;
    if (Math.abs(a - rn) < EPS) {
      e[A] = rn;
      const c = ax === 'h' ? rn : e[B], r = ax === 'h' ? e[B] : rn;
      if (!hasEdge(c, r, ax, sg)) break;
      target = rn + sg;
    } else target = sg > 0 ? Math.ceil(a) : Math.floor(a);
    if (stopAt !== null && (target - stopAt) * sg > 0 && (a - stopAt) * sg < 0) target = stopAt;
    const want = Math.abs(target - e[A]);
    let step = Math.min(dist, want);
    const limited = bombLimit(e, ax, sg, step);
    const hitBomb = limited < step - 1e-9;
    step = limited;
    if (step > 1e-9) { e[A] += sg * step; moved += step; dist -= step; }
    if (hitBomb) break;
    if (step >= want - 1e-9) {
      e[A] = target;
      if (haltAtNode || (stopAt !== null && target === stopAt)) break;
    }
  }
  return moved;
}
// how far e can go along an axis before it runs into a bomb. Something already inside a bomb's space can walk out of it.
function bombLimit(e, ax, sg, step) {
  for (const b of bombs) {
    if (Math.hypot(e.u - b.u, e.v - b.v) < BR - 1e-6) continue;
    const lat = ax === 'h' ? Math.abs(e.v - b.v) : Math.abs(e.u - b.u);
    if (lat >= BR) continue;
    const half = Math.sqrt(BR * BR - lat * lat);
    const ahead = ((ax === 'h' ? b.u - e.u : b.v - e.v)) * sg;
    if (ahead <= 0) continue;
    step = Math.min(step, Math.max(0, ahead - half));
  }
  return step;
}

// which way the player means to go: at a crossing, any hallway that way; between crossings, along the hallway,
// and a turn is taken at the next crossing if the push leans that way
function chooseMove(p, inp) {
  if (!inp.m) return null;
  const comp = { h: inp.x, v: inp.z };
  const atNode = isNode(p);
  if (atNode) {
    const c = Math.round(p.u), r = Math.round(p.v);
    const order = Math.abs(inp.x) >= Math.abs(inp.z) ? ['h', 'v'] : ['v', 'h'];
    for (let k = 0; k < 2; k++) {
      const ax = order[k], x = comp[ax];
      if (Math.abs(x) < (k ? 0.3 : 0.1)) continue;
      const sg = x > 0 ? 1 : -1;
      if (hasEdge(c, r, ax, sg)) return { ax, sg, stop: null };
    }
    return null;
  }
  const ax = isWhole(p.v) ? 'h' : 'v', pe = ax === 'h' ? 'v' : 'h';
  const a = ax === 'h' ? p.u : p.v, along = comp[ax], perp = comp[pe];
  if (Math.abs(perp) > Math.abs(along) && Math.abs(perp) > 0.4) {
    const n = Math.round(a);
    if (Math.abs(a - n) <= 0.45) {
      const c = ax === 'h' ? n : Math.round(p.u), r = ax === 'h' ? Math.round(p.v) : n;
      if (hasEdge(c, r, pe, perp > 0 ? 1 : -1)) return { ax, sg: n >= a ? 1 : -1, stop: n };
    }
  }
  if (Math.abs(along) > 0.2) return { ax, sg: along > 0 ? 1 : -1, stop: null };
  return null;
}

// ---------------------------------------------------------------- bombs and blasts
// how far (in cells, at most R) a blast from (u, v) runs along an axis in direction sg
function armLen(u, v, ax, sg, R) {
  let len = 0, a = ax === 'h' ? u : v;
  const B = Math.round(ax === 'h' ? v : u);
  for (let guard = 0; guard < 8 && len < R - 1e-9; guard++) {
    const rn = Math.round(a);
    let target;
    if (Math.abs(a - rn) < EPS) {
      if (!hasEdge(ax === 'h' ? rn : B, ax === 'h' ? B : rn, ax, sg)) break;
      target = rn + sg;
    } else target = sg > 0 ? Math.ceil(a) : Math.floor(a);
    const step = Math.min(R - len, Math.abs(target - a));
    len += step; a += sg * step;
  }
  return len;
}
const reachNow = () => REACH + (G.fireT > 0 ? REACH_UP : 0);
function armsFor(u, v, R) {
  const arms = [];
  const axes = isNode({ u, v }) ? ['h', 'v'] : (isWhole(v) ? ['h'] : ['v']);
  for (const ax of axes) for (const sg of [1, -1]) {
    const len = armLen(u, v, ax, sg, R);
    if (len > 0.001) arms.push({ ax, sg, len });
  }
  return arms;
}
// strips on the floor along the hallways a bomb will blast, so you can see where not to be
const warnGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function dropBomb() {
  const p = player;
  if (G.state !== 'play' || !p.alive || G.paused) return;
  const waiting = bombs.filter(b => b.remote);
  if (waiting.length) {              // the REMOTE: the next tap sets it off
    for (const b of waiting) b.t = 0;
    sfx.click();
    return;
  }
  if (bombs.length >= MAX_BOMBS) { sfx.deny(); return; }
  // a bomb that goes down very close to a crossing goes on the crossing, so it blasts both hallways
  let u = p.u, v = p.v;
  const nu = Math.round(u), nv = Math.round(v);
  if (Math.hypot(u - nu, v - nv) < BR - 0.02) { u = nu; v = nv; }
  if (bombs.some(b => Math.hypot(b.u - u, b.v - v) < 0.5)) { sfx.deny(); return; }
  const remote = G.remoteT > 0, R = reachNow();
  const m = buildBomb(remote);
  m.position.set(toX(u), 0, toZ(v));
  const arms = armsFor(u, v, R);
  const warn = new THREE.Group();
  for (const a of arms) {
    const w = new THREE.Mesh(warnGeo, additive(0xff4020, 0.18));
    const L = a.len * S + 0.3;
    if (a.ax === 'h') { w.scale.set(L, 1, HALL * 0.8); w.position.set(a.sg * L / 2, 0.025, 0); }
    else { w.scale.set(HALL * 0.8, 1, L); w.position.set(0, 0.025, a.sg * L / 2); }
    w.renderOrder = 0; warn.add(w);
  }
  m.add(warn);
  field.add(m);
  bombs.push({ u, v, t: remote ? 99 : FUSE, remote, age: 0, R, m, warn, tickT: 0.5, pulse: 0 });
  burst(toX(u), 0.15, toZ(v), 0xffffff, 4, 1.5, 0.15);
  (remote ? sfx.dropRemote : sfx.drop)();
  drawBombs();
}
function detonate(b) {
  bombs.splice(bombs.indexOf(b), 1);
  field.remove(b.m); dispose(b.m);
  explode(b.u, b.v, b.R, false);
  drawBombs();
}
function explode(u, v, R, demo) {
  const arms = armsFor(u, v, R);
  const ex = { u, v, arms, t: 0, demo, group: new THREE.Group(), meshes: [], ball: null };
  ex.group.position.set(toX(u), 0, toZ(v));
  for (const a of arms) {
    const g = new THREE.Group();
    g.rotation.y = a.ax === 'h' ? (a.sg > 0 ? 0 : Math.PI) : (a.sg > 0 ? -Math.PI / 2 : Math.PI / 2);
    const core = new THREE.Mesh(unitBox, additive(0xfff2c0, 0.95)), outer = new THREE.Mesh(unitBox, additive(0xff7a20, 0.42));
    const pool = new THREE.Mesh(warnGeo, new THREE.MeshBasicMaterial({ map: haloTex, color: 0xff8a30, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.renderOrder = outer.renderOrder = 3; pool.renderOrder = 1;
    g.add(pool, outer, core);
    ex.group.add(g);
    ex.meshes.push({ a, core, outer, pool });
  }
  // a fireball where the bomb was
  ex.ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), additive(0xffd890, 0.9));
  ex.ball.position.y = 0.45; ex.ball.renderOrder = 3; ex.group.add(ex.ball);
  field.add(ex.group);
  explosions.push(ex);
  const x = toX(u), z = toZ(v);
  burst(x, 0.5, z, 0xffc060, 36, 8, 0.5); burst(x, 0.5, z, 0xffffff, 10, 5, 0.4);
  flash(x, z, 0xffa040, 70, 9, 0.6, 0.9);
  smokePuff(x, 0.4, z, 4, 1.0);
  G.shake = Math.max(G.shake, demo ? 0.3 : 0.6);
  sfx.boom(); sfx.whoosh();
  // a bomb caught in the blast goes off a moment later
  if (!demo) for (const o of bombs) if (inFlame(ex, o.u, o.v, 99)) o.t = Math.min(o.t, 0.1 + Math.hypot(o.u - u, o.v - v) * 0.04), o.remote = false;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
// is the point (u, v) in this blast's fire as far as it has got (rv cells out; 99 for all of it)?
function inFlame(ex, u, v, rv) {
  const tol = 0.3;
  if (Math.hypot(u - ex.u, v - ex.v) < tol) return true;
  for (const a of ex.arms) {
    const lat = a.ax === 'h' ? Math.abs(v - ex.v) : Math.abs(u - ex.u);
    if (lat >= tol) continue;
    const d = ((a.ax === 'h' ? u - ex.u : v - ex.v)) * a.sg;
    if (d >= -tol && d <= Math.min(a.len, rv) + tol) return true;
  }
  return false;
}
function updateBombs(dt) {
  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i], u = b.m.userData, x = toX(b.u), z = toZ(b.v);
    b.age += dt;
    if (b.remote) {
      // the REMOTE ran out, or it has been waiting too long: it goes on a short fuse
      if (G.remoteT <= 0 || b.age > 10) { b.remote = false; b.t = 1.0; sfx.expire(); }
      b.tickT -= dt;
      if (b.tickT <= 0) { b.tickT = 0.9; sfx.beep(); }
      u.tip.material.opacity = 0.4 + 0.6 * (Math.sin(b.age * 7) * 0.5 + 0.5);
      reqLight(x, 0.8, z, 0x40d8ff, 2.2, 3);
    } else {
      b.t -= dt;
      const k = 1 - clamp(b.t / FUSE, 0, 1);              // 0 just dropped, 1 about to go
      b.tickT -= dt;
      if (b.tickT <= 0) { sfx.tick(k); b.tickT = lerp(0.5, 0.12, k); }
      u.body.scale.setScalar(1 + Math.sin(b.age * (8 + k * 30)) * 0.05 * (0.5 + k));
      u.tip.material.opacity = 0.6 + Math.random() * 0.4;
      u.tip.scale.setScalar(0.8 + Math.random() * 0.6);
      u.band.material.emissive.setRGB(0.4 + k * 0.6, 0.18 * (1 - k), 0);
      glow.emit(x + 0.05, 0.75, z, rand(-0.6, 0.6), rand(0.8, 2.2), rand(-0.6, 0.6), rand(0.15, 0.3), 0.14, 0.03, 1, rand(0.5, 0.8), 0.2, 1, 1, 0);
      reqLight(x, 0.9, z, 0xff9030, 1.8 + k * 3.5, 3);
    }
    for (const w of b.warn.children) w.material.opacity = b.remote ? 0.14 + Math.sin(b.age * 5) * 0.03 : 0.12 + 0.28 * (1 - clamp(b.t / FUSE, 0, 1)) * (0.7 + 0.3 * Math.sin(b.age * 24));
    if (b.t <= 0) detonate(b);
  }
}
function updateExplosions(dt, st) {
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i];
    ex.t += dt;
    if (ex.t >= FLAME_LIFE) { field.remove(ex.group); dispose(ex.group); explosions.splice(i, 1); continue; }
    const rv = ex.t * FRONT;
    const fade = ex.t < 0.45 ? 1 : 1 - (ex.t - 0.45) / (FLAME_LIFE - 0.45);
    const flick = 0.85 + Math.random() * 0.3;
    const x = toX(ex.u), z = toZ(ex.v);
    ex.ball.scale.setScalar(1 + ex.t * 3.5); ex.ball.material.opacity = 0.9 * Math.max(0, 1 - ex.t * 3.5);
    reqLight(x, 1.0, z, 0xffa040, 110 * fade * flick, 9);
    for (const m of ex.meshes) {
      const front = Math.min(m.a.len, rv), Lw = front * S + (front >= m.a.len ? 0.35 : 0.1);
      m.core.scale.set(Lw, 0.3 * flick, 0.5 * flick); m.core.position.set(Lw / 2, 0.42, 0);
      m.outer.scale.set(Lw, 0.85 * flick, HALL * 0.88); m.outer.position.set(Lw / 2, 0.45, 0);
      m.pool.scale.set(Lw + 0.5, 1, HALL + 0.9); m.pool.position.set(Lw / 2, 0.03, 0);
      m.core.material.opacity = 0.95 * fade; m.outer.material.opacity = 0.42 * fade; m.pool.material.opacity = 0.55 * fade;
      const dx = m.a.ax === 'h' ? m.a.sg : 0, dz = m.a.ax === 'v' ? m.a.sg : 0;
      // sparks and flame licking up along the wave
      for (let k = 0; k < 4; k++) {
        const d = rand(0, front * S);
        glow.emit(x + dx * d, rand(0.2, 0.7), z + dz * d, rand(-0.8, 0.8), rand(1.5, 4), rand(-0.8, 0.8), rand(0.25, 0.55), rand(0.35, 0.6), 0.1, 1, rand(0.4, 0.7), 0.1, 0.9, 1, 0);
      }
      if (front < m.a.len && rv > 0) {
        const d = front * S;
        glow.emit(x + dx * d, 0.45, z + dz * d, dx * 2, 0.5, dz * 2, 0.2, 0.9, 0.2, 1, 0.95, 0.7, 1, 0, 0);
        // the wave's head lights the walls along its way
        reqLight(x + dx * d, 1.0, z + dz * d, 0xffa850, 95 * fade * flick, 8);
      } else {
        const d = front * S;
        reqLight(x + dx * d * 0.9, 1.0, z + dz * d * 0.9, 0xff8a30, 80 * fade * flick, 8);
      }
      if (front > 1.2) { const d = front * S * 0.5; reqLight(x + dx * d, 1.0, z + dz * d, 0xff9a40, 70 * fade * flick, 8); }
      if (ex.t > 0.3 && Math.random() < dt * 14) smokePuff(x + dx * rand(0, front * S), 0.5, z + dz * rand(0, front * S), 1, 0.9);
    }
    if (ex.demo) continue;
    // what the fire reaches
    if (ex.t < 0.62) {
      // you first: if the blast that gets the last creature gets you too, the level isn't clear
      if (st === 'play' && player.alive && inFlame(ex, player.u, player.v, rv)) killPlayer('blast');
      for (let j = creatures.length - 1; j >= 0; j--) if (inFlame(ex, creatures[j].u, creatures[j].v, rv)) killCreature(creatures[j]);
    }
  }
}

// ---------------------------------------------------------------- what happens
function killCreature(c) {
  field.remove(c.m); dispose(c.m);
  creatures.splice(creatures.indexOf(c), 1);
  // kills that come close together score more each: 100, 200, 300 ...
  G.combo = G.comboT > 0 ? G.combo + 1 : 1; G.comboT = 1.3;
  const pts = 100 * G.combo;
  G.score += pts;
  const x = toX(c.u), z = toZ(c.v);
  burst(x, 0.5, z, 0x9aff70, 26, 7, 0.4); burst(x, 0.5, z, 0xffffff, 8, 4, 0.3);
  flash(x, z, 0xa0ff70, 30, 6, 0.4);
  smokePuff(x, 0.5, z, 3);
  for (let i = 0; i < 9; i++) spawnDebris(x, 0.5, z, [0x58c04a, 0x1f3a2a, 0xb6d86a][i % 3], rand(0.08, 0.17), 6, i % 2 === 0);
  popup('+' + pts, x, 1.0, z, G.combo > 1 ? '#ffd36a' : '#bfffa0');
  sfx.kill();
  if (!creatures.length && G.state === 'play' && player.alive) levelClear();
}
function levelClear() {
  G.state = 'clear'; G.stateT = 0;
  banner(`LEVEL ${G.level} CLEAR`, 'ALL CREATURES DESTROYED');
  sfx.clear();
}
function killPlayer(cause) {
  if (!player.alive) return;
  player.alive = false; player.group.visible = false; player.shadow.visible = false;
  G.lives--;
  const x = toX(player.u), z = toZ(player.v);
  burst(x, 0.8, z, 0x60e0ff, 36, 9, 0.45);
  burst(x, 0.8, z, 0xffb040, 30, 7, 0.4);
  smokePuff(x, 0.8, z, 10, 1.1);
  for (let i = 0; i < 14; i++) spawnDebris(x, 0.8, z, [0xc4cede, 0x34405a, 0x22283a][i % 3], rand(0.07, 0.15), 7);
  flash(x, z, 0xffa040, 80, 9, 0.8);
  G.shake = Math.max(G.shake, 0.6);
  sfx.die();
  G.state = 'dead'; G.stateT = 0; G.deadBy = cause;
  drawLives();
}
function takePower(p) {
  const P = POWER[p.type];
  if (p.type === 'fire') G.fireT = FIRE_TIME; else G.remoteT = REMOTE_TIME;
  banner(p.type === 'fire' ? 'FIRE' : 'REMOTE', p.type === 'fire' ? 'LONGER BLASTS' : 'TAP AGAIN TO DETONATE');
  sfx.power();
  const x = toX(p.u), z = toZ(p.v);
  burst(x, 0.8, z, P.color, 28, 6, 0.35);
  flash(x, z, P.color, 40, 6, 0.5);
  drawChips();
}
// a power-up appears at a crossing away from you
function spawnPower() {
  if (powerups.length >= 2 || !G.def) return;
  const spots = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (Math.hypot(c - player.u, r - player.v) < 2.2) continue;
    if (powerups.some(p => p.u === c && p.v === r)) continue;
    spots.push({ c, r });
  }
  if (!spots.length) return;
  const s = spots[randi(spots.length)], type = powerups.length && powerups[0].type === 'fire' ? 'remote' : (powerups.length ? 'fire' : (Math.random() < 0.5 ? 'fire' : 'remote'));
  const m = buildPowerup(type);
  m.position.set(toX(s.c), 0, toZ(s.r)); field.add(m);
  powerups.push({ type, u: s.c, v: s.r, m, t: rand(0, 6), life: 16 });
  burst(toX(s.c), 0.6, toZ(s.r), POWER[type].color, 12, 3, 0.3);
  sfx.appear();
}

// ---------------------------------------------------------------- update
function updatePlayer(dt, st) {
  const p = player, sg = p.group, u = sg.userData;
  let moved = 0;
  if (st === 'play' && p.alive) {
    const mv = chooseMove(p, readInput());
    if (mv) {
      moved = walk(p, mv.ax, mv.sg, PSPEED * dt, mv.stop, false);
      if (moved > 1e-6 || isNode(p)) { p.fax = mv.ax; p.fsg = mv.sg; }
    }
  }
  const moving = moved > 1e-6, sp = moved / Math.max(dt, 1e-4) * S;   // world units a second
  p.run += ((moving ? 1 : 0) - p.run) * (1 - Math.exp(-dt * 12));
  const want = yawOf(p.fax, p.fsg);
  const turn = angDiff(p.yaw, want) * (1 - Math.exp(-dt * 16));
  p.yaw += turn;
  p.yawRate += (turn / Math.max(dt, 1e-4) - p.yawRate) * (1 - Math.exp(-dt * 10));
  const x = toX(p.u), z = toZ(p.v);
  sg.position.set(x, 0, z); sg.rotation.y = p.yaw;
  const before = Math.floor(p.walk / Math.PI);
  p.walk += sp * dt * 2.3;
  if (Math.floor(p.walk / Math.PI) !== before && moving && st === 'play') sfx.step(G.stepN++);
  const ph = p.walk, sw = Math.sin(ph) * 0.8 * p.run;
  u.legs.forEach((l, i) => {
    l.thigh.rotation.x = i ? -sw : sw;
    l.knee.rotation.x = -Math.max(0, -Math.sin(ph + (i ? Math.PI : 0))) * 1.0 * p.run;
  });
  for (const a of u.arms) { a.sh.rotation.x = -sw * a.s * 0.9; a.sh.rotation.z = -a.s * (0.08 + 0.1 * p.run); a.el.rotation.x = -0.25 - 0.5 * p.run; }
  u.body.position.y = Math.abs(Math.cos(ph)) * 0.06 * p.run + (1 - p.run) * Math.sin(G.t * 2) * 0.01;
  u.torso.rotation.y = -sw * 0.18;
  u.body.rotation.order = 'YXZ';
  u.body.rotation.z = clamp(p.yawRate * 0.05, -0.4, 0.4);
  u.body.rotation.x = -p.run * 0.12;
  if (st === 'title') u.head.rotation.y = Math.sin(G.t * 0.6) * 0.5; else u.head.rotation.y = 0;
  p.shadow.position.set(x, 0.02, z);
  if (p.alive && st !== 'title') reqLight(x, 1.0, z, 0x40c8ff, 1.4, 3);
  if (st === 'play' && p.alive) {
    for (let i = powerups.length - 1; i >= 0; i--) {
      const q = powerups[i];
      if (Math.hypot(q.u - p.u, q.v - p.v) < 0.4) { takePower(q); field.remove(q.m); powerups.splice(i, 1); }
    }
  }
}

// the crawlers' map of the way to you: how many steps each crossing is from where you are
function updateNav(dt) {
  navT -= dt;
  if (navT > 0 && navDist) return;
  navT = 0.12;
  navDist = bfs(clamp(Math.round(player.u), 0, COLS - 1), clamp(Math.round(player.v), 0, ROWS - 1), true);
}
function pickDir(c) {
  const cc = Math.round(c.u), rr = Math.round(c.v), opts = [];
  for (const [ax, sg] of DIRS) {
    if (!hasEdge(cc, rr, ax, sg)) continue;
    const nc = ax === 'h' ? cc + sg : cc, nr = ax === 'v' ? rr + sg : rr;
    if (edgeShut(cc, rr, nc, nr) && !bombs.every(b => Math.hypot(b.u - c.u, b.v - c.v) < BR + 0.01)) continue;
    opts.push({ ax, sg, d: navDist ? navDist[nr * COLS + nc] : 0 });
  }
  if (!opts.length) return null;
  const notBack = opts.filter(o => !(o.ax === c.ax && o.sg === -c.sg));
  if (Math.random() < c.wander) { const pool = notBack.length ? notBack : opts; return pool[randi(pool.length)]; }
  // on the crossing nearest you: go straight at you
  if (navDist && navDist[rr * COLS + cc] === 0) {
    const du = player.u - cc, dv = player.v - rr;
    const o = Math.abs(du) >= Math.abs(dv) ? opts.find(o => o.ax === 'h' && o.sg === (du > 0 ? 1 : -1)) : opts.find(o => o.ax === 'v' && o.sg === (dv > 0 ? 1 : -1));
    if (o) return o;
  }
  let best = [], bd = 1e9;
  for (const o of opts) {
    const d = o.d < 0 ? 500 : o.d;
    if (d < bd) { bd = d; best = [o]; } else if (d === bd) best.push(o);
  }
  return best[randi(best.length)];
}
function updateCreatures(dt, st) {
  const awake = st === 'play' && G.wake >= 1 && player.alive;
  if (awake) updateNav(dt);
  let anyMoving = false;
  for (const c of creatures) {
    let moved = 0;
    if (awake) {
      let left = c.speed * dt, guard = 0;
      while (left > 1e-6 && guard++ < 5) {
        if (isNode(c)) {
          c.u = Math.round(c.u); c.v = Math.round(c.v);
          const d = pickDir(c);
          if (!d) break;
          c.ax = d.ax; c.sg = d.sg;
        } else {
          // between crossings: if you are on this very hallway, turn to face you
          const ax = c.ax, pe = ax === 'h' ? 'v' : 'u', al = ax === 'h' ? 'u' : 'v';
          if (isWhole(player[pe]) && Math.round(player[pe]) === Math.round(c[pe]) && player[al] >= Math.floor(c[al]) - EPS && player[al] <= Math.ceil(c[al]) + EPS && Math.abs(player[al] - c[al]) > 0.05) {
            const s = player[al] > c[al] ? 1 : -1;
            if (s !== c.sg) c.sg = s;
          }
        }
        const m = walk(c, c.ax, c.sg, left, null, true);
        moved += m; left -= m;
        if (!isNode(c) && left > 1e-6) c.sg = -c.sg;   // a bomb in the way: turn round
        else if (m < 1e-9 && isNode(c)) break;
      }
    }
    anyMoving = anyMoving || moved > 0;
    // looks
    const u = c.m.userData, x = toX(c.u), z = toZ(c.v);
    c.run += ((moved > 1e-6 ? 1 : 0) - c.run) * (1 - Math.exp(-dt * 8));
    c.phase += dt * (8 + c.speed * 4) * (0.3 + 0.7 * c.run);
    if (c.ax) c.yaw += angDiff(c.yaw, yawOf(c.ax, c.sg)) * (1 - Math.exp(-dt * 9));
    c.m.position.set(x, 0, z); c.m.rotation.y = c.yaw;
    u.body.position.y = Math.abs(Math.sin(c.phase)) * 0.04 * c.run;
    u.body.rotation.z = Math.sin(c.phase) * 0.05 * c.run;
    u.head.rotation.y = Math.sin(G.t * 1.3 + c.id * 2) * 0.35 * (1 - c.run);
    for (const l of u.legs) {
      const s = Math.sin(c.phase + l.ph), lift = Math.max(0, Math.cos(c.phase + l.ph));
      l.piv.rotation.y = s * 0.4 * c.run + (l.i - 1) * 0.25;
      l.piv.rotation.z = 0.5 + lift * 0.3 * c.run;
      l.knee.rotation.z = -(0.5 + lift * 0.3 * c.run) - 0.7;
    }
    const wakeGlow = st === 'play' && G.wake >= 1 ? 1 : 0.35;
    for (const h of u.eyes) h.material.opacity = (0.3 + 0.15 * Math.sin(G.t * 5 + c.id)) * wakeGlow + 0.1;
    if (awake) reqLight(x, 0.7, z, 0xffc030, 0.9, 2.2);
    if (awake && Math.hypot(c.u - player.u, c.v - player.v) < CATCH) { killPlayer('creature'); return; }
  }
  if (awake && anyMoving) { G.skT -= dt; if (G.skT <= 0) { G.skT = 0.16; sfx.skitter(); } }
}

function updatePowerups(dt, st) {
  for (let i = powerups.length - 1; i >= 0; i--) {
    const p = powerups[i], u = p.m.userData;
    p.t += dt;
    if (st === 'play') p.life -= dt;
    u.spin.position.y = 0.62 + Math.sin(p.t * 2.5) * 0.1;
    u.halo.position.y = u.spin.position.y;
    u.spin.rotation.y += dt * 2.2;
    u.halo.material.opacity = 0.14 + Math.sin(p.t * 6) * 0.05;
    p.m.visible = p.life > 4 || Math.sin(p.t * 20) > -0.3;
    reqLight(toX(p.u), 0.8, toZ(p.v), POWER[p.type].color, 2.2, 3);
    if (p.life <= 0) { field.remove(p.m); powerups.splice(i, 1); }
  }
}

function update(dt) {
  G.t += dt;
  G.stateT += dt;
  const st = G.state;

  if (st === 'play') {
    // the creatures switch on a moment after you arrive
    if (G.wake < 1) {
      const was = G.wake;
      G.wake += dt / 1.2;
      if (was < 1 && G.wake >= 1) sfx.squeal();
    }
    if (G.fireT > 0) { G.fireT = Math.max(0, G.fireT - dt); if (G.fireT === 0) sfx.expire(); }
    if (G.remoteT > 0) { G.remoteT = Math.max(0, G.remoteT - dt); if (G.remoteT === 0) sfx.expire(); }
    G.powT -= dt;
    if (G.powT <= 0 && G.wake >= 1) { G.powT = rand(9, 13); spawnPower(); }
  }
  if (G.comboT > 0) G.comboT -= dt;
  // on the title screen, bombs go off at random along the hallways, just for show
  if (st === 'title') {
    G.demoT -= dt;
    if (G.demoT <= 0) {
      G.demoT = rand(1.8, 3.0);
      const c = randi(COLS), r = randi(ROWS);
      if (Math.hypot(c - player.u, r - player.v) > 2) explode(c, r, REACH + REACH_UP * Math.random(), true);
    }
  }

  updatePlayer(dt, st);
  updateCreatures(dt, G.state);
  updateBombs(dt);
  updateExplosions(dt, G.state);
  updatePowerups(dt, G.state);

  // state timers
  if (G.state === 'clear') {
    if (G.stateT > 2.0) fade(true);
    if (G.stateT > 2.4) {
      G.level++;
      startLevel(genLevel(G.level));
      G.state = 'play'; G.stateT = 0;
      fade(false);
      banner('LEVEL ' + G.level, `${creatures.length} CREATURES`);
      sfx.start();
    }
  }
  if (G.state === 'dead') {
    if (G.stateT > 1.8 && G.lives > 0) fade(true);
    if (G.stateT > 2.2) {
      if (G.lives > 0) {
        startLevel(G.def);
        G.state = 'play'; G.stateT = 0;
        fade(false);
        banner('LEVEL ' + G.level, 'TRY AGAIN');
        sfx.start();
      } else gameOver();
    }
  }
  if (G.state === 'over' && G.stateT > 1.2) $('overtap').style.visibility = 'visible';

  // effects
  updateDebris(dt);
  glow.update(dt); smoke.update(dt);
  updateFlashes(dt);
  stripMat.opacity = 0.38 + Math.sin(G.t * 1.7) * 0.07;

  // the camera drifts a little with the player, so the depth shows
  const px = toX(player.u), pz = toZ(player.v);
  const wx = land ? pz : px;   // across the screen
  const camTX = camBase.x + clamp(wx, -FH / 2, FH / 2) * 0.12;
  camera.position.x += (camTX - camera.position.x) * (1 - Math.exp(-dt * 3));
  G.shake = Math.max(0, G.shake - dt * 1.6);
  const s = G.shake * G.shake * 0.05;
  shakeOff.x = rand(-s, s); shakeOff.y = rand(-s, s);
  updateProjection();

  // HUD
  if (G.score !== G.shownScore) { G.shownScore = G.score; $('score').textContent = G.score.toLocaleString(); }
  const bestNow = Math.max(G.best, G.score);
  if (bestNow !== G.shownBest) { G.shownBest = bestNow; $('hudbest').textContent = 'BEST ' + bestNow.toLocaleString(); }
  if (G.level !== G.shownLevel) { G.shownLevel = G.level; $('level').textContent = 'LEVEL ' + G.level; }
  if (creatures.length !== G.shownLeft) { G.shownLeft = creatures.length; $('left').textContent = creatures.length + ' LEFT'; }
  drawBombs();
  if (G.fireT > 0 || G.remoteT > 0 || G.chipsOn) { G.chipsOn = G.fireT > 0 || G.remoteT > 0; drawChips(); }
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
// the title screen shows the first level with you standing at the start
startLevel(genLevel(1));
for (const c of creatures) { field.remove(c.m); dispose(c.m); }
creatures = [];
showTitle();
setMuted(muted);
requestAnimationFrame(frame);
window.__blastway = { G, player, M: () => M, creatures: () => creatures, bombs: () => bombs, explosions: () => explosions, powerups: () => powerups, startGame, startLevel, genLevel, dropBomb, explode, killCreature, walk, field, camera, fit, resize, hasEdge, bfs, armsFor, takePower, spawnPower, update };
