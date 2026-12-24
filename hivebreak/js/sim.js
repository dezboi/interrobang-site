// Game rules. No rendering here, so it also runs under Node for testing.
import { generateMaze, mulberry32, mod, wrapDelta, isWall, boxHitsWall, cellCenter } from './maze.js';

export const RADIUS = { player: 0.72, mite: 0.62, darter: 0.55, brute: 0.85, rival: 0.72, hive: 1.15 };
const SPEED = { player: 7.2, boost: 12.5, mite: 3.6, darter: 6.0, brute: 2.5, rival: 5.2 };
const HP = { mite: 1, darter: 1, brute: 3 };
export const SCORE = { mite: 10, darter: 20, brute: 40, rival: 250, hive: 500 };
export const HIVE_HP = 6;
const SHOT_SPEED = { player: 20, rival: 15, enemy: 11 };
export const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

export class Game {
  constructor(level, seed = Date.now()) {
    this.level = level;
    this.rand = mulberry32(seed);
    const big = level.hives > 6;
    this.maze = generateMaze(big ? 16 : 14, big ? 12 : 10, this.rand);
    this.events = [];
    this.enemies = [];
    this.shots = [];
    this.hives = [];
    this.rivals = [];
    this.score = 0;
    this.time = 0;
    this.state = 'playing';
    this.nextId = 1;
    this.flow = new Int16Array(this.maze.w * this.maze.h);
    this.flowTimer = 0;
    this.kills = { swarm: 0, hives: 0, rivals: 0 };

    const cells = [];
    for (let y = 0; y < this.maze.rows; y++)
      for (let x = 0; x < this.maze.cols; x++) cells.push(cellCenter(x, y));
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    const start = cells.pop();
    this.player = { id: 0, ...start, r: RADIUS.player, dx: 1, dy: 0, face: 0, lives: level.lives,
      cooldown: 0, invulnerable: 2.5, energy: 1, boosting: false, moving: false };

    const far = (min) => {
      let i = cells.findIndex((c) => this.distance(c, start) >= min);
      if (i < 0) i = 0;
      return cells.splice(i, 1)[0];
    };
    for (let i = 0; i < level.hives; i++) {
      this.hives.push({ id: this.nextId++, ...far(16), r: RADIUS.hive, hp: HIVE_HP,
        timer: 1 + this.rand() * 2, hurt: 0 });
    }
    for (let i = 0; i < level.rivals; i++) {
      this.rivals.push({ id: this.nextId++, ...far(20), r: RADIUS.rival, dx: -1, dy: 0, face: Math.PI,
        lives: 3, cooldown: 1, invulnerable: 2, think: 0, moving: false, color: i });
    }
    this.updateFlow();
  }

  distance(a, b) {
    return Math.hypot(wrapDelta(b.x - a.x, this.maze.w), wrapDelta(b.y - a.y, this.maze.h));
  }

  get hivesLeft() { return this.hives.length; }
  get swarmLeft() { return this.enemies.length; }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  // Breadth-first distances to the player; enemies walk downhill to hunt.
  updateFlow() {
    const { w, h, tiles } = this.maze;
    const flow = this.flow.fill(-1);
    const start = mod(Math.floor(this.player.y), h) * w + mod(Math.floor(this.player.x), w);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    queue[tail++] = start;
    flow[start] = 0;
    while (head < tail) {
      const at = queue[head++], x = at % w, y = (at - x) / w;
      for (const n of [y * w + (x + 1) % w, y * w + (x + w - 1) % w,
        ((y + 1) % h) * w + x, ((y + h - 1) % h) * w + x]) {
        if (flow[n] < 0 && !tiles[n]) { flow[n] = flow[at] + 1; queue[tail++] = n; }
      }
    }
  }

  flowAt(x, y) {
    return this.flow[mod(Math.floor(y), this.maze.h) * this.maze.w + mod(Math.floor(x), this.maze.w)];
  }

