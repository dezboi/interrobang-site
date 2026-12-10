// OVERCLOCK — a one-thumb 3D arcade shooter for phones held upright.
// Each room is full of robots that come for you; some shoot, some steer round walls. The walls are live: touching
// one is death, for you and for them. Destroy every robot, then take the exit
// before the clock runs out, or the Master Robot comes for you through the walls.
// three.js for the 3D; every model, the room and the sound are made in code.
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
// the browser's storage may be missing or blocked (private mode, embedded viewers): carry on without it
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- the room
// The floor is the x/z plane; north (the top of the screen) is -z.
// The room's inside is 14 wide and 22 deep. The entrance is in the middle of the
// south wall, the exit somewhere in the north wall.
const RW = 14, RH = 22, HW = RW / 2, HH = RH / 2;
const WT = 0.5, WH = 1.15, DOOR = 2.4;   // wall thickness and height; door width
const PLAYER_R = 0.34, ROBOT_R = 0.45, MASTER_R = 1.0;
const GUN_Y = 1.05, SPEED = 4.8;   // shots fly at the gun's height; walking pace
const START_Z = HH - 1.7;

// rectangles on the floor: { x0, x1, z0, z1 }
const circleHitsRect = (r, x, z, rad) => {
  const cx = clamp(x, r.x0, r.x1), cz = clamp(z, r.z0, r.z1);
  return (x - cx) ** 2 + (z - cz) ** 2 < rad * rad;
};
const rectDist = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const inRect = (r, x, z, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

// ---------------------------------------------------------------- robot types
// walker: the plodder, straight at you, into walls and all
// gunner: plods like a walker, and fires slow shots when it can see you
// seeker: smart, finds its way around the walls and never touches one
// hunter: smart and fires back
const RTYPES = {
  walker: { color: 0xd08a30, spark: 0xffa040, pts: 50, shoots: false, smart: false },
  gunner: { color: 0xd8409c, spark: 0xff60c0, pts: 75, shoots: true, smart: false },
  seeker: { color: 0x58c050, spark: 0x90ff70, pts: 100, shoots: false, smart: true },
  hunter: { color: 0x8458e0, spark: 0xb090ff, pts: 150, shoots: true, smart: true },
};
// new kinds join as the rooms go on: gunners from room 3, seekers from 5, hunters from 7
function robotMix(n, count) {
  const m = {
    gunner: n >= 3 ? Math.min(1 + Math.floor((n - 3) / 2), 4) : 0,
    seeker: n >= 5 ? Math.min(1 + Math.floor((n - 5) / 2), 4) : 0,
    hunter: n >= 7 ? Math.min(1 + Math.floor((n - 7) / 3), 3) : 0,
  };
  // always leave at least three walkers
  while (m.gunner + m.seeker + m.hunter > count - 3) {
    const k = ['gunner', 'seeker', 'hunter'].reduce((a, b) => (m[b] > m[a] ? b : a));
    m[k]--;
  }
  const list = [];
  for (const k of ['hunter', 'seeker', 'gunner']) for (let i = 0; i < m[k]; i++) list.push(k);
  while (list.length < count) list.push('walker');
  return list;
}
const NEWS = { 3: 'PINK ROBOTS SHOOT BACK', 5: 'GREEN ROBOTS STEER AROUND WALLS', 7: 'PURPLE ROBOTS DO BOTH' };

// ---------------------------------------------------------------- room layouts
// Inner walls run along a coarse grid, so there is always room to walk between
// them. Each layout is checked: there must be a way from the entrance to the exit.
const GX = [-7, -4.2, -1.4, 1.4, 4.2, 7], GZ = [];
for (let i = 0; i <= 8; i++) GZ.push(-HH + i * (RH / 8));
const T2 = 0.25;
const START_ZONE = { x0: -2.8, x1: 2.8, z0: HH - 3.4, z1: HH };
const CS = 0.25, CW = Math.round(RW / CS), CH = Math.round(RH / CS);
const cellOf = (x, z) => clamp(Math.floor((z + HH) / CS), 0, CH - 1) * CW + clamp(Math.floor((x + HW) / CS), 0, CW - 1);

function reachMap(walls, exitX) {
  const blocked = new Uint8Array(CW * CH), rad = PLAYER_R + 0.15;
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const x = -HW + (i + 0.5) * CS, z = -HH + (j + 0.5) * CS;
    let b = x < -HW + rad || x > HW - rad || z > HH - rad || (z < -HH + rad && Math.abs(x - exitX) > DOOR / 2 - rad);
    if (!b) for (const w of walls) if (circleHitsRect(w, x, z, rad)) { b = true; break; }
    blocked[j * CW + i] = b ? 1 : 0;
  }
  const seen = new Uint8Array(CW * CH), q = [cellOf(0, START_Z)];
  seen[q[0]] = 1;
  while (q.length) {
    const c = q.pop(), i = c % CW, j = (c / CW) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= CW || nj >= CH) continue;
      const n = nj * CW + ni;
      if (!seen[n] && !blocked[n]) { seen[n] = 1; q.push(n); }
    }
  }
  return { seen, ok: !!seen[cellOf(exitX, -HH + 0.15)] };
}

function genRoom(n) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const exitX = [-4.2, -1.4, 0, 1.4, 4.2][randi(5)];
    const exitZone = { x0: exitX - 2.2, x1: exitX + 2.2, z0: -HH, z1: -HH + 2.4 };
    const want = Math.min(3 + Math.floor((n + 1) / 2), 7) + randi(2);
    const walls = [];
    for (let guard = 0; walls.length < want && guard < 200; guard++) {
      let r;
      if (Math.random() < 0.5) {     // east-west
        const zi = 1 + randi(7), len = 1 + randi(2), xi = randi(6 - len);
        r = { x0: GX[xi] - T2, x1: GX[xi + len] + T2, z0: GZ[zi] - T2, z1: GZ[zi] + T2 };
      } else {                       // north-south
        const xi = 1 + randi(4), len = 1 + randi(3), zi = randi(9 - len);
        r = { x0: GX[xi] - T2, x1: GX[xi] + T2, z0: GZ[zi] - T2, z1: GZ[zi + len] + T2 };
      }
      r.x0 = Math.max(r.x0, -HW); r.x1 = Math.min(r.x1, HW); r.z0 = Math.max(r.z0, -HH); r.z1 = Math.min(r.z1, HH);
      if (overlaps(r, START_ZONE) || overlaps(r, exitZone)) continue;
      if (walls.some(w => Math.abs(w.x0 - r.x0) + Math.abs(w.x1 - r.x1) + Math.abs(w.z0 - r.z0) + Math.abs(w.z1 - r.z1) < 0.01)) continue;
      walls.push(r);
    }
    if (walls.length < 3) continue;
    const { seen, ok } = reachMap(walls, exitX);
    if (!ok) continue;

    // robots: away from the entrance, clear of the walls and of each other
    const nRobots = Math.min(4 + n, 13), robots = [];
    for (let g = 0; robots.length < nRobots && g < 600; g++) {
      const x = rand(-HW + 1, HW - 1), z = rand(-HH + 1, HH - 1);
      if (Math.hypot(x, z - START_Z) < 8) continue;
      if (walls.some(w => rectDist(w, x, z) < 1.0)) continue;
      if (robots.some(o => Math.hypot(o.x - x, o.z - z) < 1.6)) continue;
      robots.push({ x, z });
    }
    if (robots.length < nRobots - 2) continue;
    const mix = robotMix(n, robots.length);
    robots.forEach((r, i) => { r.type = mix[i]; });

    // power-ups: somewhere you can walk to
    const nPow = n >= 3 ? 2 : 1, pows = [];
    for (let g = 0; pows.length < nPow && g < 600; g++) {
      const x = rand(-HW + 1, HW - 1), z = rand(-HH + 1.2, HH - 2.5);
      if (!seen[cellOf(x, z)]) continue;
      if (walls.some(w => rectDist(w, x, z) < 0.9)) continue;
      if (Math.hypot(x, z - START_Z) < 4) continue;
      if (robots.some(o => Math.hypot(o.x - x, o.z - z) < 1.4) || pows.some(o => Math.hypot(o.x - x, o.z - z) < 4)) continue;
      pows.push({ x, z });
    }
    const time = clamp(Math.round(12 + robots.length * 1.6 - n * 0.4), 12, 26);
    return { n, exitX, walls, robots, pows, time };
  }
  // should never get here: an empty room
  return { n, exitX: 0, walls: [], robots: [{ x: -3, z: -4, type: 'walker' }, { x: 3, z: -4, type: 'walker' }], pows: [], time: 20 };
}

