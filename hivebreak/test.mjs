// node hivebreak/test.mjs — plays every level with a random bot.
import assert from 'node:assert';
import { Game } from './js/sim.js';
import { LETTERS, makeLevel } from './js/levels.js';
import { generateMaze, mulberry32, boxHitsWall } from './js/maze.js';

for (let seed = 0; seed < 200; seed++) {
  const m = generateMaze(14, 10, mulberry32(seed));
  const open = m.tiles.indexOf(0), seen = new Set([open]), q = [open];
  while (q.length) {
    const at = q.pop(), x = at % m.w, y = (at - x) / m.w;
    for (const n of [y * m.w + (x + 1) % m.w, y * m.w + (x + m.w - 1) % m.w,
      ((y + 1) % m.h) * m.w + x, ((y + m.h - 1) % m.h) * m.w + x])
      if (!m.tiles[n] && !seen.has(n)) { seen.add(n); q.push(n); }
  }
  assert.equal(seen.size, m.tiles.filter((t) => !t).length, 'maze is fully connected');
}

const rand = mulberry32(7), pick = () => Math.floor(rand() * 3) - 1;
let levels = 0, losses = 0;
for (const letter of LETTERS) for (let n = 1; n <= 9; n++) {
  const g = new Game(makeLevel(letter, n), levels * 31 + 1);
  let input = {};
  for (let f = 0; f < 60 * 40 && g.state === 'playing'; f++) {
    if (f % 30 === 0) input = { mx: pick(), my: pick(), fx: pick(), fy: pick(), boost: rand() < 0.2 };
    g.update(1 / 60, input);
    g.events.length = 0;
    assert(g.enemies.length <= g.level.maxSwarm, 'swarm cap respected');
    for (const b of [g.player, ...g.enemies, ...g.rivals])
      assert(Number.isFinite(b.x + b.y) && !boxHitsWall(g.maze, b.x, b.y, b.r - 0.02), `body in wall on ${letter}${n}`);
  }
  if (g.state === 'lost') losses++;
  levels++;
}
assert.equal(levels, 234);

// Winning: remove everything but one weak hive and shoot it.
const g = new Game(makeLevel('A', 1, { hives: 1 }), 5);
const h = g.hives[0];
Object.assign(g.player, { x: h.x - 1.4, y: h.y, invulnerable: 99 });
for (let f = 0; f < 600 && g.state === 'playing'; f++) {
  g.enemies.length = 0;
  g.update(1 / 60, { fx: 1 });
}
assert.equal(g.state, 'won');
console.log(`ok: ${levels} levels simulated, ${losses} bot deaths, win condition reached`);