  // Moves a body one axis at a time. Returns true if a wall stopped it.
  move(body, vx, vy, dt, assist = false) {
    const r = body.r;
    let blocked = false;
    for (const axis of ['x', 'y']) {
      const v = axis === 'x' ? vx : vy;
      if (!v) continue;
      const before = body[axis];
      body[axis] = before + v * dt;
      if (!boxHitsWall(this.maze, body.x, body.y, r)) continue;
      body[axis] = v > 0 ? Math.floor(before + v * dt + r) - r - 0.001
        : Math.floor(before + v * dt - r) + 1 + r + 0.001;
      if (boxHitsWall(this.maze, body.x, body.y, r)) body[axis] = before;
      // Clipped a corner while heading straight: slide into the opening.
      const straight = axis === 'x' ? !vy : !vx;
      if (assist && straight) {
        const other = axis === 'x' ? 'y' : 'x';
        const keep = body[other];
        for (const nudge of [0.25, -0.25, 0.5, -0.5, 0.75, -0.75]) {
          const probe = { x: body.x, y: body.y };
          probe[other] = keep + nudge;
          probe[axis] += Math.sign(v) * 0.3;
          if (!boxHitsWall(this.maze, probe.x, probe.y, r)) {
            body[other] = keep + Math.sign(nudge) * Math.min(Math.abs(nudge), Math.abs(v) * dt);
            return false;
          }
        }
      }
      blocked = true;
    }
    body.x = mod(body.x, this.maze.w);
    body.y = mod(body.y, this.maze.h);
    return blocked;
  }

  fire(owner, from, dx, dy) {
    const len = Math.hypot(dx, dy);
    const speed = SHOT_SPEED[owner];
    this.shots.push({ id: this.nextId++, owner, shooter: from.id, x: from.x, y: from.y,
      vx: (dx / len) * speed, vy: (dy / len) * speed, life: owner === 'player' ? 1.4 : 2.2,
      bounces: dx && dy && this.level.bounce && owner !== 'enemy' ? 4 : 0 });
    this.emit('shot', { owner, x: from.x, y: from.y });
  }