// ---------------------------------------------------------------- renderer, camera, view
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060c);
const camera = new THREE.PerspectiveCamera(32, 1, 1, 200);
// The camera looks down on the room from the south, tipped so the walls show
// their height. It drifts a little with the player; the view is corrected so the
// room stays put on screen and only the depth shifts.
const TILT = 0.6, CAM_D = 34;
const camBase = new THREE.Vector3(0, Math.cos(TILT) * CAM_D, Math.sin(TILT) * CAM_D);
camera.position.copy(camBase);
camera.lookAt(0, 0, 0);
let pr = Math.min(window.devicePixelRatio || 1, 2), viewH = 800;
const P0 = new THREE.Matrix4(), fitM = new THREE.Matrix4();
const fit = { s: 1, tx: 0, ty: 0 };
const shakeOff = { x: 0, y: 0 };
function updateProjection() {
  const cdx = camera.position.x - camBase.x;
  const tx = fit.tx + fit.s * P0.elements[0] * cdx / CAM_D + shakeOff.x;
  fitM.set(fit.s, 0, 0, tx, 0, fit.s, 0, fit.ty + shakeOff.y, 0, 0, 1, 0, 0, 0, 0, 1);
  camera.projectionMatrix.multiplyMatrices(fitM, P0);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  viewH = h;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.position.copy(camBase);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  P0.copy(camera.projectionMatrix);
  // where the room's outer corners land on screen, then scale and slide them into the space under the HUD
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  for (const x of [-HW - WT, HW + WT]) for (const z of [-HH - WT, HH + WT + 0.6]) for (const y of [0, WH]) {
    v.set(x, y, z).project(camera);
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  const safeTop = $('safeprobe').getBoundingClientRect().height || 0;
  const top = 1 - 2 * (safeTop + 62) / h, bot = -1 + 2 * Math.max(12, h * 0.06) / h, mx = 0.025;
  const s = Math.min((2 - 2 * mx) / (x1 - x0), (top - bot) / (y1 - y0));
  fit.s = s; fit.tx = -s * (x0 + x1) / 2; fit.ty = top - s * y1;
  updateProjection();
  for (const p of particleSystems) p.mat.uniforms.uScale.value = h * pr * 0.5 * camera.projectionMatrix.elements[5];
}

// ---------------------------------------------------------------- lights
scene.add(new THREE.AmbientLight(0x50608a, 0.45));
scene.add(new THREE.HemisphereLight(0x8aa0d0, 0x20141a, 0.45));
const keyLight = new THREE.DirectionalLight(0xd0dcff, 0.9);
keyLight.position.set(-5, 12, 7);
scene.add(keyLight);
// A fixed pool of point lights handed out each frame to the brightest things:
// explosions, shots, the live walls' sparks and the Master Robot. The bevelled
// edges of the walls and the faces of the models catch them.
const LIGHTS = 8;
const lightPool = [];
for (let i = 0; i < LIGHTS; i++) {
  const L = new THREE.PointLight(0xffffff, 0, 6, 2);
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
const glow = new Particles(1600, true);
const smoke = new Particles(400, false);

// light flashes: explosions, sparks, shots hitting walls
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
  if (debris.length >= DEBRIS_MAX) { const d = debris.shift(); scene.remove(d.m); }
  const m = new THREE.Mesh(box ? chunkGeo : debrisGeo, flatMat(color));
  const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * speed;
  const d = { m, x, y, z, vx: Math.cos(a) * s, vy: rand(0.4, 1.2) * speed, vz: Math.sin(a) * s,
    rx: rand(-12, 12), ry: rand(-12, 12), size, life: rand(0.9, 1.6), bounced: false };
  m.scale.setScalar(size); m.position.set(x, y, z);
  scene.add(m); debris.push(d);
}
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    if (d.life <= 0) { scene.remove(d.m); debris.splice(i, 1); continue; }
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
// electric crackle: a jagged little arc of sparks
function zapArc(x, y, z, len, color = 0x9af4ff) {
  const c = tmpC.set(color);
  let px = x, py = y, pz = z;
  const a = rand(0, Math.PI * 2);
  for (let i = 0; i < 6; i++) {
    px += Math.cos(a) * len / 6 + rand(-0.08, 0.08); pz += Math.sin(a) * len / 6 + rand(-0.08, 0.08); py += rand(-0.06, 0.1);
    glow.emit(px, py, pz, 0, 0, 0, rand(0.08, 0.16), 0.16, 0.05, c.r, c.g, c.b, 1, 0, 0);
  }
}

// ---------------------------------------------------------------- materials
const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const phong = (color, opts = {}) => new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 70, specular: 0x9aa8c0, ...opts });

// a soft round shadow under people, robots and things that float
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

// ---------------------------------------------------------------- the floor and the space around it
{
  // steel deck plates, two units square, with seams and rivets
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2a3242'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 36 + hash(i, j) * 10;
    g.fillStyle = `rgb(${v - 4},${v + 2},${v + 16})`;
    g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
  }
  g.strokeStyle = '#141a24'; g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  g.fillStyle = '#56627a';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const [dx, dy] of [[8, 8], [56, 8], [8, 56], [56, 56]]) { g.beginPath(); g.arc(i * 64 + dx, j * 64 + dy, 2, 0, 7); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(RW / 4, RH / 4);
  tex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, RH).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ map: tex, shininess: 40, specular: 0x3a4660 }));
  floor.renderOrder = -2;
  scene.add(floor);
  // outside the room: a dark pit with a faint grid
  const g2 = document.createElement('canvas'); g2.width = g2.height = 64;
  const x = g2.getContext('2d');
  x.fillStyle = '#05070d'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#0b111d'; x.lineWidth = 2; x.strokeRect(0, 0, 64, 64);
  const t2 = new THREE.CanvasTexture(g2); t2.colorSpace = THREE.SRGBColorSpace; t2.wrapS = t2.wrapT = THREE.RepeatWrapping; t2.repeat.set(40, 40);
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t2 }));
  pit.position.y = -2.5; pit.renderOrder = -3;
  scene.add(pit);
  // the corridors beyond the doors
  const corr = new THREE.MeshPhongMaterial({ color: 0x1a202c, shininess: 20, flatShading: true });
  for (const z of [HH + WT + 2, -HH - WT - 2]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(DOOR + 0.2, 0.1, 4).translate(0, -0.05, 0), corr);
    m.position.z = z; m.name = z > 0 ? 'southCorr' : 'northCorr';
    scene.add(m);
  }
}
const northCorr = scene.getObjectByName('northCorr');

// ---------------------------------------------------------------- walls
// Walls are bevelled blocks of dark metal: the bevels catch the light of every
// shot, spark and explosion. A live strip runs along the top and the floor
// glows faintly around them.
const wallMat = new THREE.MeshPhongMaterial({ color: 0x3c475e, specular: 0xb8c8e8, shininess: 90, flatShading: true });
const liveMat = additive(0x7ae8ff, 0.9);
const doorLiveMat = additive(0xffb040, 0.9);
const haloTex = (() => {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = Math.abs((i + 0.5) / S * 2 - 1), v = Math.abs((j + 0.5) / S * 2 - 1);
    const a = Math.pow(clamp((1 - Math.max(u, v)) * 3, 0, 1), 1.6);
    const o = (j * S + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
})();
const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, color: 0x30b8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
function wallMesh(r, live = liveMat, halo = true) {
  const b = 0.07, w = r.x1 - r.x0, d = r.z1 - r.z0;
  const shape = new THREE.Shape();
  shape.moveTo(r.x0 + b, -(r.z1 - b)); shape.lineTo(r.x1 - b, -(r.z1 - b)); shape.lineTo(r.x1 - b, -(r.z0 + b)); shape.lineTo(r.x0 + b, -(r.z0 + b)); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: WH - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, b, 0);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, wallMat));
  const strip = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.05, w - 0.16), 0.03, Math.max(0.05, d - 0.16)), live);
  strip.position.set((r.x0 + r.x1) / 2, WH + 0.01, (r.z0 + r.z1) / 2);
  g.add(strip);
  if (halo) {
    const h = new THREE.Mesh(new THREE.PlaneGeometry(w + 1.0, d + 1.0).rotateX(-Math.PI / 2), haloMat);
    h.position.set((r.x0 + r.x1) / 2, 0.012, (r.z0 + r.z1) / 2); h.renderOrder = 0;
    g.add(h);
  }
  return g;
}
const disposeTree = o => o.traverse(c => { if (c.geometry && c.geometry !== shadowGeo && c.geometry !== chunkGeo && c.geometry !== debrisGeo && !c.userData.sharedGeo) c.geometry.dispose(); });

// ---------------------------------------------------------------- the player
// A person in a light armoured suit and a helmet with a cyan visor, carrying a
// blaster in both hands. Faces north at rest (-z). Built from jointed parts so
// the legs and arms can swing as they walk.
function buildPlayer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const suit = phong(0x34405a, { shininess: 40 }), plate = phong(0xc4cede), dark = phong(0x22283a, { shininess: 30 });
  const accent = phong(0x26c0f0, { emissive: 0x0a3a50 });
  const visor = new THREE.MeshPhongMaterial({ color: 0x0a2a40, emissive: 0x1890c0, specular: 0xffffff, shininess: 120, flatShading: true });
  const hips = new THREE.Group(); hips.position.y = 0.62; body.add(hips);
  hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.2), dark));
  // legs: a thigh from the hip, a shin from the knee, a boot
  const legs = [];
  for (const s of [-1, 1]) {
    const thigh = new THREE.Group(); thigh.position.set(s * 0.1, -0.04, 0); hips.add(thigh);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.3, 0.15), suit); t.position.y = -0.15; thigh.add(t);
    const knee = new THREE.Group(); knee.position.y = -0.3; thigh.add(knee);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.27, 0.13), plate); sh.position.y = -0.13; knee.add(sh);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.24), dark); boot.position.set(0, -0.27, -0.04); knee.add(boot);
    legs.push({ thigh, knee });
  }
  // upper body
  const torso = new THREE.Group(); torso.position.y = 0.66; body.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.22), plate); chest.position.y = 0.2; torso.add(chest);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.18), suit); belly.position.y = 0.02; torso.add(belly);
  const light = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.02), accent); light.position.set(0, 0.25, -0.12); torso.add(light);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.12), dark); pack.position.set(0, 0.2, 0.16); torso.add(pack);
  const head = new THREE.Group(); head.position.y = 0.5; torso.add(head);
  const helm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), plate); helm.scale.set(1, 1.08, 1.05); head.add(helm);
  const v = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.06), visor); v.position.set(0, 0.01, -0.13); head.add(v);
  // arms: both hold the blaster out in front
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.25, 0.33, 0); torso.add(sh);
    const up = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.11), suit); up.position.y = -0.11; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.22; sh.add(el);
    const fo = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.1), plate); fo.position.y = -0.1; el.add(fo);
    arms.push({ sh, el, s });
  }
  const gun = new THREE.Group(); gun.position.set(0.05, 0.12, -0.3); torso.add(gun);
  gun.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.34), dark));
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.18, 6).rotateX(Math.PI / 2), plate); barrel.position.z = -0.24; gun.add(barrel);
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.03), accent); muzzle.position.set(0, 0.06, -0.08); gun.add(muzzle);
  body.scale.setScalar(1.4);
  g.userData = { body, hips, torso, head, legs, arms, gun };
  return g;
}

