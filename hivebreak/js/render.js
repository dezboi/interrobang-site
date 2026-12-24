// Draws a Game. The field wraps, so everything is placed at whichever copy
// of its position is nearest the player.
import * as THREE from '../lib/three.module.min.js';
import { wrapDelta } from './maze.js';
import { miteGeometry, darterGeometry, bruteGeometry, makeLumen, makeRival, makeHive, material, glow } from './models.js';

const WALL_H = 1.15, MAX_SHOTS = 600, MAX_SPARKS = 500;
const dummy = new THREE.Object3D();

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070a14');
    this.scene.fog = new THREE.Fog('#070a14', 45, 80);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);
    this.tilt = 0;
    this.shake = 0;

    this.scene.add(new THREE.HemisphereLight('#bcd4ff', '#2a1d3a', 1.5));
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
    this.scene.add(this.sun, this.sun.target);

    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.geo = { mite: miteGeometry(), darter: darterGeometry(), brute: bruteGeometry(),
      shot: new THREE.BoxGeometry(0.7, 0.18, 0.18), spark: new THREE.BoxGeometry(0.16, 0.16, 0.16) };
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  instanced(geo, mat, count, shadow = false) {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.castShadow = shadow;
    m.frustumCulled = false;
    m.count = 0;
    this.world.add(m);
    return m;
  }

  load(game) {
    this.world.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    this.world.clear();
    this.game = game;
    this.sparks = [];
    const { maze, level } = game;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(maze.w * 3, maze.h * 3),
      new THREE.MeshStandardMaterial({ map: this.floorTexture(maze), roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(maze.w / 2, 0, maze.h / 2);
    floor.receiveShadow = true;
    this.world.add(floor);

    // Walls and their glowing caps, repeated 3x3 for the wrap.
    const spots = [];
    for (let y = 0; y < maze.h; y++)
      for (let x = 0; x < maze.w; x++) if (maze.tiles[y * maze.w + x]) spots.push([x + 0.5, y + 0.5]);
    const zap = level.zapWalls;
    const walls = this.instanced(new THREE.BoxGeometry(1, WALL_H, 1),
      new THREE.MeshStandardMaterial({ color: zap ? '#4a2038' : '#26346b', roughness: 0.6 }), spots.length * 9, true);
    const caps = this.instanced(new THREE.BoxGeometry(1, 0.1, 1),
      glow(zap ? '#ff5a3c' : '#3f7df0'), spots.length * 9);
    walls.receiveShadow = true;
    let n = 0;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const [x, z] of spots) {
      dummy.position.set(x + ox * maze.w, WALL_H / 2, z + oz * maze.h);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      walls.setMatrixAt(n, dummy.matrix);
      dummy.position.y = WALL_H + 0.05;
      dummy.scale.set(zap ? 0.55 : 0.8, 1, zap ? 0.55 : 0.8);
      dummy.updateMatrix();
      caps.setMatrixAt(n++, dummy.matrix);
    }
    walls.count = caps.count = n;
    this.caps = caps;

    const mat = material();
    this.swarm = {};
    for (const type of ['mite', 'darter', 'brute'])
      this.swarm[type] = this.instanced(this.geo[type], mat, level.maxSwarm, true);
    this.shots = this.instanced(this.geo.shot, glow('#ffffff'), MAX_SHOTS);
    this.sparkMesh = this.instanced(this.geo.spark, glow('#ffffff'), MAX_SPARKS);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_SHOTS; i++) this.shots.setColorAt(i, white);
    for (let i = 0; i < MAX_SPARKS; i++) this.sparkMesh.setColorAt(i, white);

    this.player = makeLumen();
    this.world.add(this.player);
    this.actors = new Map();
    for (const h of game.hives) this.addActor(h.id, makeHive());
    for (const r of game.rivals) this.addActor(r.id, makeRival(r.color));
  }

  addActor(id, object) { this.actors.set(id, object); this.world.add(object); }

  floorTexture(maze) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#151b2e';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#1a2238';
    g.fillRect(4, 4, 56, 56);
    g.fillRect(68, 68, 56, 56);
    g.strokeStyle = '#232d4a';
    g.lineWidth = 2;
    for (const v of [0, 64, 128]) {
      g.beginPath(); g.moveTo(v, 0); g.lineTo(v, 128); g.moveTo(0, v); g.lineTo(128, v); g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set((maze.w * 3) / 4, (maze.h * 3) / 4);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  burst(x, y, color, count, speed = 7) {
    for (let i = 0; i < count && this.sparks.length < MAX_SPARKS; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      this.sparks.push({ x, y, h: 0.7, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: Math.random() * 6,
        life: 0.35 + Math.random() * 0.4, color: new THREE.Color(color) });
    }
  }

  onEvent(e) {
    if (e.type === 'pop') this.burst(e.x, e.y, { mite: '#ff4fa3', darter: '#ffc233', brute: '#6fe08a' }[e.kind], 14);
    else if (e.type === 'spark') this.burst(e.x, e.y, e.owner === 'player' ? '#8dfcff' : '#ff7a59', 4, 4);
    else if (e.type === 'thud') this.burst(e.x, e.y, '#ffd34d', 6, 5);
    else if (e.type === 'hiveDown') { this.burst(e.x, e.y, '#ffb347', 90, 12); this.burst(e.x, e.y, '#ff4f8b', 40, 8); this.shake = 0.5; }
    else if (e.type === 'playerHit') { this.burst(e.x, e.y, '#8dfcff', 60, 10); this.shake = 0.7; }
    else if (e.type === 'rivalHit') this.burst(e.x, e.y, '#ff6b2c', 30, 9);
  }

  draw(dt, time) {
    const game = this.game;
    if (!game) return;
    const { w, h } = game.maze, p = game.player;
    const rx = (x) => p.x + wrapDelta(x - p.x, w);
    const rz = (y) => p.y + wrapDelta(y - p.y, h);

    this.animate(this.player, p, p.x, p.y, time);
    this.player.visible = !this.hidePlayer && game.state !== 'lost' && (!p.invulnerable || Math.floor(time * 12) % 2 === 0);

    const counts = { mite: 0, darter: 0, brute: 0 };
    for (const e of game.enemies) {
      const bob = e.type === 'darter' ? Math.sin(time * 9 + e.id) * 0.14 : Math.abs(Math.sin(time * 11 + e.id)) * 0.07;
      dummy.position.set(rx(e.x), bob, rz(e.y));
      dummy.rotation.set(e.type === 'darter' ? Math.sin(time * 7 + e.id) * 0.35 : 0, -e.face,
        e.type === 'mite' ? Math.sin(time * 14 + e.id) * 0.08 : 0, 'YXZ');
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.swarm[e.type].setMatrixAt(counts[e.type]++, dummy.matrix);
    }
    for (const type in counts) {
      this.swarm[type].count = counts[type];
      this.swarm[type].instanceMatrix.needsUpdate = true;
    }

    const alive = new Set();
    for (const hive of game.hives) {
      const o = this.actors.get(hive.id);
      alive.add(hive.id);
      o.position.set(rx(hive.x), 0, rz(hive.y));
      const s = 1 + Math.sin(time * 3 + hive.id) * 0.03 + hive.hurt * 0.5;
      o.scale.set(s, s * (0.7 + 0.3 * Math.min(1, hive.hp / 6)), s);
      o.userData.core.rotation.set(time, time * 1.7, 0);
      o.userData.doorMat.color.set(hive.hurt > 0 ? '#ffffff' : '#ff4f8b');
    }
    for (const r of game.rivals) {
      alive.add(r.id);
      const o = this.actors.get(r.id);
      this.animate(o, r, rx(r.x), rz(r.y), time);
      o.visible = !r.invulnerable || Math.floor(time * 12) % 2 === 0;
    }
    for (const [id, o] of this.actors) if (!alive.has(id)) { this.world.remove(o); this.actors.delete(id); }

    let n = 0;
    const color = new THREE.Color();
    for (const s of game.shots) {
      if (n >= MAX_SHOTS) break;
      dummy.position.set(rx(s.x), 0.7, rz(s.y));
      dummy.rotation.set(0, -Math.atan2(s.vy, s.vx), 0);
      dummy.updateMatrix();
      this.shots.setMatrixAt(n, dummy.matrix);
      this.shots.setColorAt(n++, color.set(s.owner === 'player' ? '#9dfcff' : s.owner === 'rival' ? '#c29bff' : '#ff6a4d'));
    }
    this.shots.count = n;

    n = 0;
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    for (const s of this.sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vh -= 18 * dt;
      s.h = Math.max(0.08, s.h + s.vh * dt);
      dummy.position.set(rx(s.x), s.h, rz(s.y));
      dummy.rotation.set(s.life * 9, s.life * 7, 0);
      dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(n, dummy.matrix);
      this.sparkMesh.setColorAt(n++, s.color);
    }
    this.sparkMesh.count = n;
    for (const m of [this.shots, this.sparkMesh]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    if (game.level.zapWalls) this.caps.material.color.setHSL(0.02, 1, 0.52 + Math.sin(time * 20) * 0.07);

    // Camera: tilted or nearly straight down, pulled back on narrow screens.
    const dist = 30 * Math.max(1, 0.95 / this.camera.aspect) ** 0.6;
    const [up, back] = this.tilt ? [0.99, 0.12] : [0.82, 0.57];
    this.shake = Math.max(0, this.shake - dt);
    const jx = (Math.random() - 0.5) * this.shake, jz = (Math.random() - 0.5) * this.shake;
    this.camera.position.set(p.x + jx, dist * up, p.y + dist * back + jz);
    this.camera.lookAt(p.x + jx, 0, p.y + jz);
    this.sun.position.set(p.x - 14, 30, p.y - 8);
    this.sun.target.position.set(p.x, 0, p.y);
    this.renderer.render(this.scene, this.camera);
  }

  animate(object, body, x, z, time) {
    const { body: torso, feet } = object.userData;
    object.position.set(x, 0, z);
    object.rotation.y = -body.face;
    const step = body.moving ? Math.sin(time * (body.boosting ? 22 : 14)) : 0;
    torso.position.y = Math.abs(step) * 0.08;
    feet[0].position.x = step * 0.28;
    feet[1].position.x = -step * 0.28;
  }
}