  // input: { mx, my, fx, fy, boost } with each axis in -1..1
  update(dt, input) {
    if (this.state !== 'playing') return;
    this.time += dt;
    this.updatePlayer(dt, input);
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) { this.updateFlow(); this.flowTimer = 0.2; }
    this.updateHives(dt);
    for (const e of this.enemies) this.updateEnemy(e, dt);
    for (const r of this.rivals) this.updateRival(r, dt);
    this.updateShots(dt);
    this.updateContacts();
    this.enemies = this.enemies.filter((e) => !e.dead);
    this.hives = this.hives.filter((e) => !e.dead);
    this.rivals = this.rivals.filter((e) => !e.dead);
    if (this.state === 'playing' && !this.hives.length && !this.enemies.length && !this.rivals.length) {
      this.state = 'won';
      this.score += this.player.lives * 1000;
      this.emit('won');
    }
  }

  updatePlayer(dt, input) {
    const p = this.player;
    p.cooldown -= dt;
    p.invulnerable = Math.max(0, p.invulnerable - dt);
    const { mx = 0, my = 0, fx = 0, fy = 0 } = input;
    p.moving = !!(mx || my);
    p.boosting = !!input.boost && p.moving && p.energy > 0.02;
    p.energy = Math.min(1, Math.max(0, p.energy + (p.boosting ? -0.45 : 0.16) * dt));
    if (p.moving) {
      p.dx = mx; p.dy = my;
      const speed = (p.boosting ? SPEED.boost : SPEED.player) / Math.hypot(mx, my);
      const hit = this.move(p, mx * speed, my * speed, dt, true);
      if (hit && this.level.zapWalls && !p.invulnerable) this.hurtPlayer('wall');
    }
    p.face = fx || fy ? Math.atan2(fy, fx) : p.moving ? Math.atan2(my, mx) : p.face;
    if ((fx || fy) && p.cooldown <= 0) {
      this.fire('player', p, fx, fy);
      p.cooldown = 0.16;
    }
  }

  hurtPlayer(cause) {
    const p = this.player;
    if (p.invulnerable || this.state !== 'playing') return;
    p.lives--;
    this.emit('playerHit', { x: p.x, y: p.y, cause });
    if (p.lives <= 0) { this.state = 'lost'; this.emit('lost'); return; }
    this.respawn(p);
    p.invulnerable = 2.5;
    p.energy = 1;
    this.shots = this.shots.filter((s) => s.owner === 'player');
    this.updateFlow();
  }

  // Put a body in the room farthest from trouble (among a random sample).
  respawn(body) {
    let best = null, bestD = -1;
    const threats = [...this.enemies, ...this.hives, ...this.rivals.filter((r) => r !== body)];
    if (body !== this.player) threats.push(this.player);
    for (let i = 0; i < 24; i++) {
      const c = cellCenter(Math.floor(this.rand() * this.maze.cols), Math.floor(this.rand() * this.maze.rows));
      let d = 1e9;
      for (const t of threats) d = Math.min(d, this.distance(c, t));
      if (d > bestD) { bestD = d; best = c; }
    }
    body.x = best.x; body.y = best.y;
  }

  updateHives(dt) {
    const L = this.level;
    for (const hive of this.hives) {
      hive.hurt = Math.max(0, hive.hurt - dt);
      hive.timer -= dt;
      if (hive.timer > 0) continue;
      hive.timer = 2.5 + this.rand() * 3;
      if (this.enemies.length >= L.maxSwarm) continue;
      const roll = this.rand();
      const type = L.brutes && roll < 0.1 ? 'brute' : L.darters && roll < 0.32 ? 'darter' : 'mite';
      // Born in one of the eight directions, at the hive's edge.
      const [dx, dy] = DIRS[Math.floor(this.rand() * 8)];
      const e = { id: this.nextId++, type, x: hive.x + dx * 0.6, y: hive.y + dy * 0.6, r: RADIUS[type],
        hp: HP[type], dir: [dx, dy], think: 0.3, cooldown: 1 + this.rand(), face: Math.atan2(dy, dx) };
      this.enemies.push(e);
      this.emit('spawn', { x: e.x, y: e.y });
    }
  }

  // Which of the eight directions points at the target, if it is lined up
  // and nothing is in the way.
  aim(from, to, range) {
    const dx = wrapDelta(to.x - from.x, this.maze.w), dy = wrapDelta(to.y - from.y, this.maze.h);
    const d = Math.hypot(dx, dy);
    if (d > range || d < 0.1) return null;
    const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const [ax, ay] = DIRS[mod(step, 8)];
    const off = Math.abs(dx * ay - dy * ax) / Math.hypot(ax, ay);
    if (off > 0.75) return null;
    for (let t = 0.5; t < d; t += 0.5)
      if (isWall(this.maze, from.x + (dx * t) / d, from.y + (dy * t) / d)) return null;
    return [ax, ay];
  }

  // Head toward the neighbouring tile that is closer to the player.
  downhill(body) {
    const tx = Math.floor(body.x), ty = Math.floor(body.y);
    let best = this.flowAt(tx, ty), dir = null;
    for (const [dx, dy] of DIRS) {
      const d = this.flowAt(tx + dx, ty + dy);
      if (d < 0 || d >= best) continue;
      if (boxHitsWall(this.maze, tx + dx + 0.5, ty + dy + 0.5, body.r)) continue;
      best = d;
      dir = [wrapDelta(tx + dx + 0.5 - body.x, this.maze.w), wrapDelta(ty + dy + 0.5 - body.y, this.maze.h)];
    }
    return dir;
  }

  updateEnemy(e, dt) {
    if (e.dead) return;
    const L = this.level;
    e.think -= dt;
    e.cooldown -= dt;
    const near = this.flowAt(e.x, e.y);
    const sight = e.type === 'darter' ? 22 : 14 + L.accuracy * 14;
    if (e.think <= 0) {
      e.think = 0.18 + this.rand() * 0.25;
      const hunting = near >= 0 && near < sight && this.rand() < 0.45 + L.accuracy * 0.5;
      const dir = hunting ? this.downhill(e) : null;
      if (dir) e.dir = dir;
      else if (this.rand() < 0.25) e.dir = DIRS[Math.floor(this.rand() * 8)];
    }
    const len = Math.hypot(e.dir[0], e.dir[1]) || 1;
    const vx = (e.dir[0] / len) * SPEED[e.type], vy = (e.dir[1] / len) * SPEED[e.type];
    e.face = Math.atan2(vy, vx);
    if (this.move(e, vx, vy, dt)) {
      e.dir = DIRS[Math.floor(this.rand() * 8)];
      e.think = 0.2;
    }
    if (e.type !== 'darter' && e.cooldown <= 0) {
      const aim = this.aim(e, this.player, 16);
      if (aim) {
        // Poor shots often loose one in a neighbouring direction instead.
        let k = DIRS.findIndex((d) => d[0] === aim[0] && d[1] === aim[1]);
        if (this.rand() > L.accuracy) k = mod(k + (this.rand() < 0.5 ? 1 : -1), 8);
        this.fire('enemy', e, DIRS[k][0], DIRS[k][1]);
        e.cooldown = (e.type === 'brute' ? 1.2 : 2.6) - L.accuracy + this.rand();
      }
    }
  }

  updateRival(r, dt) {
    r.think -= dt;
    r.cooldown -= dt;
    r.invulnerable = Math.max(0, r.invulnerable - dt);
    const targets = [this.player, ...this.hives, ...this.enemies];
    if (r.cooldown <= 0) {
      for (const t of targets) {
        if (t.dead) continue;
        const aim = this.aim(r, t, 13);
        if (!aim) continue;
        this.fire('rival', r, aim[0], aim[1]);
        r.cooldown = 1.1 - this.level.accuracy * 0.5 + this.rand() * 0.5;
        break;
      }
    }
    if (r.think <= 0) {
      r.think = 0.2;
      const dir = this.distance(r, this.player) < 30 && this.distance(r, this.player) > 5 ? this.downhill(r) : null;
      if (dir) r.dir2 = dir;
      else if (!r.dir2 || this.rand() < 0.15) r.dir2 = DIRS[Math.floor(this.rand() * 8)];
    }
    const [dx, dy] = r.dir2, len = Math.hypot(dx, dy) || 1;
    r.moving = true;
    r.face = Math.atan2(dy, dx);
    if (this.move(r, (dx / len) * SPEED.rival, (dy / len) * SPEED.rival, dt, true))
      r.dir2 = DIRS[Math.floor(this.rand() * 8)];
  }

  hurtRival(r) {
    if (r.invulnerable || r.dead) return;
    r.lives--;
    this.emit('rivalHit', { x: r.x, y: r.y });
    if (r.lives <= 0) {
      r.dead = true;
      this.kills.rivals++;
      this.score += SCORE.rival;
    } else {
      this.respawn(r);
      r.invulnerable = 2;
    }
  }

  damageEnemy(e, byPlayer) {
    if (--e.hp > 0) { this.emit('thud', { x: e.x, y: e.y }); return; }
    e.dead = true;
    if (byPlayer) { this.score += SCORE[e.type]; this.kills.swarm++; }
    this.emit('pop', { x: e.x, y: e.y, kind: e.type });
  }

  damageHive(h, shot) {
    if (shot.owner === 'enemy' && this.level.armoredHives && this.rand() < 0.85) {
      this.emit('thud', { x: shot.x, y: shot.y });
      return;
    }
    h.hp--;
    h.hurt = 0.25;
    this.emit('thud', { x: shot.x, y: shot.y });
    if (h.hp <= 0) {
      h.dead = true;
      if (shot.owner === 'player') { this.score += SCORE.hive; this.kills.hives++; }
      this.emit('hiveDown', { x: h.x, y: h.y });
    }
  }

  // Returns true if the shot struck something and is used up.
  shotHits(s) {
    const touching = (b, pad = 0.15) => !b.dead && b.id !== s.shooter && this.distance(s, b) < b.r + pad;
    if (s.owner !== 'player' && touching(this.player, 0)) {
      if (this.player.invulnerable) return false;
      this.hurtPlayer(s.owner);
      return true;
    }
    for (const h of this.hives) if (touching(h)) { this.damageHive(h, s); return true; }
    if (s.owner !== 'rival') {
      for (const r of this.rivals) if (touching(r, 0)) { this.hurtRival(r); return true; }
    }
    // Enemy fire passes over their own kind.
    if (s.owner !== 'enemy') {
      for (const e of this.enemies) if (touching(e)) { this.damageEnemy(e, s.owner === 'player'); return true; }
    }
    return false;
  }

  updateShots(dt) {
    const shots = this.shots;
    for (const s of shots) {
      s.life -= dt;
      const steps = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vy) * dt) / 0.3));
      const h = dt / steps;
      for (let i = 0; i < steps && s.life > 0; i++) {
        const nx = s.x + s.vx * h, ny = s.y + s.vy * h;
        if (isWall(this.maze, nx, ny)) {
          if (s.bounces <= 0) { s.life = 0; this.emit('spark', { x: s.x, y: s.y, owner: s.owner }); break; }
          s.bounces--;
          const hitX = isWall(this.maze, nx, s.y), hitY = isWall(this.maze, s.x, ny);
          if (hitX || !hitY) s.vx = -s.vx;
          if (hitY || !hitX) s.vy = -s.vy;
          this.emit('bounce', { x: s.x, y: s.y });
          continue;
        }
        s.x = mod(nx, this.maze.w);
        s.y = mod(ny, this.maze.h);
        if (this.shotHits(s)) s.life = 0;
      }
    }
    // hurtPlayer may have replaced the list mid-loop.
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  updateContacts() {
    const p = this.player;
    for (const e of this.enemies) {
      if (e.dead || p.invulnerable || this.distance(p, e) > p.r + e.r - 0.15) continue;
      e.dead = true;
      this.emit('pop', { x: e.x, y: e.y, kind: e.type });
      this.hurtPlayer(e.type);
    }
    for (const h of this.hives) {
      if (!p.invulnerable && this.distance(p, h) < p.r + h.r - 0.3) this.hurtPlayer('hive');
    }
  }
}