// ---------------------------------------------------------------- robots
// Boxy walkers with one red visor. They plod straight at you and don't look
// where they're going.
const robotMats = {
  bodies: Object.fromEntries(Object.entries(RTYPES).map(([k, t]) => [k, phong(t.color)])), dark: phong(0x4a3c34, { shininess: 40 }), steel: phong(0x8a94a8),
  visor: new THREE.MeshBasicMaterial({ color: 0x401010 }),
};
const robotGeos = {
  torso: new THREE.BoxGeometry(0.56, 0.44, 0.36), chest: new THREE.BoxGeometry(0.3, 0.16, 0.05),
  head: new THREE.BoxGeometry(0.36, 0.26, 0.3), visor: new THREE.BoxGeometry(0.28, 0.07, 0.04),
  ant: new THREE.CylinderGeometry(0.015, 0.015, 0.2, 4), antTip: new THREE.OctahedronGeometry(0.04, 0),
  leg: new THREE.BoxGeometry(0.14, 0.42, 0.16), foot: new THREE.BoxGeometry(0.18, 0.07, 0.26),
  arm: new THREE.BoxGeometry(0.11, 0.38, 0.12), hip: new THREE.BoxGeometry(0.44, 0.1, 0.22),
  cannon: new THREE.CylinderGeometry(0.05, 0.06, 0.22, 6), dome: new THREE.SphereGeometry(0.12, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
};
function buildRobot(type) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const Gm = robotGeos, T = RTYPES[type], M = { ...robotMats, body: robotMats.bodies[type] };
  const legs = [], arms = [];
  const hip = new THREE.Mesh(Gm.hip, M.dark); hip.position.y = 0.46; body.add(hip);
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(s * 0.14, 0.46, 0);
    const l = new THREE.Mesh(Gm.leg, M.steel); l.position.y = -0.21; piv.add(l);
    const f = new THREE.Mesh(Gm.foot, M.dark); f.position.set(0, -0.42, -0.04); piv.add(f);
    body.add(piv); legs.push(piv);
  }
  const torso = new THREE.Group(); torso.position.y = 0.72; body.add(torso);
  torso.add(new THREE.Mesh(Gm.torso, M.body));
  const chest = new THREE.Mesh(Gm.chest, M.dark); chest.position.set(0, 0.02, -0.19); torso.add(chest);
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(s * 0.35, 0.16, 0);
    const a = new THREE.Mesh(Gm.arm, M.steel); a.position.y = -0.18; piv.add(a);
    // the ones that shoot carry a cannon on the right arm
    if (T.shoots && s > 0) { const c = new THREE.Mesh(Gm.cannon, M.dark); c.position.y = -0.42; piv.add(c); }
    torso.add(piv); arms.push(piv);
  }
  const head = new THREE.Group(); head.position.y = 0.36; torso.add(head);
  head.add(new THREE.Mesh(Gm.head, M.body));
  const v = new THREE.Mesh(Gm.visor, M.visor); v.position.set(0, 0.02, -0.16); head.add(v);
  const ant = new THREE.Mesh(Gm.ant, M.dark); ant.position.set(0.1, 0.22, 0); head.add(ant);
  const tip = new THREE.Mesh(Gm.antTip, M.visor); tip.position.set(0.1, 0.33, 0); head.add(tip);
  // the smart ones have a sensor dome on top
  if (T.smart) { const d = new THREE.Mesh(Gm.dome, M.body); d.position.set(-0.05, 0.13, 0); d.scale.set(1.2, 0.9, 1.1); head.add(d); }
  body.scale.setScalar(1.25);
  g.add(blobShadow(1.2));
  g.traverse(c => { if (c.isMesh) c.userData.sharedGeo = true; });
  g.userData = { body, torso, head, legs, arms };
  return g;
}

// ---------------------------------------------------------------- the Master Robot
// A great dark faceted head with burning eyes and a ring of blades. It floats
// above the walls and goes straight through them. Its red glow lights up
// everything it passes.
function buildMaster() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const chrome = phong(0x2a2c38, { shininess: 140, specular: 0xffc0c8 });
  const plate = phong(0x5a1a24, { shininess: 90, specular: 0xff8090 });
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 0), chrome);
  skull.scale.set(1.15, 0.95, 1); body.add(skull);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.5), plate);
  brow.position.set(0, 0.22, -0.62); brow.rotation.x = 0.3; body.add(brow);
  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.32, 0.4, 6), plate);
  jaw.position.set(0, -0.62, -0.18); body.add(jaw);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3040 });
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), eyeMat);
    e.scale.set(1.5, 0.7, 0.6); e.position.set(s * 0.36, 0.04, -0.82); body.add(e);
    const eg = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), additive(0xff2030, 0.35));
    eg.position.copy(e.position); body.add(eg); eyes.push(eg);
  }
  // a ring of blades that turns around it
  const ring = new THREE.Group(); body.add(ring);
  const blade = new THREE.ConeGeometry(0.12, 0.5, 4).rotateZ(-Math.PI / 2);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, b = new THREE.Mesh(blade, chrome);
    b.position.set(Math.cos(a) * 1.25, 0, Math.sin(a) * 1.25); b.rotation.y = -a; ring.add(b);
  }
  const torus = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.05, 4, 24).rotateX(Math.PI / 2), plate);
  ring.add(torus);
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.6, 14, 10), additive(0xff1030, 0.12));
  body.add(aura);
  g.add(blobShadow(3.2));
  g.userData = { body, ring, eyes, aura };
  return g;
}

// ---------------------------------------------------------------- power-ups
const POWER = {
  time: { color: 0xffc23a, label: '+5 SECONDS' },
  weapon: { color: 0x50e8ff },
};
function buildPowerup(type) {
  const P = POWER[type], g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const mat = phong(P.color, { emissive: new THREE.Color(P.color).multiplyScalar(0.35) });
  if (type === 'time') {          // a clock face: a ring with two hands
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.07, 4, 14), mat));
    const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.06), mat); h1.position.y = 0.11; spin.add(h1);
    const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), mat); h2.position.x = 0.08; spin.add(h2);
  } else {                        // a crystal in a ring
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), mat); c.scale.y = 1.4; spin.add(c);
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.05, 4, 14).rotateX(Math.PI / 2), mat));
  }
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), additive(P.color, 0.18));
  g.add(halo);
  g.add(blobShadow(0.9));
  g.userData = { spin, halo };
  return g;
}

// ---------------------------------------------------------------- weapons
// [angle off the nose, sideways offset] for each bolt in a volley
const WEAPONS = [null,
  { name: 'BLASTER', cd: 0.26, shots: [[0, 0]] },
  { name: 'TWIN', cd: 0.24, shots: [[0, -0.2], [0, 0.2]] },
  { name: 'SPREAD', cd: 0.24, shots: [[-0.2, 0], [0, 0], [0.2, 0]] },
  { name: 'STORM', cd: 0.14, shots: [[-0.22, 0], [0, -0.14], [0, 0.14], [0.22, 0]] },
];
const BOLT_V = 19;
const boltGeo = new THREE.BoxGeometry(0.07, 0.07, 0.62);
const boltHaloGeo = new THREE.BoxGeometry(0.2, 0.2, 0.8);
const boltMat = additive(0xe8ffff), boltHaloMat = additive(0x2ab0ff, 0.5);

