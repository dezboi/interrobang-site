// A wrap-around (toroidal) maze on a tile grid. Each cell is a 3x3 room
// with a one-tile wall on its west and north sides.
export const CELL = 4;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mod = (v, m) => ((v % m) + m) % m;
// Shortest signed difference on a loop of length m.
export const wrapDelta = (d, m) => mod(d + m / 2, m) - m / 2;

export function generateMaze(cols, rows, rand, extraOpenings = 0.22) {
  const openE = new Uint8Array(cols * rows);
  const openS = new Uint8Array(cols * rows);
  const seen = new Uint8Array(cols * rows);
  const idx = (x, y) => mod(y, rows) * cols + mod(x, cols);
  const carve = (x, y, dx, dy) => {
    if (dx === 1) openE[idx(x, y)] = 1;
    else if (dx === -1) openE[idx(x - 1, y)] = 1;
    else if (dy === 1) openS[idx(x, y)] = 1;
    else openS[idx(x, y - 1)] = 1;
  };
  const stack = [[0, 0]];
  seen[0] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !seen[idx(x + dx, y + dy)]);
    if (!options.length) { stack.pop(); continue; }
    const [dx, dy] = options[Math.floor(rand() * options.length)];
    carve(x, y, dx, dy);
    seen[idx(x + dx, y + dy)] = 1;
    stack.push([mod(x + dx, cols), mod(y + dy, rows)]);
  }
  // Knock out extra walls so there is always another way round.
  for (let i = 0; i < cols * rows; i++) {
    if (!openE[i] && rand() < extraOpenings) openE[i] = 1;
    if (!openS[i] && rand() < extraOpenings) openS[i] = 1;
  }

  const w = cols * CELL, h = rows * CELL;
  const tiles = new Uint8Array(w * h);
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const cx = Math.floor(tx / CELL), cy = Math.floor(ty / CELL);
      const lx = tx % CELL, ly = ty % CELL;
      let wall = false;
      if (lx === 0 && ly === 0) wall = true;
      else if (lx === 0) wall = !openE[idx(cx - 1, cy)];
      else if (ly === 0) wall = !openS[idx(cx, cy - 1)];
      tiles[ty * w + tx] = wall ? 1 : 0;
    }
  }
  return { cols, rows, w, h, tiles };
}

export const isWall = (maze, x, y) =>
  maze.tiles[mod(Math.floor(y), maze.h) * maze.w + mod(Math.floor(x), maze.w)] === 1;

export function boxHitsWall(maze, x, y, r) {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++)
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++)
      if (isWall(maze, tx, ty)) return true;
  return false;
}

export const cellCenter = (cx, cy) => ({ x: cx * CELL + 2.5, y: cy * CELL + 2.5 });
