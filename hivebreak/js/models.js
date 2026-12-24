// All creatures are built from primitives here. Every model faces +x, y is up.
import * as THREE from '../lib/three.module.min.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();

// part(geometry, colour, position, rotation, scale)
function part(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(M.compose(new THREE.Vector3(...pos), Q.setFromEuler(E.set(...rot)), new THREE.Vector3(...scale)));
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function merge(parts) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const data = new Float32Array(parts.reduce((n, p) => n + p.attributes[name].array.length, 0));
    let at = 0;
    for (const p of parts) { data.set(p.attributes[name].array, at); at += p.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  return out;
}

const ball = (r, d = 14) => new THREE.SphereGeometry(r, d, Math.ceil(d * 0.7));
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cyl = (a, b, h, n = 12) => new THREE.CylinderGeometry(a, b, h, n);
const cone = (r, h, n = 10) => new THREE.ConeGeometry(r, h, n);

export const material = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
export const glow = (color) => new THREE.MeshBasicMaterial({ color });

// Mite: a six-legged magenta beetle with pincers.
export function miteGeometry() {
  const parts = [
    part(ball(0.45), '#d62f7f', [-0.08, 0.5, 0], [0, 0, 0], [1.15, 0.75, 1]),
    part(box(0.95, 0.06, 0.05), '#4a0d2c', [-0.1, 0.84, 0]),
    part(ball(0.27), '#6d1644', [0.45, 0.45, 0]),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(ball(0.11, 8), '#fff7c2', [0.62, 0.55, s * 0.15]));
    parts.push(part(cone(0.07, 0.34, 6), '#ffd9ea', [0.76, 0.34, s * 0.19], [s * 0.4, 0, -Math.PI / 2]));
    for (const x of [-0.38, -0.05, 0.28])
      parts.push(part(box(0.09, 0.5, 0.09), '#4a0d2c', [x, 0.24, s * 0.48], [-s * 0.7, 0, 0]));
  }
  return merge(parts);
}

// Darter: a yellow arrowhead with swept fins that hovers.
export function darterGeometry() {
  const parts = [
    part(cone(0.32, 1.1, 6), '#ffb21e', [0.05, 0.6, 0], [0, 0, -Math.PI / 2], [0.7, 1, 1]),
    part(ball(0.16, 8), '#e53d1f', [-0.45, 0.6, 0]),
    part(ball(0.1, 8), '#1c1020', [0.22, 0.76, 0]),
  ];
  for (const s of [-1, 1])
    parts.push(part(cone(0.2, 0.75, 3), '#ff7a18', [-0.22, 0.6, s * 0.4], [s * Math.PI / 2, 0, s * 0.6], [1, 1, 0.25]));
  return merge(parts);
}