// ---------------------------------------------------------------- audio (synthesized)
let actx = null, master = null, noiseBuf = null, muted = store.get('overclock.mute') === '1';
function initAudio() {
  if (actx) { if (actx.state === 'suspended' && !G.paused && !document.hidden) actx.resume(); return; }
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = actx.createGain(); master.gain.value = muted ? 0 : 0.55; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (G.dread && G.state === 'play') startDread();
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
let sparkT = 0;
const sfx = {
  shot: w => tone('square', 900 + w * 120, 2200, 0.05, 0.014),
  wallHit: () => { const t = performance.now(); if (t - sparkT < 50) return; sparkT = t; noise(0.07, 0.05, 'highpass', 4000, 2000, 1); },
  robot: () => { noise(0.3, 0.24, 'lowpass', 3000, 200, 1); tone('square', 320, 60, 0.25, 0.06); },
  zap: () => { noise(0.35, 0.22, 'bandpass', 3800, 900, 3); tone('sawtooth', 120, 90, 0.3, 0.07); tone('square', 1800, 300, 0.12, 0.03); },
  plod: (n, k) => { const f = n % 2 ? 72 : 64; tone('triangle', f * 2, f, 0.09, 0.06 + k * 0.08); noise(0.04, 0.03 + k * 0.03, 'bandpass', 900, 600, 4); },
  tick: () => tone('square', 1760, 1760, 0.04, 0.035),
  beat: () => { tone('sine', 62, 38, 0.2, 0.42); tone('sine', 58, 36, 0.18, 0.28, 0.2); },
  materialize: () => { noise(1.6, 0.18, 'bandpass', 200, 3000, 4); tone('sawtooth', 40, 90, 1.5, 0.12); tone('sine', 1200, 300, 1.2, 0.03); },
  growl: () => { tone('sawtooth', 70, 45, 0.9, 0.14); noise(0.8, 0.1, 'lowpass', 600, 100); },
  banish: () => { tone('sawtooth', 90, 30, 0.9, 0.12); noise(0.9, 0.12, 'bandpass', 2400, 120, 3); },
  boom: () => { noise(1.1, 0.4, 'lowpass', 2600, 60); tone('sine', 140, 28, 0.9, 0.4); tone('sawtooth', 300, 40, 0.6, 0.06); },
  fry: () => { noise(0.6, 0.3, 'bandpass', 4200, 700, 2); tone('sawtooth', 110, 55, 0.6, 0.12); },
  open: () => { [0, 0.1, 0.2, 0.34].forEach((w, i) => tone('square', [523, 659, 784, 1047][i], [523, 659, 784, 1047][i], 0.14, 0.05, w)); },
  power: () => { [0, 0.06, 0.12, 0.18].forEach((w, i) => tone('square', [660, 880, 1100, 1320][i], [660, 880, 1100, 1320][i], 0.08, 0.045, w)); },
  time: () => { [0, 0.08, 0.16].forEach((w, i) => tone('triangle', [1047, 1319, 1568][i], [1047, 1319, 1568][i], 0.18, 0.08, w)); },
  start: () => { [0, 0.09, 0.18].forEach((w, i) => tone('triangle', [392, 523, 659][i], [392, 523, 659][i], 0.16, 0.08, w)); },
  step: n => noise(0.05, 0.035, 'bandpass', n % 2 ? 700 : 560, 300, 3),
  enemyShot: () => { tone('square', 420, 160, 0.22, 0.05); tone('sine', 900, 400, 0.15, 0.03); },
  aim: () => tone('triangle', 500, 900, 0.3, 0.03),
  whoosh: () => noise(0.6, 0.15, 'bandpass', 400, 2400, 2),
  shut: () => { tone('square', 140, 70, 0.15, 0.08); noise(0.12, 0.1, 'lowpass', 900, 200); },
};
// the dread: a low dissonant drone and a high whine, under a heartbeat that quickens
let dreadNodes = null;
function startDread() {
  if (!actx || dreadNodes) return;
  const t = actx.currentTime, out = actx.createGain();
  out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.5, t + 2.5); out.connect(master);
  const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 7; lp.connect(out);
  const nodes = [];
  const lfo = actx.createOscillator(), lfoG = actx.createGain();
  lfo.frequency.value = 0.27; lfoG.gain.value = 170; lfo.connect(lfoG); lfoG.connect(lp.frequency); nodes.push(lfo);
  for (const [f, type, v] of [[41.2, 'sawtooth', 0.35], [43.65, 'sawtooth', 0.3], [61.7, 'triangle', 0.25], [82.4, 'square', 0.06]]) {
    const o = actx.createOscillator(), gn = actx.createGain();
    o.type = type; o.frequency.value = f; gn.gain.value = v; o.connect(gn); gn.connect(lp); nodes.push(o);
  }
  const hi = actx.createGain(); hi.gain.value = 0.02; hi.connect(out);
  for (const f of [622.3, 880, 932.3]) {
    const o = actx.createOscillator(), vib = actx.createOscillator(), vg = actx.createGain();
    o.type = 'sine'; o.frequency.value = f; vib.frequency.value = 4 + Math.random() * 2; vg.gain.value = f * 0.012;
    vib.connect(vg); vg.connect(o.frequency); o.connect(hi); nodes.push(o, vib);
  }
  for (const n of nodes) n.start(t);
  dreadNodes = { out, nodes };
}
function stopDread() {
  if (!dreadNodes || !actx) { dreadNodes = null; return; }
  const t = actx.currentTime, { out, nodes } = dreadNodes;
  out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t); out.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  for (const n of nodes) n.stop(t + 0.6);
  dreadNodes = null;
}
function setMuted(m) {
  muted = m; store.set('overclock.mute', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
  $('mute').style.opacity = m ? 0.4 : 1;
}

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', paused: false, t: 0, stateT: 0, score: 0, room: 1, lives: 3, weapon: 1,
  best: +(store.get('overclock.best') || 0),
  timer: 30, dread: false, dreadT: 0, beatT: 0, fireCD: 0, shake: 0, plodT: 0, plodN: 0,
  wake: 0, cleared: false, shutter: 0, def: null,
};
const player = { x: 0, z: START_Z, vx: 0, vz: 0, yaw: 0, yawRate: 0, fx: 0, fz: -1, alive: true, group: buildPlayer(), shadow: blobShadow(1.2), walk: 0, stepN: 0, accel: 0 };
scene.add(player.group); scene.add(player.shadow);
let robots = [], bolts = [], powerups = [], solids = [], liveWalls = [], shots = [];
let masterBot = null;
const roomGroup = new THREE.Group(); scene.add(roomGroup);
let barrier = null, shutterMesh = null, exitGlow = null, exitArrows = [];

const outerRects = exitX => ({
  fixed: [
    { x0: -HW - WT, x1: -HW, z0: -HH - WT, z1: HH + WT },
    { x0: HW, x1: HW + WT, z0: -HH - WT, z1: HH + WT },
    { x0: -HW, x1: exitX - DOOR / 2, z0: -HH - WT, z1: -HH },
    { x0: exitX + DOOR / 2, x1: HW, z0: -HH - WT, z1: -HH },
    { x0: -HW, x1: -DOOR / 2, z0: HH, z1: HH + WT },
    { x0: DOOR / 2, x1: HW, z0: HH, z1: HH + WT },
  ],
  barrier: { x0: exitX - DOOR / 2, x1: exitX + DOOR / 2, z0: -HH - WT, z1: -HH },
  shutter: { x0: -DOOR / 2, x1: DOOR / 2, z0: HH, z1: HH + WT },
});

// build the room's walls and doors from a layout
function buildRoom(def) {
  disposeTree(roomGroup);
  roomGroup.clear();
  const o = outerRects(def.exitX);
  liveWalls = [...o.fixed, ...def.walls];
  for (const r of liveWalls) roomGroup.add(wallMesh(r));
  // the exit: a crackling red barrier until the room is clear
  barrier = new THREE.Group();
  const bm = new THREE.Mesh(new THREE.PlaneGeometry(DOOR, WH), new THREE.MeshBasicMaterial({ color: 0xff2a40, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  bm.position.set(def.exitX, WH / 2, -HH - WT / 2); barrier.add(bm);
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(DOOR, 0.03, 0.03), additive(0xff6070, 0.9));
    line.position.set(def.exitX, 0.2 + i * 0.38, -HH - WT / 2); barrier.add(line);
  }
  barrier.userData = { o: o.barrier, mat: bm.material };
  roomGroup.add(barrier);
  exitGlow = new THREE.Mesh(new THREE.PlaneGeometry(DOOR + 1.4, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: haloTex, color: 0x40ff90, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  exitGlow.position.set(def.exitX, 0.015, -HH + 0.3);
  roomGroup.add(exitGlow);
  exitArrows = [];
  const arrowGeo = new THREE.BufferGeometry();
  arrowGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0.2, 0, 0, -0.3, 0.5, 0, 0.2, 0.5, 0, 0.42, 0, 0, -0.08, -0.5, 0, 0.42], 3));
  arrowGeo.setIndex([0, 1, 4, 0, 4, 5, 1, 2, 3, 1, 3, 4]);
  for (let i = 0; i < 3; i++) {
    const a = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0x40ff90, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    a.position.set(def.exitX, 0.02, -HH + 1.0 + i * 0.75); roomGroup.add(a); exitArrows.push(a);
  }
  // the entrance: an amber shutter that rises behind you
  shutterMesh = wallMesh(o.shutter, doorLiveMat, false);
  roomGroup.add(shutterMesh);
  northCorr.position.x = def.exitX;
  G.shutterRect = o.shutter; G.barrierRect = o.barrier;
}
function updateSolids() {
  solids = liveWalls.slice();
  if (!G.cleared) solids.push(G.barrierRect);
  if (G.shutter > 0.5) solids.push(G.shutterRect);
  // which spots on the route grid a robot can stand on without touching a wall
  for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) {
    const x = -HW + (i + 0.5) * NC, z = -HH + (j + 0.5) * NC;
    let b = false;
    for (const w of solids) if (circleHitsRect(w, x, z, ROBOT_R + 0.1)) { b = true; break; }
    navBlocked[j * NW + i] = b ? 1 : 0;
  }
  navT = 0;
}

// ---------------------------------------------------------------- how the smart robots find you
// The room is cut into half-unit squares. Every fifth of a second the game works
// out, for every square, how many steps it is from the player without crossing
// a wall. A smart robot steps to whichever neighbouring square is closer.
const NC = 0.5, NW = Math.round(RW / NC), NH = Math.round(RH / NC);
const navBlocked = new Uint8Array(NW * NH), navDist = new Int16Array(NW * NH);
const navQ = new Int32Array(NW * NH);
let navT = 0;
const navCell = (x, z) => clamp(Math.floor((z + HH) / NC), 0, NH - 1) * NW + clamp(Math.floor((x + HW) / NC), 0, NW - 1);
const NB8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function buildNav() {
  navDist.fill(-1);
  // flood outward from the player's square, one step at a time
  const start = navCell(player.x, player.z);
  navDist[start] = 0;
  let head = 0, tail = 0;
  navQ[tail++] = start;
  while (head < tail) {
    const c = navQ[head++], i = c % NW, j = (c / NW) | 0, d = navDist[c];
    for (const [di, dj] of NB8) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= NW || nj >= NH) continue;
      const n = nj * NW + ni;
      if (navBlocked[n] || navDist[n] >= 0) continue;
      if (di && dj && (navBlocked[j * NW + ni] || navBlocked[nj * NW + i])) continue;   // no cutting corners
      navDist[n] = d + 1; navQ[tail++] = n;
    }
  }
}
// is the straight line between two points clear of walls, for something this wide?
function lineClear(x0, z0, x1, z1, rad) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 0.2));
  for (let k = 0; k <= n; k++) {
    const x = lerp(x0, x1, k / n), z = lerp(z0, z1, k / n);
    for (const w of solids) if (circleHitsRect(w, x, z, rad)) return false;
  }
  return true;
}
const hitsSolid = (x, z, rad) => solids.some(w => circleHitsRect(w, x, z, rad));

