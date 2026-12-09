// ENGINE BAKE-OFF, three.js version. Builds the textured diorama corner described in data/scene.json
// (made by ../shared/gen_scene.py, the same file the Godot and Unity versions read).
// Runs in any browser: ambient occlusion, bloom on the lights, and a tilt-shift blur as screen effects.
// Controls: tap the ground to walk there (far taps run), Day / Night button or N, < > or Q / E turn the view, drag to pan, pinch, + / − or the wheel to zoom.
// ?shot=day or ?shot=night freezes on that time for screenshots.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const data = await (await fetch('./data/scene.json')).json();
const params = new URLSearchParams(location.search);
let night = params.get('shot') === 'night';

// ------------------------------------------------------------ renderer, scene, camera
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 300);
const C = data.camera;
let zoom = C.ortho_size, yaw = C.yaw, yawTarget = C.yaw;
const focus = new THREE.Vector3();

const col = (a) => new THREE.Color(a[0], a[1], a[2]);
const deg = THREE.MathUtils.degToRad;

// ------------------------------------------------------------ materials
// Textures repeat by world size (see worldUVs), so a brick is the same size on every wall.
const loader = new THREE.TextureLoader();
const texCache = {};
function tex(name) {
  if (!texCache[name]) {
    const t = loader.load(`./data/textures/${name}.png`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    texCache[name] = t;
  }
  return texCache[name];
}
const mats = {}, emissive = [];
for (const [name, d] of Object.entries(data.materials)) {
  const m = new THREE.MeshStandardMaterial({ color: col(d.color), roughness: d.rough, metalness: d.metal });
  if (d.tex) m.map = tex(d.tex);
  if (d.alpha < 1) { m.transparent = true; m.opacity = d.alpha; }
  if (d.glow[0] > 0 || d.glow[1] > 0) { m.emissive = col(d.color); emissive.push([m, d.glow]); }
  m.userData = { tile: d.tile, base: d };
  mats[name] = m;
}

// UVs from position: each face takes the two axes it lies across, in metres, divided by the tile size.
function worldUVs(geo, offset, tile) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset.x, y = pos.getY(i) + offset.y, z = pos.getZ(i) + offset.z;
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; } else if (nx >= nz) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
}

// ------------------------------------------------------------ pieces
for (const p of data.prims) {
  const s = p.s;
  let geo;
  if (p.t === 'box') geo = new THREE.BoxGeometry(s[0], s[1], s[2]);
  else if (p.t === 'cyl') geo = new THREE.CylinderGeometry(s[0], s[1], s[2], p.seg || 12, 1);
  else geo = new THREE.SphereGeometry(s[0], 12, 7);
  const m = mats[p.m];
  if (m.map) worldUVs(geo, new THREE.Vector3(p.p[0], p.p[1], p.p[2]), m.userData.tile);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(...p.p);
  mesh.rotation.set(deg(p.r[0]), deg(p.r[1]), deg(p.r[2]), 'YXZ');
  mesh.castShadow = !m.transparent && p.m !== 'paint';
  mesh.receiveShadow = true;
  scene.add(mesh);
}
// Signs: text drawn on a canvas, shown on a flat plane
for (const l of data.labels) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = 'bold 96px system-ui, sans-serif';
  c.width = Math.ceil(ctx.measureText(l.text).width) + 16; c.height = 120;
  ctx.font = 'bold 96px system-ui, sans-serif';
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(l.text, 8, 62);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const d = data.materials[l.m];
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, color: col(d.color), toneMapped: false });
  const h = l.h * 1.25, w = h * c.width / c.height;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.position.set(...l.p);
  mesh.rotation.y = deg(l.ry);
  scene.add(mesh);
  emissive.push([m, d.glow, l.m]);
}
const lamps = data.lamps.map((l) => {
  const o = new THREE.PointLight(col(l.c), l.energy * 6, l.range, 1.5);
  o.position.set(...l.p);
  scene.add(o);
  return o;
});