// Brute: a slow armoured dome with rivets and a horn.
export function bruteGeometry() {
  const parts = [
    part(new THREE.SphereGeometry(0.78, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#3f9b57', [0, 0.28, 0]),
    part(cyl(0.82, 0.82, 0.16, 16), '#1f5233', [0, 0.28, 0]),
    part(ball(0.3), '#8fc46a', [0.72, 0.36, 0]),
    part(cone(0.12, 0.45, 8), '#f1e7c2', [0.92, 0.62, 0], [0, 0, -0.7]),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(part(cone(0.13, 0.28, 6), '#f1e7c2', [Math.cos(a) * 0.46, 0.96, Math.sin(a) * 0.46],
      [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]));
  }
  for (const s of [-1, 1]) {
    parts.push(part(ball(0.09, 8), '#ff3b30', [0.96, 0.42, s * 0.14]));
    for (const x of [-0.4, 0.35]) parts.push(part(ball(0.19, 8), '#1f5233', [x, 0.16, s * 0.62]));
  }
  return merge(parts);
}

const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };

// Lumen, the player: a lantern robot with a visor, a lamp and a blaster.
export function makeLumen() {
  const g = new THREE.Group(), mat = material();
  const body = new THREE.Group();
  body.add(mesh(merge([
    part(new THREE.CapsuleGeometry(0.46, 0.3, 6, 16), '#19c6c0', [0, 0.82, 0]),
    part(cyl(0.49, 0.49, 0.14, 18), '#f4f1e8', [0, 0.66, 0]),
    part(box(0.24, 0.26, 0.66), '#10202e', [0.36, 1.04, 0]),
    part(box(0.34, 0.5, 0.42), '#0e7e86', [-0.46, 0.82, 0]),
    part(cyl(0.035, 0.035, 0.34, 6), '#f4f1e8', [-0.08, 1.56, 0]),
    part(cyl(0.13, 0.17, 0.62, 10), '#2b3a4d', [0.42, 0.62, 0.42], [0, 0, -Math.PI / 2]),
    part(cyl(0.16, 0.16, 0.12, 10), '#ff8a3d', [0.72, 0.62, 0.42], [0, 0, -Math.PI / 2]),
  ]), mat));
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(ball(0.075, 8), glow('#8dfcff'));
    eye.position.set(0.49, 1.05, s * 0.16);
    body.add(eye);
  }
  const lamp = new THREE.Mesh(ball(0.14), glow('#ffe27a'));
  lamp.position.set(-0.08, 1.78, 0);
  body.add(lamp);
  const feet = [-1, 1].map((s) => {
    const f = mesh(merge([part(ball(0.21, 10), '#f4f1e8', [0, 0, 0], [0, 0, 0], [1.35, 0.7, 1])]), mat);
    f.position.set(0, 0.15, s * 0.26);
    g.add(f);
    return f;
  });
  g.add(body);
  g.userData = { body, feet };
  return g;
}

// Rival players: boxy horned walkers, each in its own colour.
export function makeRival(index) {
  const color = ['#ff6b2c', '#9b6bff', '#e8e8f0'][index % 3];
  const g = new THREE.Group(), mat = material();
  const body = new THREE.Group();
  body.add(mesh(merge([
    part(box(0.82, 0.74, 0.86), color, [0, 0.86, 0]),
    part(box(0.6, 0.2, 0.66), '#1b1726', [0, 1.33, 0]),
    part(box(0.08, 0.14, 0.6), '#ff2d55', [0.43, 1.02, 0]),
    part(cone(0.11, 0.42, 6), '#1b1726', [0, 1.6, 0.34], [0.35, 0, 0]),
    part(cone(0.11, 0.42, 6), '#1b1726', [0, 1.6, -0.34], [-0.35, 0, 0]),
    part(box(0.6, 0.18, 0.18), '#2b3a4d', [0.55, 0.74, 0.48]),
  ]), mat));
  const feet = [-1, 1].map((s) => {
    const f = mesh(merge([part(box(0.5, 0.26, 0.24), '#1b1726')]), mat);
    f.position.set(0, 0.2, s * 0.27);
    g.add(f);
    return f;
  });
  g.add(body);
  g.userData = { body, feet };
  return g;
}

// Hive: a mound of stacked wax rings with glowing doorways and pods.
export function makeHive() {
  const g = new THREE.Group(), mat = material();
  const parts = [];
  [[1.25, 0.34], [1.05, 0.34], [0.82, 0.34], [0.56, 0.3]].forEach(([r, h], i) => {
    parts.push(part(cyl(r * 0.82, r, h, 6), i % 2 ? '#b8742a' : '#8d5320', [0, 0.17 + i * 0.32, 0], [0, i * 0.5, 0]));
  });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    parts.push(part(ball(0.22, 8), '#d99a3d', [Math.cos(a) * 0.88, 0.72, Math.sin(a) * 0.88]));
  }
  g.add(mesh(merge(parts), mat));
  const doorMat = glow('#ff4f8b');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const door = new THREE.Mesh(ball(0.17, 8), doorMat);
    door.position.set(Math.cos(a) * 1.02, 0.2, Math.sin(a) * 1.02);
    g.add(door);
  }
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34), glow('#ffd34d'));
  core.position.y = 1.55;
  g.add(core);
  g.userData = { core, doorMat };
  return g;
}