function clearActors() {
  for (const r of robots) scene.remove(r.m);
  for (const b of bolts) scene.remove(b.m);
  for (const p of powerups) scene.remove(p.m);
  for (const o of shots) scene.remove(o.m);
  robots = []; bolts = []; powerups = []; shots = [];
  if (masterBot) { scene.remove(masterBot.m); masterBot = null; }
  glow.clear(); smoke.clear();
  for (const d of debris) scene.remove(d.m);
  debris.length = 0; flashes.length = 0;
}

// put a room in play: walls, robots and power-ups, with the player about to walk in
function startRoom(def) {
  clearActors();
  G.def = def; G.cleared = false; G.shutter = 0;
  buildRoom(def);
  for (const p of def.robots) {
    const type = p.type || 'walker', m = buildRobot(type);
    const r = { x: p.x, z: p.z, type, T: RTYPES[type], yaw: rand(-0.4, 0.4), phase: rand(0, 6), seed: rand(0, 100), m, step: 0, cd: rand(1.8, 3.2), aim: 0 };
    m.position.set(r.x, 0, r.z); m.rotation.y = r.yaw;
    scene.add(m); robots.push(r);
  }
  for (const p of def.pows) {
    const type = G.weapon >= 4 || (Math.random() < 0.45 && def.n > 1) ? 'time' : 'weapon';
    const m = buildPowerup(type);
    m.position.set(p.x, 0, p.z); scene.add(m);
    powerups.push({ type, x: p.x, z: p.z, m, t: rand(0, 6) });
  }
  G.timer = def.time; G.dread = false; G.dreadT = 0; stopDread();
  G.wake = 0; G.fireCD = 0.4; G.plodT = 0;
  robotMats.visor.color.setHex(0x401010);
  player.x = 0; player.z = HH + 2.2; player.vx = 0; player.vz = -SPEED * 0.6; player.yaw = 0; player.fx = 0; player.fz = -1;
  player.alive = true; player.group.visible = true; player.shadow.visible = true;
  updateSolids();
}

function startGame() {
  initAudio();
  G.score = 0; G.room = 1; G.lives = 3; G.weapon = 1;
  const def = G.def && G.state === 'title' ? G.def : genRoom(1);
  startRoom(def);
  G.state = 'enter'; G.stateT = 0;
  $('titlescreen').classList.add('hidden'); $('overscreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  banner('ROOM 1', 'CLEAR THE ROOM');
  sfx.start();
  drawLives(); drawWeapon();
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
function drawWeapon() { $('weapon').textContent = WEAPONS[G.weapon].name; }
function gameOver() {
  G.state = 'over'; G.stateT = 0;
  stopDread();
  const score = G.score, isBest = score > G.best;
  if (isBest) { G.best = score; store.set('overclock.best', String(score)); }
  $('finalscore').textContent = score.toLocaleString();
  $('newbest').classList.toggle('hidden', !isBest);
  $('overinfo').textContent = `ROOM ${G.room} · BEST ${G.best.toLocaleString()}`;
  $('overtap').style.visibility = 'hidden';
  $('overscreen').classList.remove('hidden');
  $('hud').classList.add('hidden');
}
function showTitle() {
  $('titlebest').textContent = G.best ? `BEST ${G.best.toLocaleString()}` : '';
}
const fade = on => $('fade').classList.toggle('on', on);

// ---------------------------------------------------------------- input
// Touch anywhere and push: a stick appears under your thumb, and the player walks
// the way you push it, breaking into a run the further you push. They keep facing the last
// way you pushed, and their blaster fires that way on its own.
const keys = new Set();
let stick = null;
const STICK_R = 46;
function isUI(e) { return e.target.closest && e.target.closest('button, a'); }
window.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  initAudio();
  if (stick) return;
  stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0, t: performance.now(), moved: 0 };
  if (G.state === 'play' || G.state === 'enter') showStick();
});
window.addEventListener('pointermove', e => {
  if (!stick || e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const L = Math.hypot(dx, dy);
  stick.moved = Math.max(stick.moved, L);
  // drag past the rim and the stick follows the thumb
  if (L > STICK_R) { stick.ox += dx * (1 - STICK_R / L); stick.oy += dy * (1 - STICK_R / L); dx *= STICK_R / L; dy *= STICK_R / L; }
  stick.dx = dx; stick.dy = dy;
  if (!$('stick').classList.contains('hidden')) showStick();
});
function endStick(e) {
  if (!stick || e.pointerId !== stick.id) return;
  const quick = stick.moved < 14 && performance.now() - stick.t < 320;
  stick = null;
  $('stick').classList.add('hidden');
  if (quick) tap();
}
window.addEventListener('pointerup', endStick);
window.addEventListener('pointercancel', e => { if (stick && e.pointerId === stick.id) { stick = null; $('stick').classList.add('hidden'); } });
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
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if ((k === ' ' || k === 'enter') && !e.repeat) tap();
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
  if (p) { stick = null; $('stick').classList.add('hidden'); }
  if (actx) p ? actx.suspend() : actx.resume();
}
// a phone keeps a hidden page's sound playing: go silent on every screen while hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { setPaused(true); if (actx) actx.suspend(); }
  else if (actx && !G.paused) actx.resume();
});
window.addEventListener('pagehide', () => { if (actx) actx.suspend(); });

// what the player is asking for: a direction and how hard (0 to 1)
function readInput() {
  let x = 0, z = 0;
  if (keys.has('arrowleft') || keys.has('a')) x -= 1;
  if (keys.has('arrowright') || keys.has('d')) x += 1;
  if (keys.has('arrowup') || keys.has('w')) z -= 1;
  if (keys.has('arrowdown') || keys.has('s')) z += 1;
  if (x || z) { const L = Math.hypot(x, z); return { x: x / L, z: z / L, m: 1 }; }
  if (stick) {
    const L = Math.hypot(stick.dx, stick.dy);
    if (L > 7) return { x: stick.dx / L, z: stick.dy / L, m: clamp((L - 7) / (STICK_R - 14), 0.15, 1) };
  }
  return { x: 0, z: 0, m: 0 };
}

// ---------------------------------------------------------------- firing
function fire() {
  const W = WEAPONS[G.weapon];
  G.fireCD = W.cd;
  const fx = player.fx, fz = player.fz, px = -fz, pz = fx;
  const nx = player.x + fx * 0.75, nz = player.z + fz * 0.75;
  for (const [a, off] of W.shots) {
    const c = Math.cos(a), s = Math.sin(a);
    const dx = fx * c - fz * s, dz = fx * s + fz * c;
    const core = new THREE.Mesh(boltGeo, boltMat), halo = new THREE.Mesh(boltHaloGeo, boltHaloMat);
    core.add(halo); core.renderOrder = 3;
    const x = nx + px * off, z = nz + pz * off;
    core.position.set(x, GUN_Y, z); core.rotation.y = Math.atan2(-dx, -dz);
    scene.add(core);
    bolts.push({ x, z, dx, dz, m: core, life: 1.6 });
  }
  glow.emit(nx, GUN_Y, nz, fx * 2, 0, fz * 2, 0.1, 0.7, 0.2, 0.6, 0.95, 1, 1, 0, 0);
  flash(nx, nz, 0x60e0ff, 6, 3.5, 0.08, GUN_Y + 0.3);
  player.recoil = 1;
  sfx.shot(G.weapon);
}