// ------------------------------------------------------------ characters
// Animated models (KayKit, CC0). Weapons in the pack are hidden; the player walks where you tap.
const PROPS = /Knife|Crossbow|Throwable|Staff|Wand|Spellbook|Sword|Axe|Shield|Mug/;
const gltfs = {};
const gltfLoader = new GLTFLoader();
for (const name of new Set(data.characters.map((c) => c.model))) gltfs[name] = await gltfLoader.loadAsync(`./data/characters/${name}.glb`);
const mixers = [];
let player = null;
for (const c of data.characters) {
  const g = gltfs[c.model];
  const model = SkeletonUtils.clone(g.scene);
  model.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (PROPS.test(o.name)) o.visible = false; }
  });
  const box = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(data.character_height / (box.max.y - box.min.y));
  const root = new THREE.Group();
  root.add(model);
  root.position.set(...c.p);
  root.rotation.y = deg(c.ry);
  scene.add(root);
  const mixer = new THREE.AnimationMixer(model);
  const clip = (n) => THREE.AnimationClip.findByName(g.animations, n);
  const actions = { idle: mixer.clipAction(clip('Unarmed_Idle')), walk: mixer.clipAction(clip('Walking_A')), run: mixer.clipAction(clip('Running_A')) };
  const start = c.anim === 'Idle' ? actions.idle : mixer.clipAction(clip(c.anim));
  start.play();
  mixers.push(mixer);
  if (c.player) player = { root, actions, current: actions.idle, target: null };
}
function playerAnim(a) {
  if (player.current === a) return;
  a.reset().play();
  player.current.crossFadeTo(a, 0.25, false);
  player.current = a;
}
const blocked = (x, z) => data.blockers.some((b) => x > b[0] - 0.3 && x < b[2] + 0.3 && z > b[1] - 0.3 && z < b[3] + 0.3);
function walkTo(clientX, clientY) {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1), cam);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.12), hit)) return;
  const B = data.bounds;
  if (Math.abs(hit.x) > B || Math.abs(hit.z) > B || blocked(hit.x, hit.z)) return;
  player.target = hit;
}
function stepPlayer(dt) {
  if (!player.target) { playerAnim(player.actions.idle); return; }
  const p = player.root.position;
  const to = new THREE.Vector3(player.target.x - p.x, 0, player.target.z - p.z);
  const d = to.length();
  if (d < 0.08) { player.target = null; playerAnim(player.actions.idle); return; }
  const run = d > 6;
  const speed = run ? 4.5 : 1.6;
  to.normalize();
  const nx = p.x + to.x * Math.min(d, speed * dt), nz = p.z + to.z * Math.min(d, speed * dt);
  if (blocked(nx, nz)) { player.target = null; playerAnim(player.actions.idle); return; }
  p.x = nx; p.z = nz;
  p.y = Math.abs(p.x) > 3 && Math.abs(p.z) > 3 ? 0.12 : 0.0;
  const want = Math.atan2(to.x, to.z);
  let diff = want - player.root.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  player.root.rotation.y += diff * Math.min(1, dt * 12);
  playerAnim(run ? player.actions.run : player.actions.walk);
}

// ------------------------------------------------------------ light and sky
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 140 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const ambient = new THREE.AmbientLight();
scene.add(ambient);

function applyTime() {
  const t = data.times[night ? 'night' : 'day'];
  // The sun points along its pitch and yaw, like the Godot version
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(deg(t.sun.pitch), deg(t.sun.yaw), 0, 'YXZ'));
  sun.position.copy(dir).multiplyScalar(-70);
  sun.color = col(t.sun.color);
  sun.intensity = t.sun.energy * 3.0;
  sun.shadow.radius = t.sun.soft * 2;
  ambient.color = col(t.ambient.color);
  ambient.intensity = t.ambient.energy * 2.2;
  scene.background = col(t.bg);
  scene.fog = t.fog.density > 0 ? new THREE.FogExp2(col(t.fog.color), t.fog.density * 0.35) : null;
  lamps.forEach((l) => (l.visible = t.lamps));
  for (const [m, g, sign] of emissive) {
    const v = night ? g[1] : g[0];
    if (sign) m.color = col(data.materials[sign].color).multiplyScalar(1 + v * 0.6);
    else m.emissiveIntensity = v;
  }
  for (const m of Object.values(mats)) {
    const d = m.userData.base;
    if (d.wet) { m.roughness = night ? 0.15 : d.rough; m.color = col(d.color).multiplyScalar(night ? 0.6 : 1); }
  }
  bloom.strength = night ? 0.5 : 0.2;
  document.getElementById('time').textContent = night ? 'Day' : 'Night';
  document.getElementById('info').textContent = `three.js (web) · ${night ? 'night' : 'day'}`;
}

