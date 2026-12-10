// LOWPASS: fly low through endless generated mountains drawn entirely with particles.
// The ground is a square grid of points centred under the camera. The grid itself never changes;
// the vertex shader works out each point's place in the world and its height from noise, so the
// mountains go on forever. The same noise runs here in JavaScript so the camera can follow the ground.
import * as THREE from './lib/three.module.min.js';

const $ = (id) => document.getElementById(id);
const touchy = matchMedia('(pointer: coarse)').matches;

// ---------- the world: a seed, a winding valley, and the noise ----------
const SEED = (Math.random() * 4294967296) >>> 0;
const rnd = (() => { let s = SEED || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296; })();
const PATH = { a: 55 + rnd() * 30, b: 20 + rnd() * 20, f1: 0.0026 + rnd() * 0.001, f2: 0.007 + rnd() * 0.003, p1: rnd() * 6.283, p2: rnd() * 6.283 };
const pathX = (z) => PATH.a * Math.sin(z * PATH.f1 + PATH.p1) + PATH.b * Math.sin(z * PATH.f2 + PATH.p2);
const pathSlope = (z) => PATH.a * PATH.f1 * Math.cos(z * PATH.f1 + PATH.p1) + PATH.b * PATH.f2 * Math.cos(z * PATH.f2 + PATH.p2);