// ---------------------------------------------------------------- what happens
function killRobot(r, byWall) {
  scene.remove(r.m);
  robots.splice(robots.indexOf(r), 1);
  G.score += r.T.pts;
  const y = 0.7;
  if (byWall) {
    // fried on a live wall: a white-blue electric burst
    burst(r.x, y, r.z, 0x9af4ff, 30, 8, 0.4); burst(r.x, y, r.z, 0xffffff, 10, 4, 0.3);
    for (let i = 0; i < 4; i++) zapArc(r.x, rand(0.3, 1.1), r.z, rand(0.6, 1.2));
    flash(r.x, r.z, 0x80e8ff, 40, 7, 0.5);
    smokePuff(r.x, 0.6, r.z, 5);
    sfx.zap();
  } else {
    burst(r.x, y, r.z, r.T.spark, 30, 8, 0.45); burst(r.x, y, r.z, 0xffffff, 8, 4, 0.3);
    flash(r.x, r.z, r.T.spark, 40, 7, 0.45);
    smokePuff(r.x, 0.6, r.z, 3);
    sfx.robot();
  }
  for (let i = 0; i < 8; i++) spawnDebris(r.x, y, r.z, [r.T.color, 0x8a94a8, 0x4a3c34][i % 3], rand(0.08, 0.16), 6, i % 2 === 0);
  G.shake = Math.max(G.shake, 0.1);
  if (!robots.length && G.state === 'play' && !G.cleared) roomCleared();
}
function roomCleared() {
  G.cleared = true;
  updateSolids();
  banner('ROOM CLEAR', 'EXIT OPEN · BEAT THE CLOCK');
  sfx.open();
  const bx = G.def.exitX;
  burst(bx, 0.6, -HH - WT / 2, 0xff4060, 24, 5, 0.35);
  flash(bx, -HH, 0x40ff90, 40, 8, 0.8);
}
function killPlayer(cause) {
  if (!player.alive) return;
  player.alive = false; player.group.visible = false; player.shadow.visible = false;
  G.lives--;
  const { x, z } = player;
  burst(x, GUN_Y, z, 0x60e0ff, 40, 10, 0.45);
  burst(x, GUN_Y, z, 0xffb040, 30, 7, 0.4);
  if (cause === 'wall') { for (let i = 0; i < 6; i++) zapArc(x, rand(0.2, 1), z, rand(0.6, 1.4)); sfx.fry(); }
  smokePuff(x, GUN_Y, z, 10, 1.1);
  for (let i = 0; i < 14; i++) spawnDebris(x, GUN_Y, z, [0xc4cede, 0x34405a, 0x22283a][i % 3], rand(0.07, 0.15), 7);
  flash(x, z, 0xffa040, 90, 10, 0.9);
  G.shake = 0.6;
  sfx.boom();
  G.state = 'dead'; G.stateT = 0;
  drawLives();
}
function spawnMaster() {
  const m = buildMaster();
  // it takes shape where you came in, or, if you're still close by, at the point of the room furthest from you
  let x = 0, z = HH - 0.8;
  if (Math.hypot(player.x - x, player.z - z) < 7) {
    let bd = -1;
    for (const [cx, cz] of [[-HW + 1.5, -HH + 1.5], [HW - 1.5, -HH + 1.5], [-HW + 1.5, 0], [HW - 1.5, 0], [-HW + 1.5, HH - 1.5], [HW - 1.5, HH - 1.5]]) {
      const d = Math.hypot(player.x - cx, player.z - cz);
      if (d > bd) { bd = d; x = cx; z = cz; }
    }
  }
  m.position.set(x, 1.5, z); m.scale.setScalar(0.01);
  scene.add(m);
  masterBot = { x, z, t: 0, speed: 2.1 + Math.min(G.room, 15) * 0.06, m, out: 0 };
  sfx.materialize();
  banner('MASTER ROBOT', 'IT COMES THROUGH WALLS', true);
}
function takePowerup(p) {
  const P = POWER[p.type];
  if (p.type === 'time') {
    // 5 more seconds, but never more than the room started with
    G.timer = Math.min(G.def.time, G.timer + 5);
    // turning the clock back sends the Master Robot away
    if (G.dread) {
      G.dread = false; G.dreadT = 0; stopDread();
      if (masterBot) { masterBot.out = 0.001; sfx.banish(); }
    }
    banner(P.label);
    sfx.time();
  } else {
    G.weapon = Math.min(4, G.weapon + 1);
    drawWeapon();
    banner(WEAPONS[G.weapon].name);
    sfx.power();
  }
  burst(p.x, GUN_Y, p.z, P.color, 30, 6, 0.35);
  flash(p.x, p.z, P.color, 40, 6, 0.5);
}

// ---------------------------------------------------------------- update
function updatePlayer(dt, st) {
  const sg = player.group, body = sg.userData.body;
  let inp = { x: 0, z: 0, m: 0 };
  if (st === 'play' && player.alive) inp = readInput();
  let wvx = inp.x * inp.m * SPEED, wvz = inp.z * inp.m * SPEED;
  if (st === 'enter') { wvx = 0; wvz = -SPEED * 0.55; }
  if (st === 'exit') { wvx = 0; wvz = -SPEED * 0.8; }
  if (st === 'title') { wvx = 0; wvz = 0; }
  const k = 1 - Math.exp(-dt * 10);
  const ovx = player.vx, ovz = player.vz;
  player.vx += (wvx - player.vx) * k; player.vz += (wvz - player.vz) * k;
  // forward acceleration, for the dip
  const sp = Math.hypot(player.vx, player.vz);
  const acc = ((player.vx - ovx) * player.fx + (player.vz - ovz) * player.fz) / Math.max(dt, 1e-4);
  player.accel += (acc - player.accel) * (1 - Math.exp(-dt * 8));
  if (player.alive) { player.x += player.vx * dt; player.z += player.vz * dt; }
  if (inp.m > 0) { player.fx = inp.x; player.fz = inp.z; }
  if (st === 'enter' || st === 'exit') { player.fx = 0; player.fz = -1; }
  // turn toward where it faces; bank into the turn and dip the nose as it speeds up
  const want = Math.atan2(-player.fx, -player.fz);
  const d = angDiff(player.yaw, want), turn = d * (1 - Math.exp(-dt * 14));
  player.yaw += turn;
  player.yawRate += (turn / Math.max(dt, 1e-4) - player.yawRate) * (1 - Math.exp(-dt * 10));
  sg.position.set(player.x, 0, player.z);
  sg.rotation.y = player.yaw;
  // the walk: legs and arms swing, the body bobs, in step with the distance covered
  const u = sg.userData, run = clamp(sp / SPEED, 0, 1);
  const before = Math.floor(player.walk / Math.PI);
  player.walk += sp * dt * 2.7;
  if (Math.floor(player.walk / Math.PI) !== before && st === 'play' && run > 0.2) sfx.step(player.stepN++);
  const ph = player.walk, sw = Math.sin(ph) * (0.25 + 0.55 * run) * Math.min(1, sp * 2);
  u.legs.forEach((l, i) => {
    const s = i ? -sw : sw;
    l.thigh.rotation.x = s;
    l.knee.rotation.x = -Math.max(0, -Math.sin(ph + (i ? Math.PI : 0))) * (0.3 + 0.8 * run) * Math.min(1, sp * 2);
  });
  // arms hold the blaster forward, rocking a little with the stride
  for (const a of u.arms) {
    a.sh.rotation.x = 1.15 + sw * 0.15 * a.s;
    a.sh.rotation.z = -a.s * 0.12;
    a.el.rotation.x = 0.35;
    a.sh.rotation.y = a.s * 0.15;
  }
  u.body.position.y = Math.abs(Math.cos(ph)) * 0.05 * run * Math.min(1, sp * 2) + (1 - run) * Math.sin(G.t * 2) * 0.008;
  u.torso.rotation.y = -sw * 0.15;
  // lean into the turn, and forward into the run (further as it speeds up)
  const side = player.vx * -player.fz + player.vz * player.fx;
  u.body.rotation.order = 'YXZ';
  u.body.rotation.z = clamp(player.yawRate * 0.06 - side * 0.03, -0.45, 0.45);
  u.body.rotation.x = clamp(-run * 0.18 - player.accel * 0.012, -0.45, 0.2);
  u.gun.position.z = -0.3 + (player.recoil || 0) * 0.06;
  player.recoil = Math.max(0, (player.recoil || 0) - dt * 12);
  if (st === 'title') { u.body.rotation.z = 0; u.body.rotation.x = 0; u.head.rotation.y = Math.sin(G.t * 0.6) * 0.5; }
  else u.head.rotation.y = 0;
  player.shadow.position.set(player.x, 0.02, player.z);
  if (player.alive && st !== 'title') reqLight(player.x, 1.0, player.z, 0x40c8ff, 2.0, 3);

  if (st === 'play' && player.alive) {
    // walls, the closed exit and the shutter are deadly
    for (const r of solids) if (circleHitsRect(r, player.x, player.z, PLAYER_R)) { killPlayer('wall'); return; }
    G.fireCD -= dt;
    // once the room is clear there is nothing left to shoot, so the blaster stops
    if (G.fireCD <= 0 && !G.cleared) fire();
    // out through the open exit
    if (G.cleared && player.z < -HH - 0.15) {
      // the time left on the clock as you walk out is the bonus
      G.exitBonus = !G.dread ? Math.ceil(G.timer) * 10 : 0;
      G.score += G.exitBonus;
      G.state = 'exit'; G.stateT = 0; sfx.whoosh();
    }
  }
}

// the robots' shots: slow glowing orbs, stopped by walls
const shotGeo = new THREE.IcosahedronGeometry(0.11, 0);
const shotHaloGeo = new THREE.SphereGeometry(0.26, 8, 6);
const shotMat = new THREE.MeshBasicMaterial({ color: 0xffe0f0 });
const shotHaloMat = additive(0xff3a90, 0.55);
const SHOT_V = 5;
function robotFire(r) {
  const dx = player.x - r.x, dz = player.z - r.z, D = Math.hypot(dx, dz) || 1;
  const ux = dx / D, uz = dz / D;
  // from the cannon on its right arm
  const x = r.x + ux * 0.5 - uz * 0.3, z = r.z + uz * 0.5 + ux * 0.3, y = 0.95;
  const m = new THREE.Mesh(shotGeo, shotMat), h = new THREE.Mesh(shotHaloGeo, shotHaloMat);
  m.add(h); m.position.set(x, y, z); m.renderOrder = 3; scene.add(m);
  shots.push({ x, z, ux, uz, m, life: 5 });
  burst(x, y, z, r.T.spark, 8, 3, 0.25);
  flash(x, z, 0xff4aa0, 15, 4, 0.15, y);
  sfx.enemyShot();
}
function updateShots(dt, st) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const o = shots[i];
    o.life -= dt;
    o.x += o.ux * SHOT_V * dt; o.z += o.uz * SHOT_V * dt;
    let gone = o.life <= 0;
    if (!gone && hitsSolid(o.x, o.z, 0.08)) {
      gone = true;
      burst(o.x, 0.95, o.z, 0xff70b0, 8, 3, 0.22); flash(o.x, o.z, 0xff4aa0, 12, 3, 0.15, 1);
    }
    if (!gone && st === 'play' && player.alive && Math.hypot(o.x - player.x, o.z - player.z) < PLAYER_R + 0.14) { gone = true; killPlayer('shot'); }
    if (gone) { scene.remove(o.m); shots.splice(i, 1); continue; }
    o.m.position.set(o.x, 0.95, o.z);
    o.m.rotation.x += dt * 5; o.m.rotation.y += dt * 4;
    o.m.children[0].material.opacity = 0.45 + Math.sin(G.t * 20 + i) * 0.15;
    glow.emit(o.x, 0.95, o.z, 0, 0, 0, 0.25, 0.3, 0.05, 1, 0.3, 0.6, 0.6, 0, 0);
    reqLight(o.x, 1.0, o.z, 0xff3a90, 3.5, 3);
  }
}