// ------------------------------------------------------------ screen effects
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, cam));
const ao = new GTAOPass(scene, cam, innerWidth, innerHeight);
ao.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1, thickness: 1.5, scale: 1 });
ao.blendIntensity = 0.8;
composer.addPass(ao);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.4, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const TS = data.tilt_shift;
const tilt = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, band: { value: TS.band },
    strength: { value: TS.strength }, saturation: { value: TS.saturation }, vignette: { value: TS.vignette } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 texel; uniform float band, strength, saturation, vignette; varying vec2 vUv;
    void main() {
      float d = max(abs((1.0 - vUv.y) - 0.52) - band, 0.0) / (0.5 - band);
      float r = d * d * strength;
      vec4 sum = vec4(0.0); float wsum = 0.0;
      for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
        float w = exp(-float(x * x + y * y) / 8.0);
        sum += texture2D(tDiffuse, vUv + vec2(float(x), float(y)) * texel * r) * w; wsum += w;
      }
      vec4 c = sum / wsum;
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      vec2 q = vUv - 0.5; c.rgb *= 1.0 - dot(q, q) * vignette;
      gl_FragColor = c;
    }`,
});
composer.addPass(tilt);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  ao.setSize(w, h);
  tilt.uniforms.texel.value.set(1 / (w * renderer.getPixelRatio()), 1 / (h * renderer.getPixelRatio()));
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------ controls
const zoomBy = (d) => (zoom = THREE.MathUtils.clamp(zoom + d, C.min, C.max));
document.getElementById('time').onclick = () => { night = !night; applyTime(); };
document.getElementById('zin').onclick = () => zoomBy(-3);
document.getElementById('zout').onclick = () => zoomBy(3);
document.getElementById('tl').onclick = () => (yawTarget -= 90);
document.getElementById('tr').onclick = () => (yawTarget += 90);
addEventListener('keydown', (e) => {
  if (e.key === 'n' || e.key === 'N') { night = !night; applyTime(); }
  if (e.key === 'q' || e.key === 'Q') yawTarget -= 90;
  if (e.key === 'e' || e.key === 'E') yawTarget += 90;
  if (e.key === '+' || e.key === '=') zoomBy(-3);
  if (e.key === '-') zoomBy(3);
});
addEventListener('wheel', (e) => zoomBy(Math.sign(e.deltaY) * 1.5));
const pointers = new Map();
let pinchDist = 0;
let tapStart = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tapStart = pointers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
});
renderer.domElement.addEventListener('pointerup', (e) => {
  // A quick tap that didn't drag sends the player walking there
  if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 10 && performance.now() - tapStart.t < 400) walkTo(e.clientX, e.clientY);
  tapStart = null;
});
addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); pinchDist = 0; });
addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinchDist = 0; });
addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const now = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, now);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) zoom = THREE.MathUtils.clamp(zoom * pinchDist / d, C.min, C.max);
    pinchDist = d;
  } else {
    // Slide the model under your finger
    const perPx = zoom / innerHeight;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion);
    const fwd = new THREE.Vector3(-back.x, 0, -back.z).normalize();
    focus.addScaledVector(right, -(now.x - prev.x) * perPx).addScaledVector(fwd, (now.y - prev.y) * perPx * 1.7);
    focus.x = THREE.MathUtils.clamp(focus.x, -14, 14);
    focus.z = THREE.MathUtils.clamp(focus.z, -14, 14);
  }
});

// ------------------------------------------------------------ loop
applyTime();
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  const step = dt * 360;
  yaw += THREE.MathUtils.clamp(yawTarget - yaw, -step, step);
  stepPlayer(dt);
  if (player.target) focus.lerp(new THREE.Vector3(player.root.position.x, 0, player.root.position.z), Math.min(1, dt * 1.5));
  for (const m of mixers) m.update(dt);
  // Portrait phones show the corner by width; landscape screens by height
  const aspect = innerWidth / innerHeight;
  const portrait = aspect < 1;
  const halfH = portrait ? zoom / aspect / 2 : zoom / 2;
  const halfW = halfH * aspect;
  Object.assign(cam, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
  cam.updateProjectionMatrix();
  cam.rotation.set(deg(C.pitch), deg(yaw), 0, 'YXZ');
  cam.position.copy(focus).add(new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion).multiplyScalar(C.distance));
  composer.render();
});
window.bakeoffReady = true;