// Integer hash: written the same way here and in the shader, so both get the same mountains.
function hash2(ix, iy) {
  const x = Math.imul(ix, 1597334673), y = Math.imul(iy, 3812015801 | 0);
  let n = Math.imul(x ^ y ^ SEED, 1597334673);
  n ^= n >>> 16; n = Math.imul(n, 2246822519 | 0); n ^= n >>> 13;
  return n >>> 0;
}
function gdot(ix, iy, fx, fy) {
  const h = hash2(ix, iy);
  return ((h & 65535) / 32767.5 - 1) * fx + ((h >>> 16) / 32767.5 - 1) * fy;
}
function gnoise(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = gdot(ix, iy, fx, fy), b = gdot(ix + 1, iy, fx - 1, fy);
  const c = gdot(ix, iy + 1, fx, fy - 1), d = gdot(ix + 1, iy + 1, fx - 1, fy - 1);
  const ab = a + (b - a) * ux, cd = c + (d - c) * ux;
  return ab + (cd - ab) * uy;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function terrain(x, z) {
  let px = x * 0.0065, py = z * 0.0065, s = 0, amp = 0.5, prev = 1;
  for (let k = 0; k < 6; k++) {
    let n = 1 - Math.abs(gnoise(px, py)); n *= n;
    s += n * amp * prev; prev = n;
    const qx = 1.6 * px - 1.2 * py + 5.3, qy = 1.2 * px + 1.6 * py + 1.7; px = qx; py = qy;
    amp *= 0.5;
  }
  const big = gnoise(x * 0.0015, z * 0.0015) * 0.5 + 0.5;
  const mtn = s * s * (55 + 150 * big);
  const v = smooth(4, 48, Math.abs(x - pathX(z)));
  const floorH = gnoise(x * 0.03, z * 0.03) * 3 + 3;
  return floorH + (mtn - floorH) * v;
}

const GLSL_NOISE = /* glsl */`
uniform uint uSeed;
uniform vec4 uPath;   // a, b, f1, f2
uniform vec2 uPhase;  // p1, p2
float pathX(float z) { return uPath.x * sin(z * uPath.z + uPhase.x) + uPath.y * sin(z * uPath.w + uPhase.y); }
uint hash2(ivec2 q) {
  uvec2 p = uvec2(q) * uvec2(1597334673u, 3812015801u);
  uint n = (p.x ^ p.y ^ uSeed) * 1597334673u;
  n ^= n >> 16u; n *= 2246822519u; n ^= n >> 13u;
  return n;
}
float gdot(ivec2 i, vec2 f) {
  uint h = hash2(i);
  return (float(h & 65535u) / 32767.5 - 1.0) * f.x + (float(h >> 16u) / 32767.5 - 1.0) * f.y;
}
float gnoise(vec2 p) {
  vec2 fl = floor(p); ivec2 i = ivec2(fl); vec2 f = p - fl;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = gdot(i, f), b = gdot(i + ivec2(1, 0), f - vec2(1, 0));
  float c = gdot(i + ivec2(0, 1), f - vec2(0, 1)), d = gdot(i + ivec2(1, 1), f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float terrain(vec2 w) {
  vec2 p = w * 0.0065; float s = 0.0, amp = 0.5, prev = 1.0;
  for (int k = 0; k < 6; k++) {
    float n = 1.0 - abs(gnoise(p)); n *= n;
    s += n * amp * prev; prev = n;
    p = vec2(1.6 * p.x - 1.2 * p.y + 5.3, 1.2 * p.x + 1.6 * p.y + 1.7);
    amp *= 0.5;
  }
  float big = gnoise(w * 0.0015) * 0.5 + 0.5;
  float mtn = s * s * (55.0 + 150.0 * big);
  float v = smoothstep(4.0, 48.0, abs(w.x - pathX(w.y)));
  float floorH = gnoise(w * 0.03) * 3.0 + 3.0;
  return mix(floorH, mtn, v);
}
`;

// ---------- renderer, scene, camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
document.body.prepend(renderer.domElement);
renderer.setClearColor(0x03040a);
let pr = Math.min(window.devicePixelRatio || 1, touchy ? 2 : 1.75);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(66, 1, 0.3, 2000);
camera.rotation.order = 'YXZ';

// The ground: two square grids of points centred under the camera. A coarse one reaches out to the
// horizon; a fine one fills in the ground close by, where the coarse one would look sparse.
const S = touchy ? 2.0 : 1.5;          // coarse spacing (the camera snaps to steps of this)
const N = touchy ? 260 : 400;
const R = (N / 2) * S;
const FINE_S = 0.5, FINE_N = touchy ? 200 : 260, FINE_R = (FINE_N / 2) * FINE_S;
function gridGeometry(n, s) {
  const pos = new Float32Array(n * n * 3);
  let k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    pos[k++] = (i - n / 2) * s; pos[k++] = 0; pos[k++] = (j - n / 2) * s;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}
const uniforms = {
  uSeed: { value: SEED },
  uPath: { value: new THREE.Vector4(PATH.a, PATH.b, PATH.f1, PATH.f2) },
  uPhase: { value: new THREE.Vector2(PATH.p1, PATH.p2) },
  uSnap: { value: new THREE.Vector2() },   // camera position in the world, rounded to the grid
  uFrac: { value: new THREE.Vector2() },   // what's left over after rounding (kept small for precision)
  uRadius: { value: R },
  uScale: { value: 500 },                  // pixels per world unit at distance 1
  uTime: { value: 0 },
};
function groundLayer(n, s, inner, outerA, outerB) {
 const mat = new THREE.ShaderMaterial({
  uniforms: { ...uniforms, uSpacing: { value: s }, uInner: { value: inner }, uOuter: { value: new THREE.Vector2(outerA, outerB) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: GLSL_NOISE + /* glsl */`
    uniform vec2 uSnap, uFrac;
    uniform float uSpacing, uRadius, uScale, uTime, uInner;
    uniform vec2 uOuter;
    varying vec3 vColor; varying float vAlpha;
    void main() {
      vec2 local = position.xz;
      vec2 world = local + uSnap;
      // nudge each point off the grid, by an amount fixed to its place in the world
      uint h = hash2(ivec2(floor(world / uSpacing + 0.5)) + ivec2(7919, 104729));
      vec2 jit = (vec2(float(h & 65535u), float(h >> 16u)) / 65535.0 - 0.5) * uSpacing * 0.8;
      world += jit;
      float ht = terrain(world);
      vec2 rel = local + jit - uFrac;               // position relative to the camera
      vec4 mv = modelViewMatrix * vec4(rel.x, ht, rel.y, 1.0);
      gl_Position = projectionMatrix * mv;
      float dist = -mv.z;

      // colour by height, with glowing contour lines every 10 units
      float t = clamp(ht / 120.0, 0.0, 1.0);
      vec3 c = mix(vec3(0.22, 0.34, 0.95), vec3(0.18, 0.72, 1.0), smoothstep(0.0, 0.3, t));
      c = mix(c, vec3(0.78, 0.50, 1.0), smoothstep(0.3, 0.65, t));
      c = mix(c, vec3(1.0, 0.96, 0.92), smoothstep(0.65, 0.95, t));
      float fr = fract(ht / 10.0);
      float line = 1.0 - smoothstep(0.0, 0.07, min(fr, 1.0 - fr));
      line *= smoothstep(1.0, 4.0, ht);
      // a faint wave of light rolling out across the ground
      float wave = 0.5 + 0.5 * sin(length(rel) * 0.05 - uTime * 1.6);
      c *= 0.75 + 0.25 * wave;
      c = mix(c, vec3(0.75, 1.0, 1.0), line * 0.55);
      vColor = c * (1.0 + line * 0.9);

      float r = length(rel);
      float edge = (1.0 - smoothstep(uOuter.x, uOuter.y, r)) * smoothstep(uInner * 0.7, uInner, r);
      float near = smoothstep(0.6, 3.0, dist);
      float px = 0.36 * uScale / max(dist, 0.01);
      gl_PointSize = clamp(px, 1.0, 7.0 * (uScale / 500.0));
      float small = clamp(px, 0.15, 1.0);           // points smaller than a pixel fade instead
      vAlpha = edge * near * small * mix(1.25, 0.6, r / uRadius) * (uInner > 0.0 ? 1.0 : 0.85) * (1.0 + t * 0.7);
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vColor; varying float vAlpha;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      float a = smoothstep(0.5, 0.05, d) * vAlpha;
      gl_FragColor = vec4(vColor * a, 1.0);
    }`,
});
  const pts = new THREE.Points(gridGeometry(n, s), mat);
  pts.frustumCulled = false;
  scene.add(pts);
}
groundLayer(N, S, FINE_R, R * 0.55, R * 0.97);   // far: fades in where the fine grid fades out
groundLayer(FINE_N, FINE_S, 0, FINE_R * 0.7, FINE_R);   // near

// Stars: a dome of faint points that moves with the camera.
const stars = (() => {
  const n = 1800, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 * Math.PI, y = 0.04 + Math.pow(rnd(), 0.8) * 0.96, r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(u) * r * 1500; pos[i * 3 + 1] = y * 1500; pos[i * 3 + 2] = Math.sin(u) * r * 1500;
    const b = 0.3 + rnd() * 0.7, warm = rnd();
    col[i * 3] = b * (0.75 + 0.25 * warm); col[i * 3 + 1] = b * 0.85; col[i * 3 + 2] = b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p);
  return p;
})();

// ---------- flight ----------
const fly = {
  z: 0, speed: touchy ? 34 : 40, alt: 0,
  heading: 0, bank: 0, lastHeading: 0,
};
fly.alt = groundUnder(fly.z) + 6;
const look = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0 };
const BASE_PITCH = -0.1, CLEAR = 5.5;
let paused = false, time = 0;

// Highest ground in a short stretch around and ahead of the camera, so it climbs before a rise.
function groundUnder(z) {
  let h = -1e9;
  for (const ahead of [0, 6, 14, 26, 40]) {
    const zz = z - ahead, x = pathX(zz);
    h = Math.max(h, terrain(x, zz), terrain(x - 3, zz), terrain(x + 3, zz));
  }
  return h;
}

// ---------- input ----------
const canvas = renderer.domElement;
const pointers = new Map();
let lastTap = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.classList.add('dragging');
  const now = performance.now();
  if (now - lastTap < 320) recentre();
  lastTap = now;
  dismissHint();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const k = 3.2 / Math.min(innerWidth, innerHeight);   // a full-screen drag turns about 180 degrees
  look.tYaw -= (e.clientX - p.x) * k;
  look.tPitch -= (e.clientY - p.y) * k;
  look.tPitch = Math.max(-1.3, Math.min(1.2, look.tPitch));
  p.x = e.clientX; p.y = e.clientY;
});
const endPointer = (e) => { pointers.delete(e.pointerId); if (!pointers.size) canvas.classList.remove('dragging'); };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); setSpeed(fly.speed * Math.exp(-e.deltaY * 0.0012)); dismissHint(); }, { passive: false });