function updateRobots(dt, st) {
  const awake = st === 'play' && G.wake >= 1 && player.alive;
  const speed = Math.min(0.9 + (G.room - 1) * 0.07, 1.9);
  // the smart ones' map of the way to the player, kept fresh
  if (awake && robots.some(r => r.T.smart)) { navT -= dt; if (navT <= 0) { buildNav(); navT = 0.2; } }
  for (let i = robots.length - 1; i >= 0; i--) {
    const r = robots[i], u = r.m.userData;
    if (awake) {
      const dx = player.x - r.x, dz = player.z - r.z, D = Math.hypot(dx, dz) || 1;
      let ux, uz;
      if (r.T.smart) {
        // straight at you if the way is clear; otherwise one square closer along the map
        if (lineClear(r.x, r.z, player.x, player.z, ROBOT_R + 0.08)) { ux = dx / D; uz = dz / D; }
        else {
          const c = navCell(r.x, r.z), ci = c % NW, cj = (c / NW) | 0;
          let best = -1, bd = navDist[c] >= 0 ? navDist[c] : 1e9;
          for (const [di, dj] of NB8) {
            const ni = ci + di, nj = cj + dj;
            if (ni < 0 || nj < 0 || ni >= NW || nj >= NH) continue;
            const n = nj * NW + ni;
            if (navDist[n] >= 0 && navDist[n] < bd) { bd = navDist[n]; best = n; }
          }
          if (best >= 0) {
            const tx = -HW + ((best % NW) + 0.5) * NC, tz = -HH + (((best / NW) | 0) + 0.5) * NC;
            const L = Math.hypot(tx - r.x, tz - r.z) || 1; ux = (tx - r.x) / L; uz = (tz - r.z) / L;
          } else { ux = dx / D; uz = dz / D; }
        }
      } else {
        // a slow, plodding walk straight at the player, swaying a little off line
        const wob = Math.sin(G.t * 0.6 + r.seed) * 0.35, c = Math.cos(wob), s = Math.sin(wob);
        ux = dx / D * c - dz / D * s; uz = dx / D * s + dz / D * c;
      }
      let sx = 0, sz = 0;
      for (const o of robots) {
        if (o === r) continue;
        const ex = r.x - o.x, ez = r.z - o.z, e = Math.hypot(ex, ez);
        if (e < 1.0 && e > 0.001) { sx += ex / e * (1 - e); sz += ez / e * (1 - e); }
      }
      r.phase += dt * (3 + speed * 1.6);
      const stride = (0.3 + 0.7 * Math.abs(Math.sin(r.phase))) * (r.aim > 0 ? 0.3 : 1);   // they slow to aim
      const mx = (ux * speed * stride + sx * 1.6) * dt, mz = (uz * speed * stride + sz * 1.6) * dt;
      if (r.T.smart) {
        // never step into a wall: slide along it, or wait
        if (!hitsSolid(r.x + mx, r.z + mz, ROBOT_R)) { r.x += mx; r.z += mz; }
        else if (!hitsSolid(r.x + mx, r.z, ROBOT_R)) r.x += mx;
        else if (!hitsSolid(r.x, r.z + mz, ROBOT_R)) r.z += mz;
      } else { r.x += mx; r.z += mz; }
      const faceX = r.aim > 0 ? dx : ux, faceZ = r.aim > 0 ? dz : uz;
      r.yaw += angDiff(r.yaw, Math.atan2(-faceX, -faceZ)) * (1 - Math.exp(-dt * (r.aim > 0 ? 8 : 4)));
      r.step = 1;
      // the shooters: when you're in sight, raise the cannon, then fire
      if (r.T.shoots) {
        r.cd -= dt;
        if (r.aim > 0) {
          r.aim -= dt;
          if (r.aim <= 0) { robotFire(r); r.cd = rand(2.8, 4.2) - Math.min(0.8, G.room * 0.04); }
        } else if (r.cd <= 0 && D < 15 && lineClear(r.x, r.z, player.x, player.z, 0.1)) { r.aim = 0.5; sfx.aim(); }
      }
    } else { r.step *= Math.exp(-dt * 3); r.aim = 0; }
    const sw = Math.sin(r.phase) * 0.6 * r.step;
    u.legs[0].rotation.x = sw; u.legs[1].rotation.x = -sw;
    u.arms[0].rotation.x = -sw * 0.8;
    const armWant = r.aim > 0 ? 1.5 : sw * 0.8;
    u.arms[1].rotation.x += (armWant - u.arms[1].rotation.x) * (1 - Math.exp(-dt * 16));
    u.body.position.y = Math.abs(Math.cos(r.phase)) * 0.06 * r.step;
    u.body.rotation.z = Math.sin(r.phase) * 0.06 * r.step;
    u.torso.rotation.x = -0.1 * r.step;
    u.head.rotation.y = Math.sin(G.t * 0.7 + r.seed) * 0.3 * (1 - r.step);
    r.m.position.set(r.x, 0, r.z);
    r.m.rotation.y = r.yaw;
    if (r.aim > 0) reqLight(r.x, 1.0, r.z, 0xff3a90, 3 * (1 - r.aim / 0.5) + 1, 2.5);
    if (awake) {
      if (!r.T.smart && hitsSolid(r.x, r.z, ROBOT_R)) { killRobot(r, true); continue; }
      if (Math.hypot(r.x - player.x, r.z - player.z) < ROBOT_R + PLAYER_R) { killPlayer('robot'); return; }
    }
  }
  // footfalls: one clank for the whole crowd, in time
  if (awake && robots.length) {
    G.plodT -= dt;
    if (G.plodT <= 0) { G.plodT = 0.48 - Math.min(0.12, G.room * 0.008); sfx.plod(G.plodN++, Math.min(1, robots.length / 10)); }
  }
}

function updateMaster(dt, st) {
  const M = masterBot;
  if (!M) return;
  const u = M.m.userData;
  if (M.out > 0) {
    // sent away: it shrinks and flickers out
    M.out += dt;
    const k = Math.max(0, 1 - M.out / 0.9);
    M.m.scale.setScalar(k + 0.001);
    M.m.visible = ((M.out * 24) | 0) % 3 !== 0;
    burst(M.x, 1.5, M.z, 0xff3040, 3, 4, 0.3);
    if (M.out > 0.9) { scene.remove(M.m); masterBot = null; }
    return;
  }
  M.t += dt;
  if (M.t < 1.6) {
    // materializing: a swirl of red sparks pulled in, the shape flickering into being
    const k = M.t / 1.6;
    M.m.scale.setScalar(Math.max(0.01, k * k));
    M.m.visible = Math.random() < 0.4 + k * 0.6;
    for (let i = 0; i < 4; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(1.5, 3.2);
      glow.emit(M.x + Math.cos(a) * rr, rand(0.2, 2.6), M.z + Math.sin(a) * rr, -Math.cos(a) * rr * 1.6, 0, -Math.sin(a) * rr * 1.6, 0.55, 0.3, 0.05, 1, 0.2, 0.25, 1, 0, 0);
    }
    reqLight(M.x, 1.5, M.z, 0xff2030, 25 * k, 9);
    if (M.t + dt >= 1.6) sfx.growl();
  } else {
    M.m.visible = true;
    M.m.scale.setScalar(1);
    if (st === 'play' || st === 'dead') {
      M.speed = Math.min(5, M.speed + dt * 0.05);   // the longer you stall, the faster it comes
      if (player.alive && st === 'play') {
        const dx = player.x - M.x, dz = player.z - M.z, D = Math.hypot(dx, dz) || 1;
        M.x += dx / D * M.speed * dt; M.z += dz / D * M.speed * dt;
        M.yaw = Math.atan2(-dx, -dz);
        if (D < MASTER_R + PLAYER_R - 0.15) killPlayer('master');
      }
    }
    // crackling where it passes through a wall
    for (const w of liveWalls) if (circleHitsRect(w, M.x, M.z, 1.1) && Math.random() < dt * 20) zapArc(clamp(M.x, w.x0, w.x1), WH, clamp(M.z, w.z0, w.z1), 0.8, 0xff6070);
    reqLight(M.x, 1.6, M.z, 0xff2030, 30 + Math.sin(G.t * 6) * 6, 9);
  }
  M.m.position.set(M.x, 1.5 + Math.sin(G.t * 1.8) * 0.15, M.z);
  u.body.rotation.y += angDiff(u.body.rotation.y, M.yaw ?? 0) * (1 - Math.exp(-dt * 3));
  u.body.rotation.x = Math.sin(G.t * 1.3) * 0.12 + 0.2;
  u.ring.rotation.y += dt * 2.4;
  u.ring.rotation.z = Math.sin(G.t * 0.9) * 0.25;
  const pulse = 0.3 + Math.sin(G.t * 7) * 0.12;
  for (const e of u.eyes) e.material.opacity = pulse;
  u.aura.material.opacity = 0.08 + Math.sin(G.t * 3) * 0.04;
}

