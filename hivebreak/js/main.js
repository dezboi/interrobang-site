import { Game } from './sim.js';
import { View } from './render.js';
import { LETTERS, makeLevel, letterRules, numberRules } from './levels.js';
import { wrapDelta } from './maze.js';
import { sound, unlockAudio, play } from './audio.js';

const $ = (id) => document.getElementById(id);
const KEY = 'hivebreak-setup';
let setup = { letter: 'C', number: 2, maxSwarm: null, hives: null };
let best = {};
try {
  Object.assign(setup, JSON.parse(localStorage.getItem(KEY) || '{}'));
  best = JSON.parse(localStorage.getItem('hivebreak-best') || '{}');
} catch { /* storage may be unavailable */ }

let view = null;
try { view = new View($('field')); } catch (err) {
  $('error').hidden = false;
  console.error(err);
}
let game = null, paused = false, levelName = '';

// ---------- setup screen ----------
for (const l of LETTERS) $('letter').add(new Option(l, l));
for (let n = 1; n <= 9; n++) $('number').add(new Option(n, n));

function showSetup() {
  const L = letterRules(setup.letter), N = numberRules(setup.number);
  $('letter').value = setup.letter;
  $('number').value = setup.number;
  $('swarm').value = setup.maxSwarm ?? N.maxSwarm;
  $('hives').value = setup.hives ?? N.hives;
  $('swarm-out').textContent = $('swarm').value;
  $('hives-out').textContent = $('hives').value;
  const foes = ['Mites', L.darters && 'Darters', L.brutes && 'Brutes',
    L.rivals && `${L.rivals} rival player${L.rivals > 1 ? 's' : ''}`].filter(Boolean).join(', ');
  const rows = [
    ['Foes', foes],
    ['Their aim', `${Math.round(L.accuracy * 100)}%`],
    ['Diagonal shots', L.bounce ? 'bounce off walls' : 'stop at walls'],
    ['Walls', L.zapWalls ? 'ELECTRIFIED, touching costs a life' : 'just block you'],
    ['Hives', L.armoredHives ? 'resist enemy fire' : 'damaged by enemy fire'],
    ['Lives', N.lives],
  ];
  $('rules').replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k; dd.textContent = v;
    return [dt, dd];
  }));
  const record = best[setup.letter + setup.number];
  $('record').textContent = record ? `Best on ${setup.letter}${setup.number}: ${record}` : '';
  try { localStorage.setItem(KEY, JSON.stringify(setup)); } catch { /* fine */ }
}
$('letter').onchange = (e) => { setup.letter = e.target.value; showSetup(); };
// A new number resets the counts to that level's defaults.
$('number').onchange = (e) => { Object.assign(setup, { number: +e.target.value, maxSwarm: null, hives: null }); showSetup(); };
$('swarm').oninput = (e) => { setup.maxSwarm = +e.target.value; showSetup(); };
$('hives').oninput = (e) => { setup.hives = +e.target.value; showSetup(); };

function start() {
  if (!view) return;
  unlockAudio();
  const overrides = {};
  if (setup.maxSwarm) overrides.maxSwarm = setup.maxSwarm;
  if (setup.hives) overrides.hives = setup.hives;
  levelName = setup.letter + setup.number;
  game = new Game(makeLevel(setup.letter, setup.number, overrides), Math.floor(Math.random() * 2 ** 31));
  view.hidePlayer = false;
  view.load(game);
  paused = false;
  held.clear();
  $('menu').hidden = $('over').hidden = $('pause').hidden = true;
  $('hud').hidden = false;
  document.body.classList.add('playing');
  document.activeElement?.blur();
}

function toMenu() {
  game = null;
  $('menu').hidden = false;
  $('over').hidden = $('pause').hidden = $('hud').hidden = true;
  document.body.classList.remove('playing');
  showSetup();
  preview();
}

// A quiet maze turning over behind the menu.
let attract = null;
function preview() {
  if (!view) return;
  attract = new Game(makeLevel('E', 3), 1234 + Math.floor(Math.random() * 999));
  attract.player.invulnerable = 1e9;
  view.hidePlayer = true;
  view.load(attract);
}

function finish() {
  const won = game.state === 'won';
  const record = best[levelName] || 0;
  if (game.score > record) {
    best[levelName] = game.score;
    try { localStorage.setItem('hivebreak-best', JSON.stringify(best)); } catch { /* fine */ }
  }
  $('over-title').textContent = won ? 'Maze cleared' : 'Lumen is out';
  $('over-text').textContent = `Level ${levelName} · score ${game.score}${game.score > record ? ' · new best' : ''} · `
    + `${game.kills.swarm} swarm, ${game.kills.hives} hives, ${game.kills.rivals} rivals · ${clock(game.time)}`;
  $('over').hidden = false;
  $('again').focus();
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function setPaused(p) {
  if (!game || game.state !== 'playing') return;
  paused = p;
  held.clear();
  $('pause').hidden = !p;
}

// ---------- input ----------
const held = new Set();
const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'];
let chordUntil = 0; // brief wait so two fire keys pressed together make a diagonal

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyM') sound.muted = !sound.muted;
  if (!game) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) setPaused(!paused); e.preventDefault(); return; }
  if (e.code === 'KeyC') view.tilt ^= 1;
  if (GAME_KEYS.includes(e.code) && game.state === 'playing') {
    e.preventDefault();
    if (!e.repeat && /^Key[WASD]$/.test(e.code) && !firing()) chordUntil = performance.now() + 45;
    held.add(e.code);
  }
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => setPaused(true));
document.addEventListener('visibilitychange', () => document.hidden && setPaused(true));
addEventListener('resize', () => view?.resize());