const keys = new Set();
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();
  if (k === 'p' || k === ' ' || k === 'escape') togglePause();
  else if (k === 'r' || k === 'c') recentre();
  else if (k === 'h') $('hud').classList.toggle('hidden');
  else keys.add(k);
  dismissHint();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
$('btnPause').addEventListener('click', togglePause);

function recentre() { look.tYaw = 0; look.tPitch = 0; }
function setSpeed(v) { fly.speed = Math.max(8, Math.min(140, v)); }
function togglePause() {
  paused = !paused;
  $('paused').classList.toggle('hidden', !paused);
  $('btnPause').textContent = paused ? '▶' : '❚❚';
  $('btnPause').setAttribute('aria-label', paused ? 'Resume' : 'Pause');
}

$('hint').innerHTML = touchy
  ? 'DRAG TO LOOK AROUND<br>DOUBLE-TAP TO LOOK AHEAD'
  : 'DRAG TO LOOK AROUND · SCROLL FOR SPEED<br>ARROWS LOOK · W/S SPEED · R LOOK AHEAD · P PAUSE';
let hintTimer = setTimeout(dismissHint, 9000);
function dismissHint() { clearTimeout(hintTimer); hintTimer = setTimeout(() => $('hint').classList.add('hidden'), 2500); }

// ---------- sizing and automatic quality ----------
function resize() {
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  uniforms.uScale.value = (innerHeight * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
addEventListener('resize', resize);
resize();
let frames = 0, frameTime = 0;
function adapt(dt) {
  frames++; frameTime += dt;
  if (frameTime < 2) return;
  const avg = frameTime / frames; frames = 0; frameTime = 0;
  if (avg > 1 / 40 && pr > 0.75) { pr = Math.max(0.75, pr - 0.25); resize(); }
}

// ---------- the loop ----------
const clock = new THREE.Clock();
let readoutT = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!paused) {
    time += dt;
    // keys: look with the arrows, change speed with W/S (or + and -)
    const turn = 1.6 * dt;
    if (keys.has('arrowleft')) look.tYaw += turn;
    if (keys.has('arrowright')) look.tYaw -= turn;
    if (keys.has('arrowup')) look.tPitch = Math.min(1.2, look.tPitch + turn);
    if (keys.has('arrowdown')) look.tPitch = Math.max(-1.3, look.tPitch - turn);
    if (keys.has('w') || keys.has('+') || keys.has('=')) setSpeed(fly.speed * Math.exp(dt * 1.2));
    if (keys.has('s') || keys.has('-')) setSpeed(fly.speed * Math.exp(-dt * 1.2));

    fly.z -= fly.speed * dt;
    const camX = pathX(fly.z);
    // follow the ground: rise quickly, sink gently
    const target = groundUnder(fly.z) + CLEAR;
    const rate = target > fly.alt ? 4 : 1.1;
    fly.alt += (target - fly.alt) * (1 - Math.exp(-dt * rate));
    fly.alt = Math.max(fly.alt, terrain(camX, fly.z) + 1.5);

    // face along the valley a little ahead, and bank into the turns
    const heading = Math.atan(pathSlope(fly.z - 25));
    fly.heading += (heading - fly.heading) * (1 - Math.exp(-dt * 2));
    const turnRate = (fly.heading - fly.lastHeading) / Math.max(dt, 1e-4);
    fly.lastHeading = fly.heading;
    fly.bank += (-turnRate * 0.5 * Math.min(1, fly.speed / 40) - fly.bank) * (1 - Math.exp(-dt * 2.5));

    // keep the shader's numbers small: split the camera position into a grid step and a remainder
    const sx = Math.floor(camX / S) * S, sz = Math.floor(fly.z / S) * S;
    uniforms.uSnap.value.set(sx, sz);
    uniforms.uFrac.value.set(camX - sx, fly.z - sz);
    uniforms.uTime.value = time;
  }

  const ease = 1 - Math.exp(-dt * 7);
  look.yaw += (look.tYaw - look.yaw) * ease;
  look.pitch += (look.tPitch - look.pitch) * ease;
  camera.position.set(0, fly.alt, 0);
  camera.rotation.set(BASE_PITCH + look.pitch, fly.heading + look.yaw, fly.bank * Math.cos(look.yaw));
  stars.position.copy(camera.position);

  readoutT -= dt;
  if (readoutT <= 0) {
    readoutT = 0.25;
    const above = fly.alt - terrain(pathX(fly.z), fly.z);
    $('readout').textContent = `SPD ${Math.round(fly.speed * 3.6)}  ALT ${Math.round(above)}  DIST ${(-fly.z / 1000).toFixed(1)} KM`;
  }

  renderer.render(scene, camera);
  adapt(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