function updateBolts(dt) {
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    b.life -= dt;
    const n = Math.max(1, Math.ceil(BOLT_V * dt / 0.15));
    let hit = false;
    for (let s = 0; s < n && !hit; s++) {
      b.x += b.dx * BOLT_V * dt / n; b.z += b.dz * BOLT_V * dt / n;
      for (const w of solids) if (inRect(w, b.x, b.z, 0.03)) {
        // sparks off the wall, and its edges catch the light
        hit = true;
        burst(b.x - b.dx * 0.1, GUN_Y, b.z - b.dz * 0.1, 0xb0f4ff, 6, 3.5, 0.2);
        flash(b.x - b.dx * 0.3, b.z - b.dz * 0.3, 0x80e0ff, 14, 3.5, 0.15, GUN_Y + 0.2);
        sfx.wallHit();
        break;
      }
      if (hit) break;
      for (const r of robots) if (Math.hypot(r.x - b.x, r.z - b.z) < ROBOT_R + 0.12) { killRobot(r, false); hit = true; break; }
      if (!hit && masterBot && masterBot.t > 1.6 && !masterBot.out && Math.hypot(masterBot.x - b.x, masterBot.z - b.z) < MASTER_R) {
        // shots can't hurt it: they glance off its plating in red sparks
        hit = true;
        burst(b.x, GUN_Y + 0.6, b.z, 0xff6070, 8, 4, 0.25);
        flash(b.x, b.z, 0xff4050, 20, 4, 0.15, 1.2);
        sfx.wallHit();
      }
    }
    if (hit || b.life <= 0 || Math.abs(b.x) > HW + 3 || Math.abs(b.z) > HH + 3) { scene.remove(b.m); bolts.splice(i, 1); continue; }
    b.m.position.set(b.x, GUN_Y, b.z);
    reqLight(b.x, GUN_Y + 0.15, b.z, 0x50d8ff, 3.2, 3);
  }
}

function updatePowerups(dt, st) {
  for (let i = powerups.length - 1; i >= 0; i--) {
    const p = powerups[i];
    p.t += dt;
    const u = p.m.userData;
    u.spin.position.y = 0.6 + Math.sin(p.t * 2.5) * 0.1;
    u.halo.position.y = u.spin.position.y;
    u.spin.rotation.y += dt * 2.2;
    u.halo.material.opacity = 0.14 + Math.sin(p.t * 6) * 0.05;
    reqLight(p.x, 0.8, p.z, POWER[p.type].color, 3, 3);
    if (st === 'play' && player.alive && Math.hypot(p.x - player.x, p.z - player.z) < 0.85) {
      takePowerup(p); scene.remove(p.m); powerups.splice(i, 1);
    }
  }
}

// the live walls crackle now and then
function updateWalls(dt) {
  liveMat.opacity = 0.75 + Math.sin(G.t * 11) * 0.1 + Math.random() * 0.1;
  haloMat.opacity = 0.18 + Math.sin(G.t * 2.3) * 0.04;
  if (liveWalls.length && Math.random() < dt * 9) {
    const w = liveWalls[randi(liveWalls.length)];
    const x = rand(w.x0, w.x1), z = rand(w.z0, w.z1);
    zapArc(x, WH + 0.02, z, rand(0.3, 0.7));
    if (Math.random() < 0.35) flash(x, z, 0x80e8ff, 10, 3, 0.1, WH + 0.2);
  }
  // the exit: a crackling barrier, then a green way out
  if (barrier) {
    const open = G.cleared;
    barrier.visible = !open;
    barrier.userData.mat.opacity = 0.3 + Math.random() * 0.2;
    if (!open && Math.random() < dt * 6) zapArc(G.def.exitX + rand(-DOOR / 2, DOOR / 2), rand(0.1, WH), -HH - WT / 2, 0.5, 0xff6070);
    if (!open) reqLight(G.def.exitX, 0.8, -HH, 0xff3040, 4, 4);
    exitGlow.material.opacity = open ? 0.3 + Math.sin(G.t * 5) * 0.12 : 0;
    exitArrows.forEach((a, i) => { a.material.opacity = open ? clamp(Math.sin(G.t * 6 + i * 1.2) * 0.5 + 0.4, 0, 1) * 0.8 : 0; });
    if (open) reqLight(G.def.exitX, 0.6, -HH, 0x40ff90, 5, 5);
  }
  // the entrance shutter rises once you're in
  if (shutterMesh) shutterMesh.position.y = (G.shutter - 1) * (WH + 0.1);
}

function update(dt) {
  G.t += dt;
  G.stateT += dt;
  const st = G.state;

  if (st === 'enter') {
    if (player.z <= START_Z) {
      player.z = START_Z; player.vz = 0;
      G.state = 'play'; G.stateT = 0;
    }
  }
  if (st === 'play') {
    if (G.shutter < 1) {
      const was = G.shutter;
      G.shutter = Math.min(1, G.shutter + dt * 3);
      if (was === 0) sfx.shut();
      if (was <= 0.5 && G.shutter > 0.5) updateSolids();
    }
    // the robots switch on a moment after you arrive; then the clock runs
    if (G.wake < 1) {
      G.wake += dt / 0.9;
      robotMats.visor.color.setHex(Math.random() < G.wake ? 0xff3030 : 0x401010);
      if (G.wake >= 1) robotMats.visor.color.setHex(0xff3030);
    } else {
      // the clock runs until you're out of the room, cleared or not
      const before = G.timer;
      G.timer = Math.max(0, G.timer - dt);
      if (Math.ceil(before) !== Math.ceil(G.timer) && G.timer > 0 && G.timer <= 5) sfx.tick();
      if (G.timer <= 0 && !G.dread) { G.dread = true; G.dreadT = 0; G.beatT = 0; startDread(); }
    }
  }
  if (G.dread && (st === 'play' || st === 'dead')) {
    G.dreadT += dt;
    G.beatT -= dt;
    if (G.beatT <= 0) { sfx.beat(); G.beatT = Math.max(0.42, 0.95 - G.dreadT * 0.025); }
    if (!masterBot && G.dreadT > 2.6 && st === 'play') spawnMaster();
  }

  updatePlayer(dt, G.state);
  updateRobots(dt, G.state);
  updateShots(dt, G.state);
  updateMaster(dt, G.state);
  updateBolts(dt);
  updatePowerups(dt, G.state);
  updateWalls(dt);

  // state timers
  if (G.state === 'exit') {
    if (G.stateT > 0.35) fade(true);
    if (G.stateT > 0.75) {
      G.room++;
      startRoom(genRoom(G.room));
      G.state = 'enter'; G.stateT = 0;
      fade(false);
      banner('ROOM ' + G.room, NEWS[G.room] || (G.exitBonus ? `TIME BONUS ${G.exitBonus}` : ''));
      sfx.start();
    }
  }
  if (G.state === 'dead') {
    if (G.stateT > 2.0 && G.lives > 0) fade(true);
    if (G.stateT > 2.4) {
      if (G.lives > 0) {
        G.weapon = Math.max(1, G.weapon - 1); drawWeapon();
        startRoom(G.def);
        G.state = 'enter'; G.stateT = 0;
        fade(false);
        banner('ROOM ' + G.room, 'TRY AGAIN');
      } else gameOver();
    }
  }
  if (G.state === 'over' && G.stateT > 1.2) $('overtap').style.visibility = 'visible';
  if ((G.state === 'dead' && G.lives <= 0) || G.state === 'over') { if (dreadNodes) stopDread(); }

  // effects
  updateDebris(dt);
  glow.update(dt); smoke.update(dt);
  updateFlashes(dt);

  // the camera drifts a little with the player, so the depth shows
  const camTX = camBase.x + clamp(player.x, -HW, HW) * 0.14;
  camera.position.x += (camTX - camera.position.x) * (1 - Math.exp(-dt * 3));
  G.shake = Math.max(0, G.shake - dt * 1.6);
  const s = G.shake * G.shake * 0.05;
  shakeOff.x = rand(-s, s); shakeOff.y = rand(-s, s);
  updateProjection();

  // HUD
  if (G.score !== G.shownScore) { G.shownScore = G.score; $('score').textContent = G.score.toLocaleString(); }
  const bestNow = Math.max(G.best, G.score);
  if (bestNow !== G.shownBest) { G.shownBest = bestNow; $('hudbest').textContent = 'BEST ' + bestNow.toLocaleString(); }
  const tShow = Math.ceil(G.timer), tCls = G.dread ? 'late' : G.timer <= 5 ? 'late' : G.timer <= 10 ? 'warn' : '';
  if (tShow !== G.shownT || tCls !== G.shownTC) { G.shownT = tShow; G.shownTC = tCls; $('timer').textContent = tShow; $('timer').className = tCls; }
  if (G.room !== G.shownRoom) { G.shownRoom = G.room; $('room').textContent = 'ROOM ' + G.room; }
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
// the title screen shows the first room, its robots still switched off
startRoom(genRoom(1));
player.z = START_Z; player.vz = 0; G.shutter = 1;
showTitle();
setMuted(muted);
requestAnimationFrame(frame);
window.__overclock = { shots: () => shots, RTYPES, robotMix, startRoom, camera, fit, updateProjection, G, player, robots: () => robots, master: () => masterBot, powerups: () => powerups, solids: () => solids, startGame, genRoom, killRobot, spawnMaster };