const firing = () => ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((k) => held.has(k));
const axis = (neg, pos) => (held.has(pos) ? 1 : 0) - (held.has(neg) ? 1 : 0);

// Touch: a stick on each half of the screen, plus a boost button.
const sticks = { move: null, fire: null };
let touchBoost = false;
for (const name of ['move', 'fire']) {
  const zone = $(`zone-${name}`), knob = $(`stick-${name}`);
  zone.addEventListener('pointerdown', (e) => {
    zone.setPointerCapture(e.pointerId);
    sticks[name] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
    knob.style.left = `${e.clientX}px`;
    knob.style.top = `${e.clientY}px`;
    knob.style.display = 'block';
    unlockAudio();
  });
  zone.addEventListener('pointermove', (e) => {
    const s = sticks[name];
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.ox, dy = e.clientY - s.oy, d = Math.hypot(dx, dy);
    const k = Math.min(1, 36 / (d || 1));
    knob.firstElementChild.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    if (d < 12) { s.x = s.y = 0; return; }
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    s.x = Math.round(Math.cos(a)); s.y = Math.round(Math.sin(a));
  });
  const end = (e) => {
    if (sticks[name]?.id !== e.pointerId) return;
    sticks[name] = null;
    knob.style.display = 'none';
    knob.firstElementChild.style.transform = '';
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
}
const boost = $('boost');
boost.addEventListener('pointerdown', (e) => { boost.setPointerCapture(e.pointerId); touchBoost = true; });
boost.addEventListener('pointerup', () => { touchBoost = false; });
boost.addEventListener('pointercancel', () => { touchBoost = false; });

function input() {
  return {
    mx: sticks.move ? sticks.move.x : axis('ArrowLeft', 'ArrowRight'),
    my: sticks.move ? sticks.move.y : axis('ArrowUp', 'ArrowDown'),
    fx: sticks.fire ? sticks.fire.x : performance.now() < chordUntil ? 0 : axis('KeyA', 'KeyD'),
    fy: sticks.fire ? sticks.fire.y : performance.now() < chordUntil ? 0 : axis('KeyW', 'KeyS'),
    boost: held.has('Space') || touchBoost,
  };
}

// ---------- HUD ----------
const radar = $('radar').getContext('2d');
let radarMaze = null, radarBase = null;

function hud() {
  const p = game.player;
  $('h-level').textContent = levelName;
  $('h-score').textContent = game.score;
  $('h-lives').textContent = p.lives;
  $('h-swarm').textContent = `${game.swarmLeft}/${game.level.maxSwarm}`;
  $('h-hives').textContent = game.hivesLeft;
  $('h-rivals').textContent = game.rivals.length;
  $('h-rivals-box').hidden = !game.level.rivals;
  $('energy').style.width = `${p.energy * 100}%`;

  // Radar, centred on the player so the wrap is easy to read.
  const { maze } = game, k = 3;
  if (radarMaze !== maze) {
    radarMaze = maze;
    radar.canvas.width = maze.w * k;
    radar.canvas.height = maze.h * k;
    radarBase = document.createElement('canvas');
    radarBase.width = maze.w * k;
    radarBase.height = maze.h * k;
    const g = radarBase.getContext('2d');
    g.fillStyle = '#4766b8';
    for (let y = 0; y < maze.h; y++)
      for (let x = 0; x < maze.w; x++) if (maze.tiles[y * maze.w + x]) g.fillRect(x * k, y * k, k, k);
  }
  const W = maze.w * k, H = maze.h * k;
  const ox = W / 2 - p.x * k, oy = H / 2 - p.y * k;
  radar.clearRect(0, 0, W, H);
  const sx = ((ox % W) + W) % W, sy = ((oy % H) + H) % H;
  for (const x of [sx - W, sx]) for (const y of [sy - H, sy]) radar.drawImage(radarBase, x, y);
  const dot = (b, color, size) => {
    radar.fillStyle = color;
    radar.fillRect(W / 2 + wrapDelta(b.x - p.x, maze.w) * k - size / 2,
      H / 2 + wrapDelta(b.y - p.y, maze.h) * k - size / 2, size, size);
  };
  for (const e of game.enemies) dot(e, '#ff4fa3', 4);
  for (const h of game.hives) dot(h, '#ffc233', 9);
  for (const r of game.rivals) dot(r, '#c29bff', 7);
  dot(p, '#8dfcff', 7);
}

// ---------- loop ----------
let last = performance.now(), time = 0, ended = false;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!view) return;
  if (!game) {
    time += dt;
    const p = attract.player;
    attract.update(Math.min(dt, 1 / 30), {});
    attract.shots.length = 0;
    attract.events.length = 0;
    p.x = (p.x + dt * 2.5) % attract.maze.w;
    view.draw(dt, time);
    return;
  }
  if (paused) return;
  time += dt;
  const was = game.state;
  for (let left = dt; left > 1e-4; left -= 1 / 60) game.update(Math.min(left, 1 / 60), input());
  for (const e of game.events) { view.onEvent(e); play(e); }
  game.events.length = 0;
  view.draw(dt, time);
  hud();
  if (was === 'playing' && game.state !== 'playing') {
    ended = game;
    setTimeout(() => { if (game === ended) finish(); }, 900);
  }
}

$('start').onclick = start;
$('again').onclick = start;
$('change').onclick = toMenu;
$('resume').onclick = () => setPaused(false);
$('quit').onclick = toMenu;
$('h-pause').onclick = () => setPaused(true);
toMenu();
requestAnimationFrame(frame);
// Handy for testing from the console.
window.hivebreak = { get game() { return game; } };
