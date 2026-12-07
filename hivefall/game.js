/* HIVEFALL — one-thumb arcade hack and slash.
 * Canvas 2D + Web Audio, no external libraries.
 * Controls (touch): drag anywhere = move / climb / jump / crouch,
 *                   tap = auto-aimed slash, quick flick = aimed slash.
 * Controls (keys):  arrows / WASD move, Space / J / X slash, P pause, M mute, C coin, Enter start.
 */
'use strict';
(() => {

// ============================================================ utilities
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sign = v => (v < 0 ? -1 : 1);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const TAU = Math.PI * 2;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// ============================================================ canvas / scaling
const VW = 360;
let VH = 640, scale = 1, dpr = 1, pixel = 1;
const cvs = document.getElementById('game');
const ctx = cvs.getContext('2d');

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  VH = clamp(Math.round(h / w * VW), 600, 760);
  scale = Math.min(w / VW, h / VH);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cvs.style.width = Math.round(VW * scale) + 'px';
  cvs.style.height = Math.round(VH * scale) + 'px';
  cvs.width = Math.round(VW * scale * dpr);
  cvs.height = Math.round(VH * scale * dpr);
  pixel = scale * dpr;
  buildBackground();
}

// ============================================================ glow sprites
const glowCache = {};
function glowSprite(rgb) {
  const key = rgb.join(',');
  if (glowCache[key]) return glowCache[key];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${key},1)`);
  gr.addColorStop(0.22, `rgba(${key},0.6)`);
  gr.addColorStop(0.55, `rgba(${key},0.16)`);
  gr.addColorStop(1, `rgba(${key},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowCache[key] = c;
  return c;
}
function glow(x, y, r, rgb, a = 1) {
  const op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = ga * a;
  ctx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = ga;
  ctx.globalCompositeOperation = op;
}
const FIRE = [[255, 210, 90], [255, 130, 40], [210, 50, 30]];
const RGB = {
  cyan: [120, 240, 255], gold: [255, 196, 90], orange: [255, 140, 60], red: [255, 60, 70],
  green: [120, 255, 140], ichor: [170, 255, 90], magenta: [255, 80, 220], white: [255, 250, 235],
  amber: [255, 170, 40], violet: [180, 120, 255],
};

// ============================================================ audio
let ac = null, master, sfxBus, musBus, noiseBuf;
let muted = false;
try { muted = localStorage.getItem('hivefall_mute') === '1'; } catch (e) {}
function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain(); master.gain.value = muted ? 0 : 0.9;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp); comp.connect(ac.destination);
  sfxBus = ac.createGain(); sfxBus.gain.value = 0.7; sfxBus.connect(master);
  musBus = ac.createGain(); musBus.gain.value = 0.22; musBus.connect(master);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function setMuted(m) {
  muted = m;
  try { localStorage.setItem('hivefall_mute', m ? '1' : '0'); } catch (e) {}
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ac.currentTime, 0.02);
}
function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function tone(o) {
  if (!ac) return;
  const t = ac.currentTime + (o.delay || 0);
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.slide || o.dur));
  if (o.detune) osc.detune.value = o.detune;
  env(g, t, o.a || 0.005, o.vol || 0.3, o.dur);
  let node = osc;
  if (o.lp) {
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp;
    node.connect(f); node = f;
  }
  node.connect(g); g.connect(o.bus || sfxBus);
  osc.start(t); osc.stop(t + o.dur + 0.05);
}
function noise(o) {
  if (!ac) return;
  const t = ac.currentTime + (o.delay || 0);
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = o.rate || 1;
  const f = ac.createBiquadFilter();
  f.type = o.ft || 'bandpass';
  f.Q.value = o.q || 1;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = ac.createGain();
  env(g, t, o.a || 0.004, o.vol || 0.3, o.dur);
  src.connect(f); f.connect(g); g.connect(o.bus || sfxBus);
  src.start(t, Math.random() * 0.5); src.stop(t + o.dur + 0.05);
}
const SFX = {
  swish(pitch = 1, big = false) {
    const d = big ? 0.32 : 0.2;
    noise({ f0: 500 * pitch, f1: 4200 * pitch, dur: d * 0.55, q: 1.3, vol: big ? 0.55 : 0.42, a: 0.02 });
    noise({ f0: 3800 * pitch, f1: 700 * pitch, dur: d, q: 0.9, vol: 0.3, delay: d * 0.45 });
    tone({ type: 'sawtooth', f0: 900 * pitch, f1: 180, dur: d, vol: 0.05, lp: 2400 });
    if (big) tone({ type: 'sine', f0: 140, f1: 60, dur: 0.25, vol: 0.25 });
  },
  hit() {
    tone({ type: 'triangle', f0: 190, f1: 45, dur: 0.14, vol: 0.55 });
    noise({ ft: 'highpass', f0: 1800, dur: 0.07, vol: 0.45 });
    tone({ type: 'square', f0: 1400, f1: 600, dur: 0.05, vol: 0.06 });
  },
  kill() {
    noise({ ft: 'lowpass', f0: 2200, f1: 180, dur: 0.32, q: 6, vol: 0.5 });
    tone({ type: 'sawtooth', f0: 1300, f1: 140, dur: 0.24, vol: 0.12, lp: 3000 });
    tone({ type: 'square', f0: 2400, f1: 3200, dur: 0.06, vol: 0.05, delay: 0.02 });
  },
  shoot() {
    tone({ type: 'sine', f0: 280, f1: 900, dur: 0.12, vol: 0.22 });
    tone({ type: 'triangle', f0: 900, f1: 320, dur: 0.35, vol: 0.12, delay: 0.1 });
    noise({ f0: 900, f1: 300, dur: 0.2, q: 8, vol: 0.12 });
  },
  charge() { tone({ type: 'sine', f0: 200, f1: 700, dur: 0.5, vol: 0.08, a: 0.2 }); },
  jump() { tone({ type: 'square', f0: 240, f1: 520, dur: 0.12, vol: 0.07, lp: 1600 }); noise({ f0: 1200, f1: 2600, dur: 0.08, vol: 0.08 }); },
  land() { noise({ ft: 'lowpass', f0: 500, f1: 120, dur: 0.08, vol: 0.18 }); },
  step() { noise({ ft: 'bandpass', f0: rand(2600, 3400), dur: 0.025, q: 6, vol: 0.05 }); },
  hurt() {
    tone({ type: 'sawtooth', f0: 380, f1: 70, dur: 0.3, vol: 0.32, lp: 1800 });
    noise({ ft: 'lowpass', f0: 900, dur: 0.18, vol: 0.4 });
  },
  power() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.1, vol: 0.09, delay: i * 0.06, lp: 4000 })); },
  heal() { [392, 523, 659, 784].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.18, vol: 0.2, delay: i * 0.07 })); },
  supercharge() {
    tone({ type: 'sawtooth', f0: 110, f1: 880, dur: 0.6, vol: 0.18, lp: 3000, a: 0.05 });
    tone({ type: 'sawtooth', f0: 112, f1: 892, dur: 0.6, vol: 0.14, lp: 3000, a: 0.05 });
    [1046, 1318, 1568, 2093].forEach((f, i) => tone({ type: 'sine', f0: f, dur: 0.3, vol: 0.08, delay: 0.45 + i * 0.05 }));
  },
  deflect() { tone({ type: 'square', f0: 1800, f1: 2600, dur: 0.06, vol: 0.08 }); noise({ ft: 'highpass', f0: 4000, dur: 0.05, vol: 0.2 }); },
  pop() { tone({ type: 'sine', f0: 600, f1: 120, dur: 0.15, vol: 0.25 }); noise({ ft: 'lowpass', f0: 1500, dur: 0.12, vol: 0.25 }); },
  blip() { tone({ type: 'square', f0: 880, dur: 0.05, vol: 0.07, lp: 3000 }); },
  coin() {
    // the quarter clacks against the mechanism, then rattles down the chute
    const clink = (d, v) => {
      [2637, 3951, 5274, 6640].forEach((f, i) =>
        tone({ type: 'sine', f0: f * rand(0.98, 1.02), dur: 0.35 - i * 0.05, vol: v / (i + 1.4), delay: d }));
      noise({ ft: 'highpass', f0: 5000, dur: 0.02, vol: v * 0.8, delay: d });
    };
    clink(0, 0.35);
    clink(0.11, 0.18);
    for (let i = 0; i < 9; i++)
      noise({ ft: 'bandpass', f0: 3000 + Math.random() * 3000, q: 10, dur: 0.03, vol: 0.12 * (1 - i / 10), delay: 0.2 + i * 0.045 + Math.random() * 0.02 });
    tone({ type: 'sine', f0: 1700, f1: 1500, dur: 0.18, vol: 0.06, delay: 0.62 });
  },
  bong() {
    // the classic "1 credit" bong
    tone({ type: 'sine', f0: 523.25, dur: 1.6, vol: 0.42, a: 0.004 });
    tone({ type: 'sine', f0: 1046.5, dur: 1.0, vol: 0.14, a: 0.004 });
    tone({ type: 'triangle', f0: 784, dur: 1.2, vol: 0.12, a: 0.004 });
    tone({ type: 'sine', f0: 261.6, dur: 1.4, vol: 0.18, a: 0.004 });
  },
  start() {
    [262, 330, 392, 523, 659, 784, 1046].forEach((f, i) =>
      tone({ type: 'square', f0: f, dur: 0.12, vol: 0.09, delay: i * 0.05, lp: 3500 }));
  },
  clear() {
    const n = [523, 659, 784, 1046, 784, 1046, 1318, 1568];
    n.forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.16, vol: 0.1, delay: i * 0.09, lp: 4000 }));
    tone({ type: 'sawtooth', f0: 130, f1: 260, dur: 0.9, vol: 0.1, lp: 900, delay: 0.1 });
  },
  gameover() {
    [392, 330, 262, 196, 131].forEach((f, i) => tone({ type: 'sawtooth', f0: f, dur: 0.35, vol: 0.12, delay: i * 0.22, lp: 1400 }));
  },
  leap() {
    noise({ f0: 400, f1: 3000, dur: 0.22, q: 1.2, vol: 0.35, a: 0.02 });
    tone({ type: 'square', f0: 300, f1: 900, dur: 0.18, vol: 0.06, lp: 2500 });
  },
  grab() { tone({ type: 'triangle', f0: 220, f1: 120, dur: 0.08, vol: 0.3 }); noise({ ft: 'highpass', f0: 3000, dur: 0.04, vol: 0.2 }); },
  drop() { noise({ f0: 2600, f1: 500, dur: 0.3, q: 1, vol: 0.3 }); },
  pound() {
    tone({ type: 'sine', f0: 140, f1: 40, dur: 0.35, vol: 0.55 });
    noise({ ft: 'lowpass', f0: 1400, f1: 100, dur: 0.4, vol: 0.5 });
  },
  explode() {
    noise({ ft: 'lowpass', f0: 2400, f1: 80, dur: 0.55, q: 0.8, vol: 0.5 });
    tone({ type: 'sine', f0: 110, f1: 35, dur: 0.45, vol: 0.4 });
    noise({ ft: 'highpass', f0: 3000, dur: 0.06, vol: 0.25 });
  },
  laser() {
    tone({ type: 'sawtooth', f0: 2400, f1: 300, dur: 0.32, vol: 0.14, lp: 6000 });
    tone({ type: 'square', f0: 1200, f1: 180, dur: 0.3, vol: 0.08, lp: 4000 });
    tone({ type: 'sine', f0: 90, f1: 50, dur: 0.25, vol: 0.3 });
    noise({ ft: 'highpass', f0: 5000, dur: 0.2, vol: 0.15 });
  },
  flame() {
    noise({ ft: 'lowpass', f0: 900, f1: 300, dur: 0.7, q: 0.7, vol: 0.55, a: 0.04 });
    noise({ ft: 'bandpass', f0: 1800, f1: 600, dur: 0.5, q: 2, vol: 0.2 });
  },
  weapon() { tone({ type: 'sawtooth', f0: 200, f1: 1200, dur: 0.35, vol: 0.12, lp: 3500 }); },
  tick() { tone({ type: 'square', f0: 440, dur: 0.06, vol: 0.08, lp: 2000 }); },
  boom() {
    noise({ ft: 'lowpass', f0: 1200, f1: 60, dur: 0.9, vol: 0.7 });
    tone({ type: 'sine', f0: 90, f1: 30, dur: 0.8, vol: 0.5 });
  },
};

// ---------------------------------------------------- music (tiny sequencer)
const Music = { track: null, step: 0, next: 0 };
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
function musicPlay(track) {
  if (Music.track === track) return;
  Music.track = track; Music.step = 0;
  if (ac) Music.next = ac.currentTime + 0.08;
}
function musicTick() {
  if (!ac || !Music.track || muted) { if (ac) Music.next = ac.currentTime + 0.05; return; }
  const bpm = Music.track === 'game' ? 118 : 84;
  const st = 60 / bpm / 4;
  if (Music.next < ac.currentTime) Music.next = ac.currentTime + 0.02;
  while (Music.next < ac.currentTime + 0.12) {
    playStep(Music.track, Music.step, Music.next, st);
    Music.next += st;
    Music.step++;
  }
}
function mtone(t, f, dur, type, vol, lp) {
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type; osc.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let n = osc;
  if (lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; fl.Q.value = 4; osc.connect(fl); n = fl; }
  n.connect(g); g.connect(musBus);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function mnoise(t, dur, f, vol, ft = 'highpass') {
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const fl = ac.createBiquadFilter(); fl.type = ft; fl.frequency.value = f;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(musBus);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}
// A minor: Am F C G
const PROG = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
function playStep(track, step, t, st) {
  const bar = Math.floor(step / 16) % 4, s = step % 16;
  const chord = PROG[bar];
  if (track === 'game') {
    const root = chord[0] - 24;
    if (s % 2 === 0) mtone(t, NOTE(root + (s % 8 === 6 ? 12 : 0)), st * 1.8, 'sawtooth', 0.32, 420 + (s % 4) * 140);
    if (s % 4 === 0) { // kick
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); g.connect(musBus); o.start(t); o.stop(t + 0.22);
    }
    if (s === 4 || s === 12) mnoise(t, 0.16, 1500, 0.35, 'bandpass');
    if (s % 2 === 1) mnoise(t, 0.03, 7000, 0.12);
    const arp = [0, 1, 2, 1, 0, 2, 1, 2];
    if (s % 2 === 0) mtone(t, NOTE(chord[arp[(s / 2) % 8]] + 12), st * 1.2, 'square', 0.05, 2600);
  } else { // title: slow pad + sparkle arpeggio
    if (s === 0) chord.forEach(n => { mtone(t, NOTE(n), st * 15, 'sawtooth', 0.06, 900); mtone(t, NOTE(n) * 1.005, st * 15, 'sawtooth', 0.05, 900); });
    if (s === 0) mtone(t, NOTE(chord[0] - 24), st * 15, 'triangle', 0.3);
    if (s % 3 === 0) mtone(t, NOTE(chord[(s / 3) % 3] + 24), st * 3, 'sine', 0.06);
  }
}

// ============================================================ background
const BG = { beacons: [], cars: [] };
function makeLayer(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * pixel); c.height = Math.ceil(h * pixel);
  const g = c.getContext('2d');
  g.setTransform(pixel, 0, 0, pixel, 0, 0);
  return { c, g, w, h };
}
function buildBackground() {
  const H = VH, horizon = H * 0.6;
  BG.horizon = horizon;
  BG.sunX = VW * 0.36; BG.sunY = H * 0.4;
  BG.beacons = [];
  // ---- sky
  const sky = makeLayer(VW, H), g = sky.g;
  let gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#16123a'); gr.addColorStop(0.16, '#3a2358'); gr.addColorStop(0.3, '#a8486a');
  gr.addColorStop(0.4, '#f08a50'); gr.addColorStop(0.48, '#ffcc74'); gr.addColorStop(0.6, '#ffb262');
  gr.addColorStop(0.8, '#e0784e'); gr.addColorStop(1, '#5b2a45');
  g.fillStyle = gr; g.fillRect(0, 0, VW, H);
  const R0 = mulberry32(3);
  for (let i = 0; i < 70; i++) { // faint stars at the top
    const y = R0() * H * 0.3;
    g.fillStyle = `rgba(255,240,255,${(0.6 - y / (H * 0.3) * 0.6) * R0()})`;
    g.fillRect(R0() * VW, y, 1, 1);
  }
  gr = g.createRadialGradient(BG.sunX, BG.sunY, 0, BG.sunX, BG.sunY, H * 0.55);
  gr.addColorStop(0, 'rgba(255,230,160,0.75)'); gr.addColorStop(0.2, 'rgba(255,170,90,0.35)'); gr.addColorStop(1, 'rgba(255,120,80,0)');
  g.fillStyle = gr; g.fillRect(0, 0, VW, H);
  // sun disk with retro bands
  g.save();
  g.beginPath(); g.arc(BG.sunX, BG.sunY, 40, 0, TAU); g.clip();
  gr = g.createLinearGradient(0, BG.sunY - 40, 0, BG.sunY + 40);
  gr.addColorStop(0, '#fffbe6'); gr.addColorStop(0.6, '#ffd77e'); gr.addColorStop(1, '#ff9a55');
  g.fillStyle = gr; g.fillRect(BG.sunX - 40, BG.sunY - 40, 80, 80);
  g.fillStyle = 'rgba(240,120,90,0.55)';
  for (let i = 0; i < 6; i++) g.fillRect(BG.sunX - 40, BG.sunY + 2 + i * 6.5, 80, 1 + i * 0.6);
  g.restore();
  BG.sky = sky;

  // ---- clouds (wide, tiles horizontally)
  const cl = makeLayer(VW * 2, H * 0.62), cg = cl.g, RC = mulberry32(11);
  for (let i = 0; i < 16; i++) {
    const cx = RC() * VW * 2, cy = H * 0.08 + RC() * H * 0.46;
    const len = 60 + RC() * 170, th = 5 + RC() * 12;
    const low = cy / (H * 0.55);
    const lit = low > 0.6 ? 'rgba(255,205,130,0.9)' : 'rgba(255,150,120,0.75)';
    const shade = low > 0.6 ? 'rgba(190,95,110,0.85)' : 'rgba(80,50,105,0.8)';
    const blobs = [];
    for (let k = 0; k < 7; k++) blobs.push([cx + (RC() - 0.5) * len, cy + (RC() - 0.5) * th * 0.6, len * (0.18 + RC() * 0.25), th * (0.5 + RC() * 0.5)]);
    for (const pass of [0, 1]) for (let rep = -1; rep <= 1; rep++) {
      cg.fillStyle = pass ? shade : lit;
      for (const b of blobs) {
        cg.beginPath();
        cg.ellipse(b[0] + rep * VW * 2, b[1] - (pass ? 2.2 : 0), b[2], b[3], 0, 0, TAU);
        cg.fill();
      }
    }
  }
  BG.clouds = cl;

  // ---- city layers
  BG.far = cityLayer(7, 30, 24, {
    col: '#c8706e', rim: '#ffe0a8', win: 'rgba(255,236,190,', winP: 0.05,
    topMin: H * 0.34, topMax: H * 0.56, minW: 8, maxW: 22, spire: 0.6, haze: 'rgba(255,175,110,', live: false,
  });
  BG.mid = cityLayer(19, 60, 40, {
    col: '#6b2f55', rim: '#ffab66', win: 'rgba(255,214,140,', winP: 0.08, cyanP: 0.25,
    topMin: H * 0.4, topMax: H * 0.66, minW: 16, maxW: 38, spire: 0.5, haze: 'rgba(200,90,100,', live: false,
  });
  BG.near = cityLayer(31, 110, 70, {
    col: '#2a1630', rim: '#ff8a4a', win: 'rgba(255,190,120,', winP: 0.05, cyanP: 0.4,
    topMin: H * 0.42, topMax: H * 0.78, minW: 26, maxW: 58, spire: 0.45, haze: null, live: true,
  });
  // flying traffic
  BG.cars = [];
  for (let i = 0; i < 9; i++) BG.cars.push(newCar(true));
  // scanlines + vignette overlay
  const ov = makeLayer(VW, H), og = ov.g;
  og.fillStyle = 'rgba(0,0,0,0.11)';
  for (let y = 0; y < H; y += 3) og.fillRect(0, y, VW, 1);
  gr = og.createRadialGradient(VW / 2, H / 2, H * 0.3, VW / 2, H / 2, H * 0.75);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(10,0,10,0.55)');
  og.fillStyle = gr; og.fillRect(0, 0, VW, H);
  BG.overlay = ov;
}
function newCar(init) {
  const dir = Math.random() < 0.5 ? -1 : 1;
  return {
    x: init ? rand(0, VW) : (dir > 0 ? -20 : VW + 20), y: rand(VH * 0.18, VH * 0.55),
    v: dir * rand(10, 30), depth: rand(0.3, 1), blink: rand(0, 6),
  };
}
function cityLayer(seed, ex, ey, o) {
  const H = VH, w = VW + ex, h = H + ey;
  const L = makeLayer(w, h), g = L.g, R = mulberry32(seed);
  L.ex = ex; L.ey = ey;
  let x = -10;
  while (x < w + 10) {
    const tw = o.minW + R() * (o.maxW - o.minW);
    const top = o.topMin + R() * (o.topMax - o.topMin);
    tower(g, R, x, tw, top, h, o, L);
    x += tw * (0.55 + R() * 0.7);
  }
  if (o.haze) {
    const gr = g.createLinearGradient(0, BG.horizon - 20, 0, h);
    gr.addColorStop(0, o.haze + '0)'); gr.addColorStop(1, o.haze + '0.55)');
    g.fillStyle = gr; g.fillRect(0, BG.horizon - 20, w, h);
  }
  return L;
}
function tower(g, R, x, w, top, bottom, o, L) {
  const segs = 1 + Math.floor(R() * 3);
  let cw = w, y = bottom;
  const cx = x + w / 2;
  const total = bottom - top;
  const sunSide = cx > BG.sunX ? -1 : 1; // which edge faces the sun
  for (let s = 0; s < segs; s++) {
    const sh = s === segs - 1 ? (y - top) : total * (0.4 + R() * 0.25) / (s + 1);
    g.fillStyle = o.col;
    g.fillRect(cx - cw / 2, y - sh, cw, sh);
    g.fillStyle = o.rim;
    g.globalAlpha = 0.55;
    g.fillRect(sunSide < 0 ? cx - cw / 2 : cx + cw / 2 - 1, y - sh, 1, sh);
    g.fillRect(cx - cw / 2, y - sh, cw, 0.8);
    g.globalAlpha = 1;
    // windows
    for (let wy = y - sh + 3; wy < y - 2; wy += 3) {
      for (let wx = cx - cw / 2 + 2; wx < cx + cw / 2 - 2; wx += 2.5) {
        if (R() < o.winP) {
          g.fillStyle = (o.cyanP && R() < o.cyanP ? 'rgba(140,240,255,' : o.win) + (0.4 + R() * 0.6) + ')';
          g.fillRect(wx, wy, 1, 1.4);
        }
      }
    }
    y -= sh;
    if (s < segs - 1) cw *= 0.62 + R() * 0.22;
  }
  // crown
  const kind = R();
  g.fillStyle = o.col;
  if (kind < o.spire) {
    const sh = 20 + R() * 60;
    g.beginPath(); g.moveTo(cx - cw * 0.3, y); g.lineTo(cx, y - sh); g.lineTo(cx + cw * 0.3, y); g.fill();
    g.fillRect(cx - 0.4, y - sh - 12, 0.8, 12);
    if (R() < 0.5) { g.beginPath(); g.ellipse(cx, y - sh * 0.35, cw * 0.55, 1.6, 0, 0, TAU); g.fill(); }
    g.fillStyle = o.rim; g.globalAlpha = 0.6;
    g.fillRect(cx + (sunSide < 0 ? -1 : 0), y - sh, 0.8, sh * 0.9);
    g.globalAlpha = 1;
    if (o.live) BG.beacons.push({ L, x: cx, y: y - sh - 12, p: R() * 6 });
  } else if (kind < o.spire + 0.2) {
    g.beginPath(); g.ellipse(cx, y - 4, cw * 0.9, 3, 0, 0, TAU); g.fill();
    g.fillRect(cx - cw * 0.15, y - 12, cw * 0.3, 10);
    g.beginPath(); g.arc(cx, y - 12, cw * 0.25, Math.PI, 0); g.fill();
  } else {
    g.beginPath(); g.arc(cx, y, cw / 2, Math.PI, 0); g.fill();
    g.fillRect(cx - 0.5, y - cw / 2 - 8, 1, 8);
    if (o.live) BG.beacons.push({ L, x: cx, y: y - cw / 2 - 8, p: R() * 6 });
  }
}
function drawBackground(nx, ny, time) {
  const H = VH;
  ctx.drawImage(BG.sky.c, 0, 0, VW, H);
  // clouds drift
  const cw = VW * 2;
  let cx = -((time * 2.5 + nx * 40) % cw);
  const cy = -ny * 14;
  ctx.drawImage(BG.clouds.c, cx, cy, cw, BG.clouds.h);
  ctx.drawImage(BG.clouds.c, cx + cw, cy, cw, BG.clouds.h);
  const layer = (L) => {
    const ox = -nx * L.ex, oy = -ny * L.ey;
    ctx.drawImage(L.c, ox, oy, L.w, L.h);
    return [ox, oy];
  };
  layer(BG.far);
  // flying traffic between far and mid
  for (const c of BG.cars) {
    c.x += c.v * DT_LAST; c.blink += DT_LAST;
    if (c.x < -30 || c.x > VW + 30) Object.assign(c, newCar(false));
    const px = c.x - nx * 40 * c.depth, py = c.y - ny * 30 * c.depth;
    ctx.fillStyle = `rgba(255,230,190,${0.5 * c.depth})`;
    ctx.fillRect(px - sign(c.v) * 8 * c.depth, py, 8 * c.depth, 0.6);
    glow(px, py, 3 * c.depth + 1, (c.blink % 1.2 < 0.15) ? RGB.red : RGB.white, 0.7 * c.depth);
  }
  layer(BG.mid);
  const [nox, noy] = layer(BG.near);
  for (const b of BG.beacons) {
    const on = Math.sin(time * 2.4 + b.p) > 0.4;
    if (on) glow(b.x + nox, b.y + noy, 5, RGB.red, 0.9);
  }
}

// ============================================================ input
const Input = {
  id: null, ox: 0, oy: 0, sx: 0, sy: 0, x: 0, y: 0, t0: 0, active: false, moved: false,
  keys: {}, taps: [], vec: { x: 0, y: 0 },
};
function toLogical(e) {
  const r = cvs.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * VW, y: (e.clientY - r.top) / r.height * VH };
}
let uiButtons = [];
function hitButton(p) {
  for (let i = uiButtons.length - 1; i >= 0; i--) {
    const b = uiButtons[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { b.fn(); return true; }
  }
  return false;
}
cvs.addEventListener('pointerdown', e => {
  e.preventDefault();
  initAudio();
  const p = toLogical(e);
  if (hitButton(p)) return;
  if (Input.id !== null) return;
  Input.id = e.pointerId;
  try { cvs.setPointerCapture(e.pointerId); } catch (err) {}
  Input.ox = Input.sx = Input.x = p.x;
  Input.oy = Input.sy = Input.y = p.y;
  Input.t0 = performance.now();
  Input.active = true; Input.moved = false;
  onScreenTapDown(p);
}, { passive: false });
cvs.addEventListener('pointermove', e => {
  if (e.pointerId !== Input.id) return;
  e.preventDefault();
  const p = toLogical(e);
  Input.x = p.x; Input.y = p.y;
  const dx = p.x - Input.ox, dy = p.y - Input.oy, d = Math.hypot(dx, dy);
  if (Math.hypot(p.x - Input.sx, p.y - Input.sy) > 12) Input.moved = true;
  const R = 44;
  if (d > R) { // floating stick: base follows the thumb
    Input.ox = p.x - dx / d * R;
    Input.oy = p.y - dy / d * R;
  }
}, { passive: false });
const endPointer = e => {
  if (e.pointerId !== Input.id) return;
  const p = toLogical(e);
  const dur = performance.now() - Input.t0;
  const dx = p.x - Input.sx, dy = p.y - Input.sy, d = Math.hypot(dx, dy);
  if (!Input.moved && dur < 320) Input.taps.push({ dir: null });
  else if (dur < 230 && d > 26) {
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    Input.taps.push({ dir, flick: true });
  }
  Input.id = null; Input.active = false; Input.moved = false;
};
cvs.addEventListener('pointerup', endPointer);
cvs.addEventListener('pointercancel', endPointer);
cvs.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  if (!Input.keys[k]) {
    if (k === ' ' || k === 'j' || k === 'x' || k === 'z') Input.taps.push({ dir: keyDir() });
    if (k === 'm') setMuted(!muted);
    if (k === 'p' || k === 'escape') togglePause();
    if (k === 'c') keyCoin();
    if (k === 'enter') keyStart();
  }
  Input.keys[k] = true;
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
});
window.addEventListener('keyup', e => { Input.keys[e.key.toLowerCase()] = false; });
function keyDir() {
  const K = Input.keys;
  if (K.arrowup || K.w) return 'up';
  if (K.arrowdown || K.s) return 'down';
  return null;
}
function readStick() {
  const K = Input.keys;
  let x = 0, y = 0;
  if (K.arrowleft || K.a) x -= 1;
  if (K.arrowright || K.d) x += 1;
  if (K.arrowup || K.w) y -= 1;
  if (K.arrowdown || K.s) y += 1;
  if (Input.active && Input.moved) {
    const dx = Input.x - Input.ox, dy = Input.y - Input.oy;
    const d = Math.hypot(dx, dy);
    if (d > 9) { x = dx / 44; y = dy / 44; }
  }
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  Input.vec.x = x; Input.vec.y = y;
  return Input.vec;
}

// ============================================================ game data
const G = 950, JUMPV = 340, RUN = 122, CLIMB = 96, S = 136, CS = 1.25; // CS: character scale
const ETYPES = {
  drone:   { hp: 2, w: 16, h: 34, speed: 50, score: 100, climb: true,  dmg: 6, reach: 20, wind: 0.42 },
  reaper:  { hp: 3, w: 16, h: 44, speed: 70, score: 200, climb: true,  dmg: 8, reach: 30, wind: 0.34 },
  beetle:  { hp: 5, w: 28, h: 36, speed: 30, score: 300, climb: false, dmg: 10, reach: 24, wind: 0.55, heavy: true },
  spitter: { hp: 2, w: 18, h: 30, speed: 44, score: 150, climb: true,  dmg: 5,  reach: 18, wind: 0.4, shooter: true },
  hornet:  { hp: 2, w: 22, h: 20, speed: 58, score: 250, fly: true,    dmg: 5,  reach: 0,  wind: 0.6, shooter: true },
};
const ATK = {
  slashA: { dur: 0.26, act: [0.03, 0.16], arc: { cx: 2, cy: -22, r: 30, a0: -2.5, a1: 1.0, sy: 1, th: 13 }, box: [-4, -48, 50, 2], dmg: 1, pitch: 1.0, push: 130 },
  slashB: { dur: 0.26, act: [0.03, 0.16], arc: { cx: 2, cy: -19, r: 32, a0: 1.3, a1: -2.2, sy: 1, th: 13 }, box: [-4, -54, 50, 2], dmg: 1, pitch: 1.18, push: 130 },
  spin:   { dur: 0.4, act: [0.05, 0.32], arc: { cx: 0, cy: -19, r: 37, a0: -1.6, a1: -1.6 + TAU * 1.15, sy: 0.72, th: 15 }, box: [-48, -46, 48, 2], dmg: 2, pitch: 0.8, push: 200, big: true, both: true },
  rise:   { dur: 0.34, act: [0.04, 0.22], arc: { cx: 4, cy: -30, r: 36, a0: 1.4, a1: -2.3, sy: 1, th: 14 }, box: [-16, -96, 44, -4], dmg: 1, pitch: 1.3, push: 60, big: true, hop: true },
  sweep:  { dur: 0.28, act: [0.04, 0.18], arc: { cx: 6, cy: -8, r: 36, a0: 2.9, a1: 0.05, sy: 0.36, th: 11 }, box: [-14, -22, 56, 4], dmg: 1, pitch: 0.9, push: 160 },
  dive:   { dur: 0.3, act: [0.02, 0.22], arc: { cx: 4, cy: -16, r: 32, a0: -1.6, a1: 2.0, sy: 1, th: 14 }, box: [-12, -38, 46, 18], dmg: 2, pitch: 0.85, push: 140, big: true },
  lunge:  { dur: 0.3, act: [0.07, 0.22], arc: { cx: 8, cy: -21, r: 32, a0: -1.3, a1: 0.9, sy: 0.75, th: 14 }, box: [-6, -46, 56, 2], dmg: 1, pitch: 1.05, push: 170, big: true, dash: 330 },
};
const COMBO = ['slashA', 'slashB', 'spin'];
for (const k in ETYPES) { const T = ETYPES[k]; T.w *= CS; T.h *= CS; T.reach *= CS; }

// ============================================================ state
let state = 'boot', stateT = 0, time = 0, DT_LAST = 0.016;
let credits = 0, hiscore = 0;
try { hiscore = +localStorage.getItem('hivefall_hi') || 0; } catch (e) {}
let Lv = null, P = null, enemies = [], bullets = [], parts = [], pickups = [], waves = [], popups = [];
let beams = [], flames = [], chainQ = [];
let cam = { x: 0, y: 0 }, shake = 0, hitstop = 0, flash = 0, hurtFlash = 0, speedLines = 0;
let score = 0, chain = 0, chainT = 0, levelNum = 1, levelTime = 0;
let spawnT = 0, pickupT = 0, introT = 0, clearT = 0, tally = null, continueT = 0;
let coinAnim = null, showTutorial = false, tutorialT = 0;
let atkId = 0;

function floorY(i) { return Lv.top + (Lv.floors - 1 - i) * S; }

function buildLevel(n) {
  const floors = Math.min(5 + n, 12);
  const W = Math.min(720 + (n - 1) * 90, 1260);
  const up = n % 2 === 1;
  Lv = { n, floors, W, top: 210, up, ladders: [], columns: [] };
  const R = Math.random;
  for (let i = 0; i < floors - 1; i++) {
    const count = W < 900 ? 2 : 3;
    const prev = Lv.ladders.filter(l => l.lower === i - 1).map(l => l.x);
    const mine = [];
    let guard = 0;
    while (mine.length < count && guard++ < 400) {
      const x = 50 + R() * (W - 100);
      if (mine.some(m => Math.abs(m - x) < 160)) continue;
      if (prev.some(m => Math.abs(m - x) < 110)) continue;
      mine.push(x);
    }
    mine.forEach(x => Lv.ladders.push({ x: Math.round(x), lower: i }));
  }
  for (let x = 90; x < W; x += 180 + Math.random() * 60) Lv.columns.push(x);
  const goalRight = Math.random() < 0.5;
  Lv.goal = { floor: up ? floors - 1 : 0, x: goalRight ? W - 46 : 46, lit: 0 };
  Lv.startFloor = up ? 0 : floors - 1;
  Lv.startX = goalRight ? 46 : W - 46;
  Lv.worldH = floorY(0) + 200;
}

function newPlayer() {
  return {
    x: Lv.startX, y: floorY(Lv.startFloor), vx: 0, vy: 0, face: Lv.startX < Lv.W / 2 ? 1 : -1,
    floor: Lv.startFloor, onGround: true, climb: false, ladder: null, crouch: false,
    hp: 100, maxhp: 100, ghost: 100, inv: 0.6, super: 0, atk: null, buffer: null,
    comboIdx: -1, lastAtkEnd: -9, run: 0, climbPh: 0, jumpCd: 0, dead: false, deadT: 0,
    cloak: [], stepT: 0, landT: 0,
    calm: 0, weapon: null, weaponCd: 0, prevUp: false, prevDown: false, lastDown: -9,
    jumps: 0, mantle: null, dropT: 0, dropping: false,
  };
}

function startGame() {
  score = 0; levelNum = 1; chain = 0;
  startLevel(1);
}
function startLevel(n) {
  levelNum = n;
  buildLevel(n);
  const keep = P ? { hp: P.hp } : null;
  P = newPlayer();
  if (keep && n > 1) P.hp = P.ghost = Math.min(100, keep.hp + 30);
  enemies = []; bullets = []; parts = []; pickups = []; waves = []; popups = []; beams = []; flames = []; chainQ = [];
  spawnT = 2.2; pickupT = rand(5, 8); levelTime = 0;
  snapCamera();
  setState('intro');
  introT = 2.4;
  showTutorial = n === 1; tutorialT = 8;
  musicPlay('game');
}
function setState(s) { state = s; stateT = 0; }

// ============================================================ particles
function addP(o) {
  if (parts.length > 900) parts.splice(0, parts.length - 900);
  o.t = 0; parts.push(o);
}
function burst(x, y, n, rgb, spd = 160, life = 0.5, size = 3) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), v = rand(spd * 0.3, spd);
    addP({ type: 'glow', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: rand(life * 0.5, life), size: rand(size * 0.6, size * 1.4), rgb, grav: 260, drag: 2 });
  }
}
function sparks(x, y, n, dir, rgb = RGB.gold) {
  for (let i = 0; i < n; i++) {
    const a = (dir > 0 ? 0 : Math.PI) + rand(-0.9, 0.9), v = rand(180, 420);
    addP({ type: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: rand(0.15, 0.35), rgb, grav: 500, drag: 3, size: 1.2 });
  }
}
function shards(x, y, n, col) {
  for (let i = 0; i < n; i++) {
    const a = rand(-Math.PI, 0), v = rand(80, 240);
    addP({ type: 'shard', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.6, 1.1), size: rand(2, 5), col, grav: 700, drag: 0.6, rot: rand(0, TAU), vr: rand(-14, 14) });
  }
}
function ring(x, y, rgb, r1 = 40, life = 0.35, w = 3) { addP({ type: 'ring', x, y, vx: 0, vy: 0, life, r1, rgb, w }); }
function dust(x, y, n = 6) {
  for (let i = 0; i < n; i++)
    addP({ type: 'smoke', x: x + rand(-6, 6), y: y - 2, vx: rand(-50, 50), vy: rand(-30, -5), life: rand(0.3, 0.6), size: rand(3, 6), grav: 0, drag: 3 });
}
function popup(x, y, text, col = '#ffe7a0', size = 12) { popups.push({ x, y, text, col, size, t: 0, life: 0.9 }); }
function updParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.t += dt;
    if (p.t >= p.life) { parts.splice(i, 1); continue; }
    if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
    p.vy += (p.grav || 0) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.vr) p.rot += p.vr * dt;
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    const p = popups[i]; p.t += dt; p.y -= 30 * dt;
    if (p.t > p.life) popups.splice(i, 1);
  }
}
function drawParts() {
  for (const p of parts) {
    const k = 1 - p.t / p.life;
    if (p.type === 'glow') {
      glow(p.x, p.y, p.size * 2.5 * (0.5 + k * 0.5), p.rgb, k);
    } else if (p.type === 'fire') {
      const q = p.t / p.life;
      const rgb = q < 0.15 ? RGB.white : q < 0.35 ? FIRE[0] : q < 0.6 ? FIRE[1] : FIRE[2];
      glow(p.x, p.y, p.size * (1 + q * 0.8), rgb, 1 - q * q);
    } else if (p.type === 'flash') {
      glow(p.x, p.y, p.size * (0.6 + p.t / p.life), RGB.white, (1 - p.t / p.life) * 0.9);
    } else if (p.type === 'spark') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${p.rgb.join(',')},${k})`;
      ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    } else if (p.type === 'shard') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, k * 2);
      ctx.fillStyle = '#ff9a55'; ctx.beginPath(); ctx.moveTo(-p.size - 0.8, -0.8); ctx.lineTo(p.size, -p.size * 0.6 - 0.8); ctx.lineTo(0, p.size * 0.7); ctx.fill();
      ctx.fillStyle = p.col; ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.lineTo(p.size, -p.size * 0.6); ctx.lineTo(0.5, p.size * 0.8); ctx.fill();
      ctx.restore();
    } else if (p.type === 'smoke') {
      ctx.fillStyle = `rgba(60,35,50,${0.45 * k})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - k * 0.6), 0, TAU); ctx.fill();
    } else if (p.type === 'ring') {
      const r = p.r1 * easeOut(p.t / p.life);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${p.rgb.join(',')},${k})`; ctx.lineWidth = p.w * k + 0.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    } else if (p.type === 'xslash') {
      const L = 22 * Math.min(1, p.t / 0.06);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,250,230,${k})`; ctx.lineWidth = 3 * k + 0.6;
      ctx.beginPath();
      ctx.moveTo(p.x - L * Math.cos(p.a), p.y - L * Math.sin(p.a)); ctx.lineTo(p.x + L * Math.cos(p.a), p.y + L * Math.sin(p.a));
      ctx.moveTo(p.x - L * 0.6 * Math.cos(p.a + 1.9), p.y - L * 0.6 * Math.sin(p.a + 1.9)); ctx.lineTo(p.x + L * 0.6 * Math.cos(p.a + 1.9), p.y + L * 0.6 * Math.sin(p.a + 1.9));
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

// ============================================================ player logic
function findLadderUp() {
  return Lv.ladders.find(l => l.lower === P.floor && Math.abs(l.x - P.x) < 15);
}
function findLadderDown() {
  return Lv.ladders.find(l => l.lower === P.floor - 1 && Math.abs(l.x - P.x) < 15);
}
function startClimb(l, fromTop) {
  P.climb = true; P.ladder = l; P.x = l.x; P.vx = 0; P.vy = 0; P.onGround = false; P.crouch = false;
  if (fromTop) P.y = floorY(l.lower + 1) + 3; else P.y -= 3;
}
function hurtPlayer(d, dir) {
  if (P.inv > 0 || P.dead || state !== 'play') return;
  P.hp -= d; P.inv = 1.0; P.calm = 0;
  hurtFlash = 0.35; shake = Math.max(shake, 7);
  SFX.hurt();
  burst(P.x, P.y - 18, 10, RGB.red, 140, 0.4);
  if (!P.climb) { P.vx = dir * 170; if (P.onGround) { P.vy = -140; P.onGround = false; } }
  chain = 0;
  if (P.hp <= 0) {
    P.hp = 0; P.dead = true; P.deadT = 0; P.atk = null;
    if (P.climb) { P.climb = false; P.y = floorY(P.ladder.lower); P.floor = P.ladder.lower; }
    SFX.boom();
    burst(P.x, P.y - 16, 40, RGB.cyan, 220, 0.9, 3);
    shards(P.x, P.y - 16, 14, '#0a0a12');
    musicPlay(null);
  }
}
function playerHurtbox() {
  const h = (P.crouch ? 18 : 32) * CS;
  return [P.x - 7, P.y - h, P.x + 7, P.y];
}

function findTarget(dir) {
  let best = null, bd = 1e9;
  const pc = P.y - 22;
  for (const e of enemies) {
    if (e.dying) continue;
    const ec = e.y - e.h / 2;
    const dx = e.x - P.x, dy = ec - pc;
    if (Math.abs(dy) > 90 || Math.abs(dx) > 175) continue;
    if (dir === 'left' && dx > 6) continue;
    if (dir === 'right' && dx < -6) continue;
    const d = Math.abs(dx) + Math.abs(dy) * 1.6;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function startAttack(req) {
  if (P.dead) return;
  if (P.atk) {
    if (P.atk.t > P.atk.def.dur * 0.45) P.buffer = req;
    return;
  }
  const dir = req.dir;
  const tgt = findTarget(dir);
  let type;
  const comboNext = () => {
    P.comboIdx = (time - P.lastAtkEnd < 0.5) ? (P.comboIdx + 1) % 3 : 0;
    return COMBO[P.comboIdx];
  };
  if (dir === 'left') P.face = -1;
  else if (dir === 'right') P.face = 1;
  else if (tgt) P.face = sign(tgt.x - P.x);
  if (P.climb) {
    type = P.comboIdx % 2 === 0 ? 'slashB' : 'slashA';
    P.comboIdx++;
  } else if (dir === 'up') type = 'rise';
  else if (dir === 'down') type = P.onGround ? 'sweep' : 'dive';
  else if (tgt) {
    const dy = (tgt.y - tgt.h / 2) - (P.y - 22), adx = Math.abs(tgt.x - P.x);
    if (dy < -40 && !dir) type = 'rise';
    else if (dy > 24 && !P.onGround) type = 'dive';
    else if (adx > 58 && Math.abs(dy) < 36 && P.onGround) type = 'lunge';
    else type = comboNext();
  } else type = comboNext();
  const def = ATK[type];
  P.atk = { type, def, t: 0, id: ++atkId, hit: new Set(), face: P.face, lines: [] };
  // pre-roll the action lines for this swing
  const nl = def.big ? 11 : 7;
  for (let i = 0; i < nl; i++) P.atk.lines.push({ s: Math.random(), len: rand(10, 26), off: rand(2, 10), w: rand(0.6, 1.8) });
  if (def.hop && P.onGround) { P.vy = -250; P.onGround = false; }
  if (type === 'dive') P.vy = Math.max(P.vy, 260);
  if (def.big) speedLines = 0.16;
  SFX.swish(def.pitch * (P.super > 0 ? 0.85 : 1), !!def.big || P.super > 0);
  fireWeapon();
  if (P.super > 0) {
    waves.push({ x: P.x + P.face * 16, y: P.y - 26, vx: P.face * 280, t: 0, life: 0.7, hit: new Set(), face: P.face });
  }
}
function updAttack(dt) {
  const a = P.atk;
  if (!a) return;
  a.t += dt;
  const d = a.def;
  if (d.dash && a.t > 0.02 && a.t < 0.17) P.vx = a.face * d.dash;
  if (a.t >= d.act[0] && a.t <= d.act[1]) {
    const sx = (P.super > 0 ? 1.4 : 1) * CS, sy = (P.super > 0 ? 1.2 : 1) * CS;
    let [x0, y0, x1, y1] = d.box;
    x0 *= sx; x1 *= sx; y0 *= sy; y1 *= CS;
    let bx0, bx1;
    if (a.face > 0) { bx0 = P.x + x0; bx1 = P.x + x1; } else { bx0 = P.x - x1; bx1 = P.x - x0; }
    const by0 = P.y + y0, by1 = P.y + y1;
    for (const e of enemies) {
      if (e.dying || a.hit.has(e)) continue;
      const ex0 = e.x - e.w / 2, ex1 = e.x + e.w / 2, ey0 = e.y - e.h, ey1 = e.y;
      if (ex1 < bx0 || ex0 > bx1 || ey1 < by0 || ey0 > by1) continue;
      a.hit.add(e);
      const dmg = d.dmg * (P.super > 0 ? 2 : 1) * (a.type === 'rise' && e.type === 'hornet' ? 2 : 1);
      const dir = d.both ? sign(e.x - P.x) : a.face;
      damageEnemy(e, dmg, dir, d.push, a);
    }
    if (P.super > 0 || d.both) {
      for (const b of bullets) {
        if (b.dead) continue;
        if (b.x > bx0 - 4 && b.x < bx1 + 4 && b.y > by0 - 4 && b.y < by1 + 4) {
          b.dead = true; SFX.deflect(); sparks(b.x, b.y, 8, -sign(b.vx), RGB.cyan); addScore(25, b.x, b.y);
        }
      }
    }
  }
  if (a.t >= d.dur) {
    P.atk = null; P.lastAtkEnd = time;
    if (P.buffer) { const b = P.buffer; P.buffer = null; startAttack(b); }
  }
}
function damageEnemy(e, dmg, dir, push, a) {
  e.hp -= dmg;
  e.hitT = 0.12;
  const heavy = ETYPES[e.type].heavy;
  e.stun = heavy ? 0.12 : 0.28;
  e.kx = dir * push * (heavy ? 0.35 : 1);
  e.state = 'walk'; e.wt = 0;
  hitstop = Math.max(hitstop, a && a.def.big ? 0.085 : 0.055);
  shake = Math.max(shake, a && a.def.big ? 5 : 3);
  const hx = e.x, hy = e.y - e.h * 0.55;
  addP({ type: 'xslash', x: hx, y: hy, vx: 0, vy: 0, life: 0.22, a: rand(-0.9, -0.3) * dir });
  sparks(hx, hy, 9, dir, P.super > 0 ? RGB.cyan : RGB.gold);
  burst(hx, hy, 6, RGB.ichor, 140, 0.5, 2.4);
  SFX.hit();
  if (e.hp <= 0) killEnemy(e, dir);
}
function killEnemy(e, dir) {
  e.dying = true; e.deadT = 0;
  const T = ETYPES[e.type];
  chain++; chainT = 2.6;
  const mult = Math.min(5, 1 + Math.floor(chain / 3));
  addScore(T.score * mult, e.x, e.y - e.h - 6, mult > 1 ? `${T.score * mult} x${mult}` : null);
  SFX.kill();
  const cx = e.x, cy = e.y - e.h / 2;
  burst(cx, cy, 18, RGB.ichor, 220, 0.7, 3);
  shards(cx, cy, 10, '#120c12');
  explode(cx, cy, e.type === 'beetle' ? 1.4 : 1);
  hitstop = Math.max(hitstop, 0.05);
  // the blast catches anything standing close
  for (const o of enemies) if (o !== e && !o.dying && Math.abs(o.x - e.x) < 42 && Math.abs((o.y - o.h / 2) - cy) < 34) chainQ.push({ e: o, t: 0.1, dir: sign(o.x - e.x || 1) });
  if (Math.random() < 0.1) spawnPickup(pick(['health', 'super', 'laser', 'flame']), e.x, e.y - 24);
}
function addScore(n, x, y, label) {
  score += n;
  popup(x, y, label || String(n));
}

// ---- ledge leap (double jump), drop-through (double down)
const M_REACH = 0.2, M_HANG = 0.08, M_PULL = 0.3;
function startMantle() {
  const f = P.floor + 1, topY = floorY(f);
  P.mantle = { t: 0, f, y0: P.y, x0: P.x, topY, hangY: topY + 48, face: P.face, grabbed: false };
  P.vx = 0; P.vy = 0; P.atk = null; P.buffer = null; P.crouch = false; P.jumps = 2;
  SFX.leap();
  ring(P.x, P.y - 10, RGB.cyan, 34, 0.3, 2);
  burst(P.x, P.y - 4, 12, RGB.cyan, 130, 0.45, 2);
}
function updMantle(dt) {
  const m = P.mantle;
  m.t += dt;
  if (m.t < M_REACH) {
    P.y = lerp(m.y0, m.hangY, easeOut(m.t / M_REACH));
    if (Math.random() < dt * 70) addP({ type: 'glow', x: P.x + rand(-6, 6), y: P.y - rand(0, 36), vx: rand(-10, 10), vy: rand(40, 90), life: 0.35, size: 1.8, rgb: RGB.cyan, grav: 0, drag: 0 });
  } else if (m.t < M_REACH + M_HANG) {
    P.y = m.hangY;
    if (!m.grabbed) { m.grabbed = true; SFX.grab(); sparks(P.x + m.face * 6, m.topY, 7, m.face, RGB.gold); shake = Math.max(shake, 2); }
  } else {
    const k = clamp((m.t - M_REACH - M_HANG) / M_PULL, 0, 1);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    P.y = lerp(m.hangY, m.topY, e);
    P.x = clamp(m.x0 + m.face * 9 * e, 12, Lv.W - 12);
    if (k >= 1) {
      P.mantle = null; P.floor = m.f; P.y = m.topY; P.onGround = true; P.jumps = 0; P.vy = 0;
      dust(P.x, P.y, 6); SFX.land();
    }
  }
}
function startDrop() {
  P.floor -= 1; P.onGround = false; P.vy = -150; P.dropT = 0.45; P.dropping = true; P.crouch = false; P.jumps = 2;
  SFX.drop(); dust(P.x, P.y, 8);
  burst(P.x, P.y, 10, RGB.gold, 110, 0.4, 2);
}
function groundPound() {
  shake = Math.max(shake, 7);
  flash = Math.max(flash, 0.08);
  ring(P.x, P.y - 4, RGB.gold, 80, 0.45, 4); ring(P.x, P.y - 4, RGB.white, 50, 0.3, 2);
  sparks(P.x, P.y - 2, 10, 1); sparks(P.x, P.y - 2, 10, -1);
  for (let i = 0; i < 10; i++) addP({ type: 'fire', x: P.x + rand(-30, 30), y: P.y - rand(0, 6), vx: rand(-60, 60), vy: rand(-80, -20), life: rand(0.35, 0.6), size: rand(4, 7), grav: -40, drag: 2 });
  dust(P.x, P.y, 12);
  SFX.pound();
  for (const e of enemies) if (!e.dying && !e.climbing && e.floor === P.floor && Math.abs(e.x - P.x) < 80 && !ETYPES[e.type].fly) damageEnemy(e, 2, sign(e.x - P.x || 1), 240, null);
}

// ---- weapons
function fireWeapon() {
  if (!P.weapon || P.weaponCd > 0) return;
  const f = P.face;
  if (P.weapon.type === 'laser') {
    P.weaponCd = 0.3;
    const y = P.y - 24 * CS, x0 = P.x + f * 16;
    const xEnd = f > 0 ? Math.min(Lv.W, x0 + 380) : Math.max(0, x0 - 380);
    const len = Math.abs(xEnd - x0);
    beams.push({ x0, y, len, f, t: 0, life: 0.32 });
    SFX.laser();
    shake = Math.max(shake, 4); flash = Math.max(flash, 0.05);
    ring(x0, y, RGB.magenta, 26, 0.25, 3);
    for (const e of enemies) {
      if (e.dying) continue;
      const rel = (e.x - x0) * f;
      if (rel < -e.w / 2 || rel > len + e.w / 2) continue;
      if (e.y - e.h > y + 12 || e.y < y - 12) continue;
      damageEnemy(e, 3, f, 120, null);
      sparks(e.x, y, 10, f, RGB.magenta);
    }
    for (const b of bullets) if (!b.dead && Math.abs(b.y - y) < 12 && (b.x - x0) * f > 0 && (b.x - x0) * f < len) { b.dead = true; burst(b.x, b.y, 8, RGB.magenta, 120, 0.4, 2); }
    for (let i = 0; i < 26; i++) {
      const d = Math.random() * len;
      addP({ type: 'glow', x: x0 + f * d, y: y + rand(-3, 3), vx: rand(-30, 30), vy: rand(-60, 20), life: rand(0.25, 0.55), size: rand(1.5, 2.8), rgb: Math.random() < 0.5 ? RGB.magenta : RGB.white, grav: 60, drag: 2 });
    }
  } else {
    P.weaponCd = 0.38;
    flames.push({ x: P.x + f * 18, y: P.y, vx: f * 175, t: 0, life: 1.25, hit: new Set(), f });
    SFX.flame();
    shake = Math.max(shake, 3);
  }
}
function updWeapons(dt) {
  for (let i = beams.length - 1; i >= 0; i--) { beams[i].t += dt; if (beams[i].t > beams[i].life) beams.splice(i, 1); }
  for (let i = flames.length - 1; i >= 0; i--) {
    const w = flames[i];
    w.t += dt; w.x += w.vx * dt;
    if (w.t > w.life || w.x < 0 || w.x > Lv.W) {
      for (let k = 0; k < 8; k++) addP({ type: 'fire', x: clamp(w.x, 0, Lv.W) + rand(-8, 8), y: w.y - rand(0, 40), vx: rand(-40, 40), vy: rand(-90, -30), life: rand(0.3, 0.6), size: rand(4, 7), grav: -60, drag: 2 });
      flames.splice(i, 1); continue;
    }
    const grow = Math.min(1, w.t / 0.15) * (w.t > w.life - 0.3 ? (w.life - w.t) / 0.3 : 1);
    const n = Math.random() < 0.5 ? 5 : 4;
    for (let k = 0; k < n; k++) addP({ type: 'fire', x: w.x + rand(-9, 9), y: w.y - rand(0, 10), vx: rand(-25, 25) - w.vx * 0.15, vy: rand(-190, -90) * grow, life: rand(0.4, 0.75), size: rand(5, 10) * (0.5 + grow * 0.6), grav: -30, drag: 1.5 });
    if (Math.random() < dt * 20) addP({ type: 'smoke', x: w.x + rand(-6, 6), y: w.y - rand(40, 60), vx: rand(-15, 15), vy: rand(-40, -20), life: rand(0.5, 0.9), size: rand(4, 7), grav: 0, drag: 1 });
    for (const e of enemies) {
      if (e.dying || w.hit.has(e)) continue;
      if (Math.abs(e.x - w.x) > 14 + e.w / 2) continue;
      if (e.y - e.h > w.y + 4 || e.y < w.y - 62) continue;
      w.hit.add(e); damageEnemy(e, 3, w.f, 140, null);
      for (let k = 0; k < 6; k++) addP({ type: 'fire', x: e.x + rand(-6, 6), y: e.y - rand(0, e.h), vx: rand(-60, 60), vy: rand(-100, -40), life: 0.5, size: rand(4, 6), grav: -40, drag: 2 });
    }
    for (const b of bullets) if (!b.dead && Math.abs(b.x - w.x) < 14 && b.y > w.y - 60 && b.y < w.y + 4) { b.dead = true; burst(b.x, b.y, 8, RGB.orange, 100, 0.4, 2); }
  }
  for (let i = chainQ.length - 1; i >= 0; i--) {
    const c = chainQ[i]; c.t -= dt;
    if (c.t > 0) continue;
    chainQ.splice(i, 1);
    if (!c.e.dying) damageEnemy(c.e, 1, c.dir, 160, null);
  }
}

// ---- explosions
function explode(x, y, s = 1) {
  addP({ type: 'flash', x, y, vx: 0, vy: 0, life: 0.18, size: 46 * s });
  for (let i = 0; i < 16 * s; i++) {
    const a = rand(0, TAU), v = rand(30, 170) * s;
    addP({ type: 'fire', x: x + rand(-4, 4), y: y + rand(-4, 4), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: rand(0.35, 0.75), size: rand(4, 9) * s, grav: -50, drag: 3 });
  }
  for (let i = 0; i < 6 * s; i++) addP({ type: 'smoke', x: x + rand(-10, 10), y: y + rand(-10, 6), vx: rand(-40, 40), vy: rand(-60, -15), life: rand(0.6, 1.1), size: rand(5, 9) * s, grav: 0, drag: 1.2 });
  sparks(x, y, 8, 1, RGB.gold); sparks(x, y, 8, -1, RGB.gold);
  ring(x, y, RGB.orange, 48 * s, 0.4, 4); ring(x, y, RGB.white, 30 * s, 0.25, 2);
  shake = Math.max(shake, 4 * s);
  SFX.explode();
}

function updPlayer(dt) {
  if (P.dead) {
    P.deadT += dt;
    return;
  }
  P.inv -= dt; P.jumpCd -= dt;
  if (P.super > 0) {
    P.super -= dt;
    if (Math.random() < dt * 30) addP({ type: 'glow', x: P.x + rand(-8, 8), y: P.y - rand(4, 34), vx: rand(-10, 10), vy: rand(-60, -20), life: 0.5, size: 2, rgb: Math.random() < 0.5 ? RGB.gold : RGB.cyan, grav: 0, drag: 1 });
  }
  P.ghost = Math.max(P.hp, P.ghost - dt * 30);
  // gentle regeneration when out of trouble
  P.calm += dt;
  if (P.calm > 3.5 && P.hp < P.maxhp) P.hp = Math.min(P.maxhp, P.hp + 2.5 * dt);
  if (P.weapon) { P.weapon.t -= dt; if (P.weapon.t <= 0) P.weapon = null; }
  P.weaponCd -= dt;
  const v = readStick();
  const up = v.y < -0.55, down = v.y > 0.6;
  const upEdge = up && !P.prevUp, downEdge = down && !P.prevDown;
  P.prevUp = up; P.prevDown = down;
  if (P.mantle) { updMantle(dt); Input.taps.length = 0; return; }
  if (P.climb) {
    const L = P.ladder;
    let moving = false;
    if (v.y < -0.3) { P.y -= CLIMB * dt; moving = true; }
    else if (v.y > 0.3) { P.y += CLIMB * dt; moving = true; }
    if (moving) P.climbPh += dt * 10;
    const topY = floorY(L.lower + 1), botY = floorY(L.lower);
    if (P.y <= topY) { P.y = topY; P.floor = L.lower + 1; P.climb = false; P.onGround = true; P.ladder = null; SFX.step(); }
    else if (P.y >= botY) { P.y = botY; P.floor = L.lower; P.climb = false; P.onGround = true; P.ladder = null; SFX.step(); }
    if (P.climb && Math.abs(v.x) > 0.5 && !P.atk) P.face = sign(v.x);
  } else {
    let target = v.x * RUN * (P.super > 0 ? 1.15 : 1);
    if (Math.abs(v.x) < 0.2) target = 0;
    P.crouch = false;
    if (down && P.onGround) {
      const l = findLadderDown();
      if (l && !P.atk) { startClimb(l, true); return; }
      if (downEdge) {
        if (time - P.lastDown < 0.45 && P.floor > 0 && !P.atk) { startDrop(); return; }
        P.lastDown = time;
      }
      P.crouch = true; target *= 0.3;
    }
    if (up && !P.atk) {
      const l = P.onGround ? findLadderUp() : null;
      if (l) { startClimb(l, false); return; }
      if (P.onGround && P.jumpCd <= 0) {
        P.vy = -JUMPV; P.onGround = false; P.jumpCd = 0.15; P.jumps = 1;
        SFX.jump(); dust(P.x, P.y, 4);
      } else if (!P.onGround && upEdge && P.jumps === 1 && P.floor < Lv.floors - 1) { startMantle(); return; }
    }
    if (P.atk && P.onGround) target *= 0.25;
    const acc = P.onGround ? 1500 : 800;
    if (P.atk && P.atk.def.dash && P.atk.t < 0.17) { /* dash controls vx */ }
    else if (P.vx < target) P.vx = Math.min(target, P.vx + acc * dt);
    else if (P.vx > target) P.vx = Math.max(target, P.vx - acc * dt);
    if (!P.atk && Math.abs(v.x) > 0.2) P.face = sign(v.x);
    // vertical physics
    if (!P.onGround) {
      P.vy += G * dt;
      P.y += P.vy * dt;
      P.dropT -= dt;
      const fy = floorY(P.floor);
      if (P.y >= fy) {
        P.y = fy; P.vy = 0; P.onGround = true; P.jumps = 0;
        SFX.land(); dust(P.x, P.y, 5);
        if (P.dropping) { P.dropping = false; groundPound(); }
      }
      // head bump on girder above (not while dropping through one)
      const ceil = floorY(P.floor) - S + 16 + 34 * CS;
      if (P.dropT <= 0 && P.floor < Lv.floors - 1 && P.y < ceil) { P.y = ceil; P.vy = Math.max(P.vy, 0); }
    }
    P.x += P.vx * dt;
    P.x = clamp(P.x, 12, Lv.W - 12);
    if (P.onGround && Math.abs(P.vx) > 20) {
      P.run += dt * Math.abs(P.vx) / 9;
      P.stepT -= dt;
      if (P.stepT <= 0) { P.stepT = 0.26; SFX.step(); if (Math.random() < 0.4) dust(P.x, P.y, 1); }
    } else P.run = 0;
  }
  // attacks
  while (Input.taps.length) startAttack(Input.taps.shift());
  updAttack(dt);
  // goal
  const gl = Lv.goal;
  if (!P.climb && P.floor === gl.floor && Math.abs(P.x - gl.x) < 22) levelClear();
}

// ============================================================ enemies
function spawnEnemy() {
  const n = levelNum;
  const pool = ['drone', 'drone', 'drone', 'spitter'];
  if (n >= 2) pool.push('reaper', 'hornet', 'drone');
  if (n >= 3) pool.push('beetle', 'reaper', 'spitter');
  if (n >= 4) pool.push('hornet', 'beetle', 'reaper');
  const type = pick(pool);
  const T = ETYPES[type];
  let side = Math.random() < 0.5 ? -1 : 1;
  let x = side < 0 ? cam.x - 30 : cam.x + VW + 30;
  if (x < 14 || x > Lv.W - 14) { side = -side; x = side < 0 ? cam.x - 30 : cam.x + VW + 30; }
  x = clamp(x, 14, Lv.W - 14);
  let fl = P.floor;
  const r = Math.random();
  if (r < 0.2) fl += 1; else if (r < 0.4) fl -= 1;
  fl = clamp(fl, 0, Lv.floors - 1);
  // never spawn onto the goal floor right next to the goal
  const e = {
    type, x, y: floorY(fl), floor: fl, w: T.w, h: T.h, hp: T.hp + (n >= 5 ? 1 : 0), face: -side,
    state: 'walk', t: rand(0, 5), wt: 0, cd: rand(1, 2.5), stun: 0, kx: 0, hitT: 0, dying: false, deadT: 0,
    climbing: false, ladder: null, ph: rand(0, TAU),
  };
  if (T.fly) { e.y = floorY(fl) - rand(60, 90); e.hover = rand(70, 130); }
  // fade/arrive in from the edge
  enemies.push(e);
}
function sameFloorAsPlayer(e) {
  if (P.climb) return Math.abs(P.y - e.y) < 26;
  return P.floor === e.floor && P.onGround || (P.floor === e.floor && P.y > e.y - 60);
}
function updEnemy(e, dt) {
  const T = ETYPES[e.type];
  e.t += dt;
  if (e.hitT > 0) e.hitT -= dt;
  if (e.dying) { e.deadT += dt; return; }
  if (e.stun > 0) {
    e.stun -= dt;
    e.x += e.kx * dt; e.kx *= Math.exp(-6 * dt);
    e.x = clamp(e.x, 10, Lv.W - 10);
    return;
  }
  if (T.fly) return updHornet(e, dt, T);
  if (e.climbing) {
    const L = e.ladder, dirUp = e.climbDir < 0;
    e.y += e.climbDir * 60 * dt;
    const topY = floorY(L.lower + 1), botY = floorY(L.lower);
    if (dirUp && e.y <= topY) { e.y = topY; e.floor = L.lower + 1; e.climbing = false; }
    if (!dirUp && e.y >= botY) { e.y = botY; e.floor = L.lower; e.climbing = false; }
    if (e.climbing && Math.abs(P.x - e.x) < 18 && Math.abs((P.y - 20) - (e.y - e.h / 2)) < 30 && e.cd <= 0) {
      hurtPlayer(T.dmg, sign(P.x - e.x)); e.cd = 1.2;
    }
    e.cd -= dt;
    return;
  }
  e.cd -= dt;
  if (e.state === 'windup') {
    e.wt -= dt;
    if (e.wt <= 0) {
      e.state = 'strike'; e.wt = 0.22;
      if (e.type === 'reaper') e.x += e.face * 14;
      const dx = P.x - e.x;
      if (Math.abs(dx) < T.reach + 10 && sign(dx) === e.face && sameFloorAsPlayer(e)) hurtPlayer(T.dmg, e.face);
    }
    return;
  }
  if (e.state === 'strike') { e.wt -= dt; if (e.wt <= 0) { e.state = 'walk'; e.cd = rand(0.6, 1.1); } return; }
  if (e.state === 'charge') {
    e.wt -= dt;
    if (Math.random() < dt * 25) addP({ type: 'glow', x: e.x + e.face * 8 + rand(-6, 6), y: e.y - 26 + rand(-6, 6), vx: -e.face * 20, vy: 0, life: 0.3, size: 1.5, rgb: RGB.ichor, grav: 0, drag: 0 });
    if (e.wt <= 0) {
      const high = e.shotHigh;
      fireBullet(e.x + e.face * 12, e.y - (high ? 34 : 8.5), e.face * rand(70, 90), 0, RGB.ichor);
      e.state = 'walk'; e.cd = rand(2.2, 3.6);
    }
    return;
  }
  // walking / pathing
  const same = sameFloorAsPlayer(e) && !P.dead;
  let move = 0;
  if (same) {
    const dx = P.x - e.x;
    e.face = sign(dx);
    if (T.shooter) {
      const ad = Math.abs(dx);
      if (ad > 80 && ad < 240 && e.cd <= 0) {
        e.state = 'charge'; e.wt = 0.75; e.shotHigh = Math.random() < 0.5; SFX.charge(); return;
      }
      if (ad < T.reach + 4 && e.cd <= 0) { e.state = 'windup'; e.wt = T.wind; return; }
      move = ad > 150 ? e.face : ad < 70 ? -e.face * 0.6 : 0;
    } else {
      if (Math.abs(dx) < T.reach + 2 && e.cd <= 0) { e.state = 'windup'; e.wt = T.wind; return; }
      move = Math.abs(dx) > T.reach - 4 ? e.face : 0;
    }
  } else if (T.climb && !P.dead) {
    const pf = P.climb ? (P.y < (floorY(P.ladder.lower) + floorY(P.ladder.lower + 1)) / 2 ? P.ladder.lower + 1 : P.ladder.lower) : P.floor;
    const goUp = pf > e.floor;
    if (pf !== e.floor) {
      const cand = Lv.ladders.filter(l => l.lower === (goUp ? e.floor : e.floor - 1));
      let best = null, bd = 1e9;
      for (const l of cand) { const d = Math.abs(l.x - e.x); if (d < bd) { bd = d; best = l; } }
      if (best) {
        if (Math.abs(best.x - e.x) < 2) {
          e.climbing = true; e.ladder = best; e.x = best.x; e.climbDir = goUp ? -1 : 1;
          if (!goUp) e.y += 2;
          return;
        }
        e.face = sign(best.x - e.x); move = e.face;
        if (Math.abs(best.x - e.x) < T.speed * dt) { e.x = best.x; move = 0; }
      }
    }
  } else {
    // non-climbers pace beneath / above the player
    const dx = P.x - e.x;
    if (Math.abs(dx) > 30) { e.face = sign(dx); move = e.face * 0.6; }
  }
  e.x += move * T.speed * dt;
  e.x = clamp(e.x, 10, Lv.W - 10);
  e.moving = move !== 0;
}
function updHornet(e, dt, T) {
  const side = sign(e.x - P.x);
  const tx = P.x + side * e.hover;
  const ty = Math.min(P.y - 76, floorY(clamp(P.floor, 0, Lv.floors - 1)) - 60) + Math.sin(e.t * 2.2) * 10;
  e.face = -side;
  if (e.state === 'charge') {
    e.wt -= dt;
    if (e.wt <= 0) {
      const ax = P.x - e.x, ay = (P.y - 20) - (e.y - 8), d = Math.hypot(ax, ay) || 1, sp = 78;
      fireBullet(e.x + e.face * 4, e.y - 2, ax / d * sp, ay / d * sp, RGB.magenta);
      e.state = 'walk'; e.cd = rand(2.6, 4.2);
    }
    return;
  }
  e.x += clamp(tx - e.x, -1, 1) * Math.min(Math.abs(tx - e.x), T.speed) * dt * 1.2;
  e.y += clamp(ty - e.y, -1, 1) * Math.min(Math.abs(ty - e.y), T.speed) * dt * 1.2;
  e.x = clamp(e.x, 10, Lv.W - 10);
  e.cd -= dt;
  if (e.cd <= 0 && Math.abs(P.x - e.x) < 220 && Math.abs(P.y - e.y) < 160 && !P.dead) { e.state = 'charge'; e.wt = T.wind; SFX.charge(); }
  // touching the player stings
  if (Math.abs(P.x - e.x) < 16 && Math.abs((P.y - 20) - (e.y - 12)) < 22) hurtPlayer(T.dmg, sign(P.x - e.x));
}
function fireBullet(x, y, vx, vy, rgb) {
  bullets.push({ x, y, vx, vy, rgb, t: 0, life: 6, r: 5 });
  SFX.shoot();
  burst(x, y, 6, rgb, 60, 0.3, 2);
}
function updBullets(dt) {
  const [hx0, hy0, hx1, hy1] = playerHurtbox();
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.t += dt;
    const py = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (Math.random() < dt * 30) addP({ type: 'glow', x: b.x, y: b.y, vx: -b.vx * 0.2, vy: rand(-8, 8), life: 0.35, size: 1.6, rgb: b.rgb, grav: 0, drag: 0 });
    let dead = b.dead || b.t > b.life || b.x < -20 || b.x > Lv.W + 20;
    // girders stop bullets
    for (let f = 0; f < Lv.floors && !dead; f++) {
      const fy = floorY(f);
      if ((py < fy && b.y >= fy) || (py > fy + 14 && b.y <= fy + 14)) dead = true;
    }
    if (!dead && !P.dead && P.inv <= 0) {
      const cx = clamp(b.x, hx0, hx1), cy = clamp(b.y, hy0, hy1);
      if ((cx - b.x) ** 2 + (cy - b.y) ** 2 < b.r * b.r) { hurtPlayer(7, sign(b.vx)); dead = true; }
    }
    if (dead) {
      if (!b.dead) burst(b.x, b.y, 8, b.rgb, 90, 0.35, 2);
      bullets.splice(i, 1);
    }
  }
}
function updWaves(dt) {
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.t += dt; w.x += w.vx * dt;
    if (w.t > w.life) { waves.splice(i, 1); continue; }
    for (const e of enemies) {
      if (e.dying || w.hit.has(e)) continue;
      if (Math.abs(e.x - w.x) < 14 + e.w / 2 && e.y - e.h < w.y + 18 && e.y > w.y - 18) {
        w.hit.add(e); damageEnemy(e, 1, w.face, 90, null);
      }
    }
    for (const b of bullets) if (!b.dead && Math.abs(b.x - w.x) < 14 && Math.abs(b.y - w.y) < 20) { b.dead = true; SFX.deflect(); }
  }
}

// ============================================================ pickups
function spawnPickup(type, x, y) {
  pickups.push({ type, x, y, t: 0, life: 12 });
}
function updPickups(dt) {
  pickupT -= dt;
  if (pickupT <= 0) {
    pickupT = rand(8, 13);
    const r = Math.random();
    const type = P.hp < 60 && r < 0.4 ? 'health' : pick(['laser', 'flame', 'laser', 'flame', 'super', 'health']);
    const f = clamp(P.floor + randi(-1, 1), 0, Lv.floors - 1);
    spawnPickup(type, clamp(rand(cam.x + 40, cam.x + VW - 40), 30, Lv.W - 30), floorY(f) - 24);
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    if (p.t > p.life) { pickups.splice(i, 1); continue; }
    const py = p.y + Math.sin(p.t * 3) * 3;
    if (!P.dead && Math.abs(P.x - p.x) < 18 && Math.abs((P.y - 20) - py) < 26) {
      pickups.splice(i, 1);
      if (p.type === 'health') {
        P.hp = Math.min(P.maxhp, P.hp + 35); SFX.heal();
        burst(p.x, py, 20, RGB.green, 140, 0.6); ring(p.x, py, RGB.green, 40);
        popup(p.x, py - 14, '+HEALTH', '#9dffb0');
      } else if (p.type === 'laser' || p.type === 'flame') {
        P.weapon = { type: p.type, t: 14 }; P.weaponCd = 0; SFX.power(); SFX.weapon(); flash = 0.15;
        const rgb = p.type === 'laser' ? RGB.magenta : RGB.orange;
        burst(p.x, py, 26, rgb, 200, 0.7); ring(p.x, py, rgb, 60, 0.45, 4);
        popup(p.x, py - 14, p.type === 'laser' ? 'LONG LASER' : 'FLAME WALL', p.type === 'laser' ? '#ff9cf0' : '#ffb35a', 13);
      } else {
        P.super = 9; SFX.supercharge(); flash = 0.25;
        burst(p.x, py, 30, RGB.gold, 200, 0.7); ring(p.x, py, RGB.gold, 70, 0.5, 4); ring(p.x, py, RGB.cyan, 50, 0.4, 2);
        popup(p.x, py - 14, 'SUPERCHARGE', '#ffe08a', 13);
      }
    }
  }
}

// ============================================================ flow
function levelClear() {
  if (state !== 'play') return;
  setState('clear');
  Lv.goal.lit = 0.001;
  SFX.clear();
  musicPlay(null);
  const gx = Lv.goal.x, gy = floorY(Lv.goal.floor);
  ring(gx, gy - 30, RGB.cyan, 120, 0.8, 5); ring(gx, gy - 30, RGB.gold, 80, 0.6, 3);
  burst(gx, gy - 30, 50, Lv.up ? RGB.cyan : RGB.amber, 260, 1.2, 3);
  for (const e of enemies) if (!e.dying) { e.dying = true; e.deadT = 0; burst(e.x, e.y - e.h / 2, 12, RGB.ichor, 160, 0.6); }
  bullets = [];
  const timeBonus = Math.max(0, Math.round((150 - levelTime) * 20));
  tally = { level: 1000 * levelNum, health: Math.round(P.hp) * 10, time: timeBonus };
  tally.total = tally.level + tally.health + tally.time;
  score += tally.total;
  saveHi();
}
function saveHi() {
  if (score > hiscore) { hiscore = score; try { localStorage.setItem('hivefall_hi', String(hiscore)); } catch (e) {} }
}
function togglePause() {
  if (state === 'play') { setState('pause'); musicPlay(null); }
  else if (state === 'pause') { setState('play'); musicPlay('game'); }
}
function insertCoin(fromState) {
  if (coinAnim) return;
  coinAnim = { t: 0, from: fromState, bonged: false, clinked: false };
}
function keyCoin() { if (state === 'title' || state === 'gameover') insertCoin(state); }
function keyStart() {
  if (state === 'boot') bootToTitle();
  else if (state === 'title' && credits > 0) pressStart();
  else if (state === 'gameover') tryContinue();
  else if (state === 'clear' && stateT > 1.5) startLevel(levelNum + 1);
  else if (state === 'pause') togglePause();
}
function pressStart() {
  if (credits <= 0) return;
  credits--;
  SFX.start();
  flash = 0.4;
  startGame();
}
function tryContinue() {
  if (credits <= 0) { insertCoin('gameover'); return; }
  credits--;
  SFX.start();
  P.dead = false; P.hp = P.ghost = P.maxhp; P.inv = 2.5; P.atk = null;
  ring(P.x, P.y - 16, RGB.cyan, 160, 0.6, 5);
  for (const e of enemies) if (!e.dying && Math.abs(e.x - P.x) < 200) { e.dying = true; e.deadT = 0; burst(e.x, e.y - e.h / 2, 12, RGB.ichor, 160, 0.6); }
  bullets = [];
  setState('play');
  musicPlay('game');
}
function bootToTitle() {
  initAudio();
  setState('title');
  musicPlay('title');
  SFX.blip();
}
function onScreenTapDown(p) {
  if (state === 'boot') { bootToTitle(); Input.id = null; Input.active = false; return; }
  if (state === 'pause') { togglePause(); Input.id = null; Input.active = false; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') togglePause(); });
// a phone keeps a hidden page's sound playing: go silent on every screen while hidden
document.addEventListener('visibilitychange', () => { if (ac) document.hidden ? ac.suspend() : ac.resume(); });
window.addEventListener('pagehide', () => { if (ac) ac.suspend(); });


// ============================================================ update
function snapCamera() {
  cam.x = clamp(P.x - VW / 2, 0, Math.max(0, Lv.W - VW));
  cam.y = clamp(P.y - VH * 0.56, Lv.top - 170, Math.max(Lv.top - 170, Lv.worldH - VH));
}
function updCamera(dt) {
  const tx = clamp(P.x - VW / 2 + P.face * 30, 0, Math.max(0, Lv.W - VW));
  const ty = clamp(P.y - VH * 0.56, Lv.top - 170, Math.max(Lv.top - 170, Lv.worldH - VH));
  const k = 1 - Math.exp(-5 * dt);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
}
function update(dt) {
  time += dt; stateT += dt;
  musicTick();
  if (flash > 0) flash -= dt;
  if (hurtFlash > 0) hurtFlash -= dt;
  if (speedLines > 0) speedLines -= dt;
  shake = Math.max(0, shake - dt * 30);
  if (coinAnim) updCoin(dt);
  if (state === 'boot' || state === 'title') { Input.taps.length = 0; return; }
  if (state === 'pause') { Input.taps.length = 0; return; }
  if (state === 'intro') {
    introT -= dt; Input.taps.length = 0;
    updParts(dt); updCamera(dt);
    if (introT <= 0) setState('play');
    return;
  }
  if (state === 'clear') {
    Lv.goal.lit += dt;
    Input.taps.length = 0;
    updParts(dt);
    for (const e of enemies) e.deadT += dt;
    enemies = enemies.filter(e => e.deadT < 0.6);
    if (Math.random() < dt * 8) burst(Lv.goal.x + rand(-60, 60), floorY(Lv.goal.floor) - rand(60, 200), 14, pick([RGB.gold, RGB.cyan, RGB.magenta, RGB.green]), 160, 0.9, 2.5);
    updCamera(dt);
    return;
  }
  if (state === 'gameover') {
    Input.taps.length = 0;
    updParts(dt);
    for (const e of enemies) updEnemy(e, dt * 0.3);
    if (!coinAnim) {
      const before = Math.ceil(continueT);
      continueT -= dt;
      if (Math.ceil(continueT) !== before && continueT > 0) SFX.tick();
      if (continueT <= 0) { saveHi(); setState('title'); musicPlay('title'); P = null; }
    }
    return;
  }
  // ---- play
  if (hitstop > 0) { hitstop -= dt; updParts(dt * 0.25); return; }
  levelTime += dt;
  if (showTutorial) { tutorialT -= dt; if (tutorialT <= 0) showTutorial = false; }
  if (chainT > 0) { chainT -= dt; if (chainT <= 0) chain = 0; }
  updPlayer(dt);
  if (state !== 'play') return;
  if (P.dead && P.deadT > 1.3) {
    setState('gameover'); continueT = 9.99; SFX.gameover(); saveHi();
  }
  // spawning
  spawnT -= dt;
  const alive = enemies.filter(e => !e.dying).length;
  const maxAlive = Math.min(3 + levelNum, 10);
  if (spawnT <= 0 && !P.dead) {
    spawnT = Math.max(0.8, 2.3 - levelNum * 0.15) * rand(0.7, 1.3);
    if (alive < maxAlive) spawnEnemy();
  }
  for (const e of enemies) updEnemy(e, dt);
  // keep enemies from stacking
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j];
    if (a.dying || b.dying || a.climbing || b.climbing || a.floor !== b.floor || ETYPES[a.type].fly || ETYPES[b.type].fly) continue;
    const d = b.x - a.x, min = (a.w + b.w) * 0.35;
    if (Math.abs(d) < min) { const push = (min - Math.abs(d)) * 0.5 * sign(d || 1); a.x -= push; b.x += push; }
  }
  enemies = enemies.filter(e => !(e.dying && e.deadT > 0.5));
  updBullets(dt);
  updWaves(dt);
  updWeapons(dt);
  updPickups(dt);
  updParts(dt);
  updCamera(dt);
}

// ============================================================ drawing: world
function drawGirders() {
  const x0 = Math.max(0, cam.x - 20), x1 = Math.min(Lv.W, cam.x + VW + 20);
  // background columns
  for (const cx of Lv.columns) {
    if (cx < x0 - 20 || cx > x1 + 20) continue;
    const yt = floorY(Lv.floors - 1) - 40, yb = floorY(0) + 70;
    ctx.fillStyle = 'rgba(28,18,30,0.92)';
    ctx.fillRect(cx - 5, yt, 10, yb - yt);
    ctx.strokeStyle = 'rgba(28,18,30,0.75)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let y = yt; y < yb; y += 28) { ctx.moveTo(cx - 5, y); ctx.lineTo(cx + 5, y + 28); ctx.moveTo(cx + 5, y); ctx.lineTo(cx - 5, y + 28); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,160,90,0.35)'; ctx.fillRect(cx - 5, yt, 1, yb - yt);
  }
  // end posts
  for (const ex of [0, Lv.W]) {
    if (ex < x0 - 30 || ex > x1 + 30) continue;
    const yt = floorY(Lv.floors - 1) - 60, yb = floorY(0) + 70;
    ctx.fillStyle = '#120c14'; ctx.fillRect(ex - 8, yt, 16, yb - yt);
    ctx.fillStyle = 'rgba(255,170,90,0.6)'; ctx.fillRect(ex - 8, yt, 1, yb - yt);
    for (let y = yt; y < yb; y += 24) { ctx.fillStyle = (y / 24) % 2 < 1 ? '#3a2a12' : '#120c14'; ctx.fillRect(ex - 6, y, 12, 12); }
  }
  for (let i = 0; i < Lv.floors; i++) {
    const y = floorY(i);
    if (y < cam.y - 30 || y > cam.y + VH + 30) continue;
    // top flange
    ctx.fillStyle = '#1b131d'; ctx.fillRect(x0, y, x1 - x0, 4);
    // web truss
    ctx.fillStyle = '#0f0a12'; ctx.fillRect(x0, y + 4, x1 - x0, 9);
    ctx.strokeStyle = '#2b1f2e'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    const s0 = Math.floor(x0 / 18) * 18;
    for (let x = s0; x < x1; x += 18) { ctx.moveTo(x, y + 4); ctx.lineTo(x + 9, y + 13); ctx.lineTo(x + 18, y + 4); }
    ctx.stroke();
    // bottom flange
    ctx.fillStyle = '#1b131d'; ctx.fillRect(x0, y + 13, x1 - x0, 3);
    // sunlit rim
    ctx.fillStyle = 'rgba(255,176,100,0.85)'; ctx.fillRect(x0, y, x1 - x0, 1);
    ctx.fillStyle = 'rgba(255,140,80,0.25)'; ctx.fillRect(x0, y + 13, x1 - x0, 0.7);
    // rivets
    ctx.fillStyle = '#4a3540';
    for (let x = s0 + 4; x < x1; x += 18) ctx.fillRect(x, y + 1.5, 1.2, 1.2);
  }
}
function drawLadders() {
  for (const l of Lv.ladders) {
    if (l.x < cam.x - 20 || l.x > cam.x + VW + 20) continue;
    const yb = floorY(l.lower), yt = floorY(l.lower + 1) - 14;
    if (yb < cam.y - 10 || yt > cam.y + VH + 10) continue;
    // hole in the upper girder
    ctx.fillStyle = '#060408'; ctx.fillRect(l.x - 9, floorY(l.lower + 1) + 0.5, 18, 15);
    ctx.fillStyle = '#1a121c';
    ctx.fillRect(l.x - 9, yt, 2.5, yb - yt);
    ctx.fillRect(l.x + 6.5, yt, 2.5, yb - yt);
    for (let y = yb - 7; y > yt + 4; y -= 8) ctx.fillRect(l.x - 7, y, 14, 1.8);
    ctx.fillStyle = 'rgba(255,170,95,0.65)';
    ctx.fillRect(l.x - 9, yt, 0.8, yb - yt);
    ctx.fillRect(l.x + 6.5, yt, 0.8, yb - yt);
    // hoops above the top
    ctx.strokeStyle = '#1a121c'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(l.x, yt, 9, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,170,95,0.6)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(l.x, yt - 0.5, 9, Math.PI, Math.PI * 1.5); ctx.stroke();
    // little guide light for the player when standing near a usable ladder
    if (P && !P.climb && Math.abs(P.x - l.x) < 15 && (l.lower === P.floor || l.lower === P.floor - 1)) {
      const yy = l.lower === P.floor ? yt - 8 : floorY(P.floor) + 20;
      glow(l.x, yy, 7 + Math.sin(time * 6) * 2, RGB.cyan, 0.7);
    }
  }
}
function drawGoal() {
  const g = Lv.goal, x = g.x, y = floorY(g.floor);
  if (x < cam.x - 120 || x > cam.x + VW + 120 || y < cam.y - 250 || y > cam.y + VH + 60) return;
  const pulse = 0.6 + Math.sin(time * 4) * 0.4;
  if (Lv.up) {
    // beacon pylon
    if (g.lit > 0) {
      const a = Math.min(1, g.lit * 2);
      const gr = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
      gr.addColorStop(0, 'rgba(120,240,255,0)'); gr.addColorStop(0.5, `rgba(200,255,255,${0.8 * a})`); gr.addColorStop(1, 'rgba(120,240,255,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = gr; ctx.fillRect(x - 14, cam.y - 20, 28, y - 56 - cam.y + 20);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = '#120c14';
    ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x - 4, y - 48); ctx.lineTo(x + 4, y - 48); ctx.lineTo(x + 14, y); ctx.fill();
    ctx.fillRect(x - 8, y - 58, 16, 6);
    ctx.fillStyle = 'rgba(255,170,95,0.7)'; ctx.fillRect(x - 14, y - 1, 28, 1);
    ctx.strokeStyle = '#120c14'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - 10, y - 14); ctx.lineTo(x + 10, y - 14); ctx.moveTo(x - 7, y - 30); ctx.lineTo(x + 7, y - 30); ctx.stroke();
    glow(x, y - 62, g.lit > 0 ? 40 : 14 + pulse * 6, g.lit > 0 ? RGB.white : RGB.cyan, 1);
    glow(x, y - 62, 6, RGB.white, 1);
  } else {
    // hive core: pulsing pod
    const r = 18 + pulse * 2 + (g.lit > 0 ? g.lit * 30 : 0);
    glow(x, y - 20, r * 2.4, RGB.amber, 0.8);
    ctx.fillStyle = '#1a0d0a';
    ctx.beginPath(); ctx.ellipse(x, y - 18, 16, 20, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(255,170,40,${0.5 + pulse * 0.4})`; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) { const a = -1.2 + k * 0.6; ctx.moveTo(x, y - 2); ctx.quadraticCurveTo(x + Math.cos(a) * 18, y - 18, x + Math.cos(a) * 6, y - 36); }
    ctx.stroke();
    glow(x, y - 18, 8, RGB.white, 0.6 + pulse * 0.3);
  }
  // floating marker
  const my = y - 92 + Math.sin(time * 3) * 4;
  txt(Lv.up ? 'BEACON' : 'HIVE CORE', x, my, 8, 'rgba(255,240,200,0.9)');
  txt(Lv.up ? '▼' : '▼', x, my + 10, 9, Lv.up ? '#8ff6ff' : '#ffb84a');
}
function drawPickups() {
  for (const p of pickups) {
    const py = p.y + Math.sin(p.t * 3) * 3;
    if (p.life - p.t < 3 && Math.floor(p.t * 8) % 2 === 0) continue;
    const rgb = { health: RGB.green, super: RGB.gold, laser: RGB.magenta, flame: RGB.orange }[p.type];
    glow(p.x, py, 22, rgb, 0.7);
    ctx.save(); ctx.translate(p.x, py);
    ctx.fillStyle = '#100a12';
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgb(${rgb.join(',')})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgb(${rgb.join(',')})`;
    if (p.type === 'health') { ctx.fillRect(-1.5, -5, 3, 10); ctx.fillRect(-5, -1.5, 10, 3); }
    else if (p.type === 'super') { ctx.beginPath(); ctx.moveTo(1.5, -6); ctx.lineTo(-3.5, 1); ctx.lineTo(0, 1); ctx.lineTo(-1.5, 6); ctx.lineTo(3.5, -1); ctx.lineTo(0, -1); ctx.fill(); }
    else if (p.type === 'laser') { ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(0, -5); ctx.lineTo(5, 0); ctx.lineTo(0, 5); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(-7, -0.6, 14, 1.2); }
    else { ctx.beginPath(); ctx.moveTo(0, -6); ctx.quadraticCurveTo(5, -1, 3, 4); ctx.quadraticCurveTo(0, 6, -3, 4); ctx.quadraticCurveTo(-5, -1, 0, -6); ctx.fill(); ctx.fillStyle = '#fff3c0'; ctx.beginPath(); ctx.arc(0, 2, 1.6, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
}
function drawWeapons() {
  ctx.globalCompositeOperation = 'lighter';
  for (const b of beams) {
    const k = 1 - b.t / b.life, w = (7 + Math.sin(time * 90) * 1.5) * k;
    const xa = b.f > 0 ? b.x0 : b.x0 - b.len;
    let gr = ctx.createLinearGradient(0, b.y - w * 2.4, 0, b.y + w * 2.4);
    gr.addColorStop(0, 'rgba(255,60,220,0)'); gr.addColorStop(0.5, `rgba(255,90,230,${0.75 * k})`); gr.addColorStop(1, 'rgba(255,60,220,0)');
    ctx.fillStyle = gr; ctx.fillRect(xa, b.y - w * 2.4, b.len, w * 4.8);
    ctx.fillStyle = `rgba(255,250,255,${k})`; ctx.fillRect(xa, b.y - w * 0.35, b.len, w * 0.7);
    // pulses travelling down the beam
    for (let i = 0; i < 4; i++) {
      const d = ((b.t * 900 + i * b.len / 4) % b.len);
      glow(b.x0 + b.f * d, b.y, 10 * k, RGB.white, k);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const b of beams) {
    const k = 1 - b.t / b.life;
    glow(b.x0, b.y, 22 * k + 6, RGB.magenta, 1);
    glow(b.x0 + b.f * b.len, b.y, 16 * k + 4, RGB.white, k);
  }
  for (const w of flames) {
    const grow = Math.min(1, w.t / 0.15) * (w.t > w.life - 0.3 ? (w.life - w.t) / 0.3 : 1);
    glow(w.x, w.y - 30, 64 * grow, RGB.orange, 0.5);
    for (let k = 0; k < 9; k++) {
      const fx = w.x + Math.sin(time * 23 + k * 1.7) * (2 + k * 0.6), fy = w.y - 6 - k * 9 * grow;
      glow(fx, fy, (24 - k * 2) * grow, k < 3 ? FIRE[0] : k < 6 ? FIRE[1] : FIRE[2], 0.9);
    }
    glow(w.x, w.y - 8, 10 * grow, RGB.white, 0.8);
  }
}
function drawBullets() {
  for (const b of bullets) {
    const pulse = 1 + Math.sin(b.t * 18) * 0.15;
    glow(b.x, b.y, 16 * pulse, b.rgb, 0.85);
    glow(b.x, b.y, 6, RGB.white, 1);
  }
  for (const w of waves) {
    const k = 1 - w.t / w.life;
    ctx.save(); ctx.translate(w.x, w.y); ctx.scale(w.face, 1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,220,130,${0.7 * k})`;
    ctx.beginPath(); ctx.arc(-8, 0, 20, -1.2, 1.2); ctx.arc(-14, 0, 17, 1.1, -1.1, true); ctx.fill();
    ctx.fillStyle = `rgba(160,250,255,${0.8 * k})`;
    ctx.beginPath(); ctx.arc(-8, 0, 20, -1.0, 1.0); ctx.arc(-11, 0, 18.5, 0.95, -0.95, true); ctx.fill();
    ctx.restore();
  }
}

// ---- silhouette helpers: draw twice, a warm rim offset then the dark body
const RIM = '#ff9d55';
function sil(fn, base, rimCol = RIM, rx = -0.9, ry = -1.1) {
  ctx.save(); ctx.translate(rx, ry); fn(rimCol); ctx.restore();
  fn(base);
}
function limb(col, w, pts) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}
function ell(col, x, y, rx, ry, rot = 0) { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); ctx.fill(); }
function legPair(col, hipX, hipY, ph, moving, w = 2.6, len = 8, crouch = 0) {
  for (let s = 0; s < 2; s++) {
    const a = moving ? Math.sin(ph + s * Math.PI) * 0.65 : (s ? 0.18 : -0.12);
    const kx = hipX + Math.sin(a) * len, ky = hipY + Math.cos(a) * len * (1 - crouch * 0.4);
    const fx = kx + Math.sin(a - 0.5 - crouch * 0.6) * len * 0.2 - 1, fy = -0.5;
    limb(col, w, [hipX, hipY, kx, ky, fx + (moving ? Math.sin(ph + s * Math.PI) * 3 : 0), fy]);
  }
}

// ---- the Shroud (player)
function drawPlayer() {
  if (!P) return;
  const x = P.x, y = P.y;
  ctx.save();
  if (P.inv > 0 && !P.dead && Math.floor(P.inv * 16) % 2 === 0 && state === 'play') ctx.globalAlpha = 0.35;
  ctx.translate(Math.round(x * 2) / 2, Math.round(y * 2) / 2);
  if (P.dead) {
    const k = Math.min(1, P.deadT / 0.6);
    ctx.globalAlpha = 1 - Math.max(0, (P.deadT - 0.6) / 0.7);
    ctx.scale(1, 1 - k * 0.65);
  }
  const face = P.atk ? P.atk.face : P.face;
  ctx.scale(face * CS, CS);
  const moving = P.onGround && Math.abs(P.vx) > 20;
  const ph = P.run;
  const crouch = P.crouch ? 1 : 0;
  const M = P.mantle;
  const mPull = M && M.t >= M_REACH + M_HANG ? clamp((M.t - M_REACH - M_HANG) / M_PULL, 0, 1) : -1;
  const air = !P.onGround && !P.climb && !M;
  const ledge = M ? (M.topY - P.y) / CS : 0; // ledge height in local units
  const bob = moving ? Math.abs(Math.sin(ph)) * -1.5 : Math.sin(time * 2) * 0.4;
  const dy = crouch * 12 + bob;
  const wind = M ? (mPull < 0 ? 0.1 : 0.5) : clamp(Math.abs(P.vx) / RUN, 0, 1.4) + (air ? 0.6 : 0) + (P.dropping ? 0.8 : 0);
  const flut = Math.sin(time * 9 + ph) * 2;
  if (P.super > 0) glow(0, -18 + dy * 0.5, 34, RGB.gold, 0.35 + Math.sin(time * 10) * 0.08);
  const body = (col) => {
    // legs
    if (M) {
      if (mPull < 0) { // dangling, reaching up
        const sw = Math.sin(time * 14) * 1.5;
        limb(col, 3, [-1, -14, -2 + sw, -6, -3 + sw, 1]);
        limb(col, 3, [1, -14, 2 - sw, -6, 1 - sw, 2]);
      } else { // knee hooks over the ledge, then pushes up
        const kk = mPull;
        limb(col, 3, [1, -14, 7, -20 + kk * 8, 6 + kk * 2, -12 + kk * 12]);
        limb(col, 3, [-1, -14, -4, -8 + kk * 2, -6 + kk * 4, -1 - kk * 1]);
      }
    } else if (P.climb) {
      const c = Math.sin(P.climbPh) * 4;
      limb(col, 3, [-2, -14, -3, -7 + c, -2, 0 + c]);
      limb(col, 3, [2, -14, 3, -7 - c, 2, 0 - c]);
    } else if (air) {
      limb(col, 3, [-1, -14, -6, -9, -3, -3]);
      limb(col, 3, [2, -14, 6, -10, 5, -4]);
    } else {
      legPair(col, 0, -14 + dy, ph, moving, 3, 8, crouch);
    }
    // cloak
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-4, -28 + dy);
    ctx.quadraticCurveTo(6, -30 + dy, 6.5, -20 + dy);
    ctx.lineTo(5, -10 + dy * 0.6);
    ctx.lineTo(2, -11 + dy * 0.6);
    ctx.lineTo(-2, -8 + dy * 0.5);
    ctx.lineTo(-6 - wind * 6, -6 + dy * 0.5 + flut);
    ctx.lineTo(-9 - wind * 10, -11 + dy * 0.6 - wind * 3 + flut * 1.5);
    ctx.lineTo(-11 - wind * 13, -9 + dy * 0.6 - wind * 6 - flut);
    ctx.quadraticCurveTo(-9 - wind * 4, -20 + dy, -4, -28 + dy);
    ctx.fill();
    // hood
    ctx.beginPath();
    ctx.moveTo(-5, -27 + dy);
    ctx.quadraticCurveTo(-7 - wind * 1.5, -36 + dy, -6 - wind * 3, -41 + dy);
    ctx.quadraticCurveTo(2, -40 + dy, 6.5, -34 + dy);
    ctx.quadraticCurveTo(8, -30 + dy, 6, -27 + dy);
    ctx.closePath(); ctx.fill();
  };
  sil(body, '#0a0912');
  // face shadow + eye glint
  ctx.fillStyle = '#020104';
  ctx.beginPath(); ctx.ellipse(4.5, -31 + dy, 2.3, 3, 0.2, 0, TAU); ctx.fill();
  const eyeRGB = P.super > 0 ? RGB.gold : RGB.cyan;
  glow(5.2, -31.5 + dy, 3.5, eyeRGB, 0.9);
  ctx.fillStyle = P.super > 0 ? '#fff0b0' : '#c8fbff';
  ctx.fillRect(4.8, -32 + dy, 1.4, 0.9);
  // arm + scimitar
  let ang;
  const a = P.atk;
  const shoulderX = 1, shoulderY = -25 + dy;
  if (M) {
    // both hands reach for, then grip, the top of the girder
    const hy = mPull < 0 ? Math.max(ledge, -46) : ledge;
    const hxB = mPull < 0 ? 0 : 3, hxF = mPull < 0 ? 4 : 7;
    sil(col => { limb(col, 2.6, [-1, shoulderY, hxB, hy]); limb(col, 2.6, [shoulderX, shoulderY, hxF, hy]); }, '#0a0912');
    if (M.grabbed && mPull < 0) glow(hxF, hy, 6, RGB.gold, 0.6);
    drawScimitar(hxF, hy, mPull < 0 ? -1.9 : 2.7);
    ctx.restore();
    return;
  }
  if (a) {
    const arc = a.def.arc, t = clamp(a.t / (a.def.dur * 0.62), 0, 1);
    ang = lerp(arc.a0, arc.a1, easeOut(t));
  } else if (P.climb) ang = -1.2 + Math.sin(P.climbPh) * 0.3;
  else if (air) ang = -0.6;
  else if (moving) ang = 2.5 + Math.sin(ph) * 0.15;
  else ang = 2.2 + Math.sin(time * 2) * 0.05;
  const handR = 6;
  const hx = shoulderX + Math.cos(ang) * handR, hy = shoulderY + Math.sin(ang) * handR * (a ? a.def.arc.sy : 1);
  sil(col => limb(col, 2.6, [shoulderX, shoulderY, hx, hy]), '#0a0912');
  drawScimitar(hx, hy, ang);
  ctx.restore();
}
function drawScimitar(hx, hy, ang) {
  ctx.save();
  ctx.translate(hx, hy); ctx.rotate(ang);
  const sup = P.super > 0;
  // grip + guard
  ctx.fillStyle = '#0a0912';
  ctx.fillRect(-5, -1, 6, 2);
  ctx.fillRect(0, -3.5, 1.6, 7);
  // blade
  const blade = () => {
    ctx.beginPath();
    ctx.moveTo(1.5, -1.6);
    ctx.quadraticCurveTo(16, -3.5, 27, -9.5);
    ctx.quadraticCurveTo(18, 0.5, 1.5, 1.6);
    ctx.closePath();
  };
  ctx.fillStyle = '#120f1c'; blade(); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = sup ? 'rgba(255,220,120,0.95)' : 'rgba(140,245,255,0.9)';
  ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.moveTo(2, 1.4); ctx.quadraticCurveTo(18, 0.5, 27, -9.5); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  glow(27, -9.5, 4, sup ? RGB.gold : RGB.cyan, 0.8);
  ctx.restore();
}
// ---- the swing: exaggerated crescent + action lines
function drawSwing() {
  const a = P && P.atk;
  if (!a) return;
  const d = a.def, arc = d.arc;
  const t = a.t / d.dur;
  const prog = easeOut(clamp(a.t / (d.dur * 0.62), 0, 1));
  const tailP = easeOut(clamp((a.t - d.dur * 0.16) / (d.dur * 0.62), 0, 1));
  const head = lerp(arc.a0, arc.a1, prog), tail = lerp(arc.a0, arc.a1, tailP);
  const fade = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
  const sup = P.super > 0;
  const R = arc.r * (sup ? 1.3 : 1), TH = arc.th * (sup ? 1.35 : 1);
  ctx.save();
  ctx.translate(P.x, P.y);
  ctx.scale(a.face * CS, CS);
  const N = 22;
  const crescent = (grow, thMul) => {
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const s = i / N, an = lerp(tail, head, s), rr = R + grow;
      ctx.lineTo(arc.cx + Math.cos(an) * rr, arc.cy + Math.sin(an) * rr * arc.sy);
    }
    for (let i = N; i >= 0; i--) {
      const s = i / N, an = lerp(tail, head, s), w = TH * thMul * Math.pow(s, 0.7) + grow;
      const rr = R - w;
      ctx.lineTo(arc.cx + Math.cos(an) * rr, arc.cy + Math.sin(an) * rr * arc.sy);
    }
    ctx.closePath();
  };
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = sup ? `rgba(120,230,255,${0.3 * fade})` : `rgba(255,140,50,${0.32 * fade})`;
  crescent(5, 1.4); ctx.fill();
  ctx.fillStyle = sup ? `rgba(255,220,120,${0.55 * fade})` : `rgba(255,200,110,${0.6 * fade})`;
  crescent(1.5, 1.1); ctx.fill();
  ctx.fillStyle = `rgba(255,252,240,${0.95 * fade})`;
  crescent(0, 0.55); ctx.fill();
  // action lines radiating off the arc
  ctx.strokeStyle = `rgba(255,245,225,${0.85 * fade})`;
  for (const l of a.lines) {
    const an = lerp(tail, head, l.s);
    const r0 = R + l.off, r1 = r0 + l.len * (d.big ? 1.4 : 1) * (sup ? 1.3 : 1);
    ctx.lineWidth = l.w;
    ctx.beginPath();
    ctx.moveTo(arc.cx + Math.cos(an) * r0, arc.cy + Math.sin(an) * r0 * arc.sy);
    ctx.lineTo(arc.cx + Math.cos(an) * r1, arc.cy + Math.sin(an) * r1 * arc.sy);
    ctx.stroke();
  }
  // tangent speed streaks trailing the blade tip
  const tx = arc.cx + Math.cos(head) * R, ty = arc.cy + Math.sin(head) * R * arc.sy;
  const dir = sign(arc.a1 - arc.a0);
  const tgx = -Math.sin(head) * dir, tgy = Math.cos(head) * dir * arc.sy;
  ctx.lineWidth = 1;
  for (let k = 0; k < 3; k++) {
    const o = (k - 1) * 4;
    ctx.beginPath();
    ctx.moveTo(tx - tgx * 6 + tgy * o, ty - tgy * 6 - tgx * o);
    ctx.lineTo(tx - tgx * (26 + k * 6) + tgy * o, ty - tgy * (26 + k * 6) - tgx * o);
    ctx.stroke();
  }
  if (a.type === 'lunge' && a.t < 0.22) {
    for (let k = 0; k < 6; k++) {
      const yy = -6 - k * 6;
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-14 - k * 3, yy); ctx.lineTo(-44 - k * 5, yy); ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  if (fade > 0.3) glow(P.x + a.face * CS * (arc.cx + Math.cos(head) * R), P.y + CS * (arc.cy + Math.sin(head) * R * arc.sy), 12, sup ? RGB.cyan : RGB.gold, 0.7 * fade);
}

// ---- the Swarm
function drawEnemy(e) {
  const T = ETYPES[e.type];
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.dying) {
    const k = e.deadT / 0.5;
    ctx.globalAlpha = Math.max(0, 1 - k);
    ctx.scale(1 + k * 0.3, 1 - k * 0.5);
  }
  ctx.scale(e.face * CS, CS);
  const flash = e.hitT > 0;
  const base = flash ? '#fff4dc' : '#140d12';
  const rim = flash ? '#ffffff' : RIM;
  const ph = e.t * (T.speed / 6);
  const mv = e.moving && !e.climbing;
  const wind = e.state === 'windup' ? 1 - e.wt / T.wind : 0;
  const strike = e.state === 'strike';
  switch (e.type) {
    case 'drone': drawDrone(base, rim, ph, mv, wind, strike, e); break;
    case 'reaper': drawReaper(base, rim, ph, mv, wind, strike, e); break;
    case 'beetle': drawBeetle(base, rim, ph, mv, wind, strike, e); break;
    case 'spitter': drawSpitter(base, rim, ph, mv, wind, strike, e); break;
    case 'hornet': drawHornet(base, rim, ph, e); break;
  }
  ctx.restore();
  // telegraph: a sharp glint before a strike
  if (e.state === 'windup' && !e.dying) {
    const k = 1 - e.wt / T.wind;
    glow(e.x + e.face * 6, e.y - e.h * 0.8, 6 + k * 10, RGB.red, 0.4 + k * 0.6);
  }
}
function eye(x, y, rgb, r = 3.2) { glow(x, y, r * 2.2, rgb, 0.9); ctx.fillStyle = '#fff'; ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2); }
function drawDrone(base, rim, ph, mv, wind, strike, e) {
  const climb = e.climbing;
  const by = mv ? Math.abs(Math.sin(ph)) * -1.2 : 0;
  sil(col => {
    if (climb) { const c = Math.sin(e.t * 9) * 3; limb(col, 2.4, [-2, -14, -3, -7 + c, -2, 0]); limb(col, 2.4, [2, -14, 3, -7 - c, 2, 0]); }
    else legPair(col, -1, -14 + by, ph, mv, 2.4, 8);
    ell(col, -9, -17 + by, 7.5, 5.5, -0.5);          // abdomen
    ell(col, -3, -18 + by, 2.2, 2);                  // petiole
    ell(col, 0, -22 + by, 4, 5.5, 0.3);              // thorax
    ell(col, 4, -29 + by, 5, 4.2, 0.2);              // head
    limb(col, 1, [3, -32 + by, 5, -38 + by, 10, -40 + by]);     // antennae
    limb(col, 1, [1, -32 + by, 1, -38 + by, 5, -42 + by]);
    limb(col, 1.4, [8, -27 + by, 11, -26 + by, 10, -24 + by]); // mandible
    const reach = strike ? 10 : 0, lift = wind * 8;
    limb(col, 2, [1, -24 + by, 7 + reach * 0.5, -21 + by - lift, 12 + reach, -22 + by - lift * 1.4]);
    limb(col, 2, [-1, -22 + by, 5 + reach * 0.3, -18 + by - lift * 0.5, 9 + reach * 0.8, -17 + by - lift]);
  }, base, rim);
  eye(5.5, -30 + by, RGB.red, 2.6);
}
function drawReaper(base, rim, ph, mv, wind, strike, e) {
  const by = mv ? Math.abs(Math.sin(ph)) * -1 : 0;
  sil(col => {
    // four spindly legs
    for (let s = 0; s < 2; s++) {
      const a = mv ? Math.sin(ph + s * Math.PI) * 0.5 : 0;
      limb(col, 1.6, [-2, -22 + by, -8 + a * 6, -14, -10 + a * 8, 0]);
      limb(col, 1.6, [0, -22 + by, 5 + a * 6, -13, 4 + a * 8, 0]);
    }
    ell(col, -9, -22 + by, 10, 3.6, -0.45);              // abdomen
    limb(col, 4, [-1, -21 + by, 2, -35 + by]);           // thorax
    ctx.fillStyle = col;                                  // triangular head
    ctx.beginPath(); ctx.moveTo(-1, -40 + by); ctx.lineTo(9, -38 + by); ctx.lineTo(3, -32 + by); ctx.fill();
    limb(col, 0.8, [1, -40 + by, -2, -50 + by, 4, -55 + by]);
    limb(col, 0.8, [3, -40 + by, 6, -51 + by, 12, -54 + by]);
    // raptorial arm with scythe
    const up = wind * 1.0, out = strike ? 1 : 0;
    const ex = 3 + Math.cos(-0.4 - up) * 9 + out * 6, ey = -33 + by + Math.sin(-0.4 - up) * 9;
    limb(col, 2.4, [2, -33 + by, ex, ey]);
    const bx = ex + (strike ? 14 : -4 + up * 2), byy = ey + (strike ? 8 : 12 - up * 16);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(ex - 1, ey - 1); ctx.quadraticCurveTo((ex + bx) / 2 + 4, (ey + byy) / 2 - 4, bx, byy); ctx.lineTo(ex + 1, ey + 2); ctx.fill();
  }, base, rim);
  if (e.state === 'windup' || strike) glow(3 + (strike ? 20 : 0), -28, 10, RGB.white, 0.25);
  eye(6, -37 + by, RGB.green, 2.8);
}
function drawBeetle(base, rim, ph, mv, wind, strike, e) {
  const by = mv ? Math.abs(Math.sin(ph)) * -1 : 0;
  sil(col => {
    legPair(col, 0, -12 + by, ph, mv, 4.2, 7);
    ell(col, -5, -21 + by, 12, 14, -0.15);         // shell
    ell(col, 3, -20 + by, 7, 9);                   // chest
    ell(col, 9, -30 + by, 5, 4.5);                 // head
    ctx.fillStyle = col;                            // horn
    ctx.beginPath(); ctx.moveTo(10, -33 + by); ctx.quadraticCurveTo(17, -36 + by, 18, -45 + by); ctx.quadraticCurveTo(14, -37 + by, 8, -34 + by); ctx.fill();
    const swing = strike ? 8 : -wind * 6;
    limb(col, 4, [4, -24 + by, 11 + swing * 0.4, -18 + by - wind * 6, 15 + swing, -21 + by - wind * 10]);
    ell(col, 15 + swing, -21 + by - wind * 10, 3, 3);
  }, base, rim);
  // glowing seams in the shell
  ctx.strokeStyle = 'rgba(255,120,50,0.55)'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(-14, -26 + by); ctx.quadraticCurveTo(-6, -36 + by, 2, -32 + by); ctx.stroke();
  eye(11, -31 + by, RGB.orange, 2.6);
}
function drawSpitter(base, rim, ph, mv, wind, strike, e) {
  const by = mv ? Math.abs(Math.sin(ph * 0.8)) * -2 : 0;
  const charging = e.state === 'charge';
  sil(col => {
    // big folded hind leg
    limb(col, 2.6, [-6, -14 + by, -14, -22 + by, -9, -2, -13, 0]);
    limb(col, 1.8, [1, -14 + by, 5, -6, 4, 0]);
    ell(col, -4, -17 + by, 9, 4.8, -0.35);          // body
    ell(col, 4, -22 + by, 4.5, 5);                  // thorax
    ell(col, 8, -27 + by, 4.2, 4.6, 0.3);           // head
    limb(col, 0.8, [8, -31 + by, 6, -40 + by, -4, -46 + by]);
    limb(col, 1.6, [5, -21 + by, 10, -17 + by, 12, -19 + by]);
  }, base, rim);
  if (charging) glow(10, -20 + by, 6 + (1 - e.wt / 0.75) * 9, RGB.ichor, 0.9);
  eye(9.5, -28 + by, RGB.ichor, 2.6);
}
function drawHornet(base, rim, ph, e) {
  const by = Math.sin(e.t * 9) * 1.2;
  const curl = e.state === 'charge' ? 1 - e.wt / ETYPES.hornet.wind : 0;
  // wings
  const fl = Math.sin(e.t * 60);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(255,220,180,0.22)';
  ctx.beginPath(); ctx.ellipse(-3, -20 + by, 9, 3.2 + fl * 2.2, -0.5 + fl * 0.4, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1, -21 + by, 8, 2.6 - fl * 1.8, -0.8 - fl * 0.4, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  sil(col => {
    ell(col, 2, -12 + by, 5, 4.2);                    // thorax
    ell(col, 9, -14 + by, 3.8, 3.6);                   // head
    ctx.save(); ctx.translate(-2, -11 + by); ctx.rotate(0.5 + curl * 1.1);
    ell(col, -7, 0, 8.5, 4.6);                         // abdomen
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-15, -1.5); ctx.lineTo(-20, 0); ctx.lineTo(-15, 1.5); ctx.fill();
    ctx.restore();
    limb(col, 1, [2, -9 + by, 1, -3 + by, 3, 0 + by]);
    limb(col, 1, [4, -9 + by, 5, -4 + by, 7, -2 + by]);
    limb(col, 0.8, [10, -17 + by, 12, -22 + by, 16, -23 + by]);
  }, base, rim);
  // bioluminescent stripes
  ctx.save(); ctx.translate(-2, -11 + by); ctx.rotate(0.5 + curl * 1.1);
  ctx.fillStyle = 'rgba(255,170,40,0.75)';
  for (let k = 0; k < 3; k++) ctx.fillRect(-5 - k * 3.4, -3.4 + Math.abs(k - 1) * 0.4, 1.2, 6.8 - Math.abs(k - 1) * 0.8);
  ctx.restore();
  if (curl > 0) glow(-12 + curl * 8, -2 + by + curl * 6, 4 + curl * 7, RGB.magenta, 0.9);
  eye(10.5, -15 + by, RGB.magenta, 2.6);
}

// ============================================================ HUD + overlays
function txt(s, x, y, size, col, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px Orbitron, "Exo 2", monospace`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = col; ctx.fillText(s, x, y);
}
function txtGlow(s, x, y, size, col, glowCol, align = 'center', weight = 900) {
  ctx.save();
  ctx.shadowColor = glowCol; ctx.shadowBlur = size * 0.6 * pixel;
  txt(s, x, y, size, col, align, weight);
  ctx.restore();
}
function button(label, x, y, w, h, fn, style = {}) {
  uiButtons.push({ x, y, w, h, fn });
  ctx.fillStyle = style.bg || 'rgba(10,6,16,0.75)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = style.border || 'rgba(120,240,255,0.8)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  txt(label, x + w / 2, y + h / 2 + 0.5, style.size || 11, style.col || '#e8fbff');
}
function iconButton(kind, x, y, fn) {
  uiButtons.push({ x: x - 16, y: y - 16, w: 32, h: 32, fn });
  ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.fillStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(x, y, 11, 0, TAU); ctx.stroke();
  if (kind === 'pause') { ctx.fillRect(x - 4, y - 5, 2.6, 10); ctx.fillRect(x + 1.4, y - 5, 2.6, 10); }
  else {
    ctx.beginPath(); ctx.moveTo(x - 6, y - 2.5); ctx.lineTo(x - 3, y - 2.5); ctx.lineTo(x + 1, y - 6); ctx.lineTo(x + 1, y + 6); ctx.lineTo(x - 3, y + 2.5); ctx.lineTo(x - 6, y + 2.5); ctx.fill();
    if (muted) { ctx.beginPath(); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x + 7, y + 3); ctx.moveTo(x + 7, y - 3); ctx.lineTo(x + 3, y + 3); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(x + 1, y, 5, -0.8, 0.8); ctx.stroke(); }
  }
}
function drawHUD() {
  const gr = ctx.createLinearGradient(0, 0, 0, 58);
  gr.addColorStop(0, 'rgba(6,3,10,0.85)'); gr.addColorStop(1, 'rgba(6,3,10,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, 58);
  // health
  const hx = 12, hy = 14, hw = 136, hh = 11;
  txt('VEIL', hx, hy - 5, 7, 'rgba(255,230,200,0.75)', 'left', 700);
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(hx, hy, hw, hh);
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(hx, hy, hw * (P.ghost / P.maxhp), hh);
  const low = P.hp < 30;
  const hg = ctx.createLinearGradient(hx, 0, hx + hw, 0);
  if (low) { const p = 0.6 + Math.sin(time * 10) * 0.4; hg.addColorStop(0, `rgba(255,60,60,${p})`); hg.addColorStop(1, `rgba(255,140,60,${p})`); }
  else { hg.addColorStop(0, '#3dff9a'); hg.addColorStop(1, '#7ef0ff'); }
  ctx.fillStyle = hg; ctx.fillRect(hx, hy, hw * (P.hp / P.maxhp), hh);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  for (let i = 1; i < 10; i++) ctx.fillRect(hx + hw * i / 10, hy, 1, hh);
  ctx.strokeStyle = 'rgba(255,230,200,0.7)'; ctx.lineWidth = 1; ctx.strokeRect(hx - 0.5, hy - 0.5, hw + 1, hh + 1);
  if (P.super > 0) {
    ctx.fillStyle = '#ffd36a'; ctx.fillRect(hx, hy + hh + 3, hw * (P.super / 9), 3);
    txt('SUPER', hx + hw + 4, hy + hh + 5, 6, '#ffd36a', 'left');
  }
  if (P.weapon) {
    const c = P.weapon.type === 'laser' ? '#ff8cf0' : '#ffa64a';
    ctx.fillStyle = c; ctx.fillRect(hx, hy + hh + 8, hw * (P.weapon.t / 14), 3);
    txt(P.weapon.type === 'laser' ? 'LASER' : 'FLAME', hx + hw + 4, hy + hh + 10, 6, c, 'left');
  }
  // score
  txt('SCORE', 268, 9, 7, 'rgba(255,230,200,0.75)', 'right');
  txtGlow(String(score).padStart(7, '0'), 268, 22, 14, '#fff4dc', 'rgba(255,170,80,0.8)', 'right', 700);
  iconButton('sound', 296, 20, () => setMuted(!muted));
  iconButton('pause', 334, 20, () => togglePause());
  // level / floor line
  const arrow = Lv.up ? '▲' : '▼';
  const fl = P.climb ? (P.ladder.lower + 1) : P.floor + 1;
  txt(`LV ${levelNum}  ${arrow} ${Lv.up ? 'ASCEND' : 'DESCEND'}  FLOOR ${fl}/${Lv.floors}`, 12, 46, 7.5, 'rgba(255,230,200,0.85)', 'left', 500);
  if (chain >= 3) {
    const mult = Math.min(5, 1 + Math.floor(chain / 3));
    txtGlow(`x${mult} COMBO`, VW - 12, 46, 10, '#ffe08a', 'rgba(255,140,40,0.9)', 'right', 900);
  }
  // goal pointer when off screen
  const gx = Lv.goal.x - cam.x, gy = floorY(Lv.goal.floor) - 30 - cam.y;
  if (gy < 50 || gy > VH - 10 || gx < 0 || gx > VW) {
    const px = clamp(gx, 20, VW - 20), py = clamp(gy, 64, VH - 24);
    const a = Math.atan2(gy - py, gx - px);
    ctx.save(); ctx.translate(px, py); ctx.rotate(a);
    ctx.fillStyle = Lv.up ? 'rgba(140,245,255,0.85)' : 'rgba(255,184,74,0.85)';
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-5, -6); ctx.lineTo(-2, 0); ctx.lineTo(-5, 6); ctx.fill();
    ctx.restore();
  }
}
function drawStick() {
  if (!Input.active || !Input.moved || state !== 'play') return;
  ctx.strokeStyle = 'rgba(255,240,210,0.3)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(Input.ox, Input.oy, 44, 0, TAU); ctx.stroke();
  const dx = Input.x - Input.ox, dy = Input.y - Input.oy, d = Math.min(44, Math.hypot(dx, dy));
  const a = Math.atan2(dy, dx);
  ctx.fillStyle = 'rgba(255,240,210,0.28)';
  ctx.beginPath(); ctx.arc(Input.ox + Math.cos(a) * d, Input.oy + Math.sin(a) * d, 16, 0, TAU); ctx.fill();
}
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(8,4,14,0.82)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,180,100,0.7)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.strokeStyle = 'rgba(120,240,255,0.5)'; ctx.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);
}

// ---- logo
function drawLogo(cx, cy, s = 1, t = time) {
  ctx.save();
  ctx.translate(cx, cy);
  const glitch = (Math.sin(t * 1.7) > 0.96) ? rand(-3, 3) : 0;
  ctx.font = `900 ${46 * s}px Orbitron, monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // chromatic split
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(255,40,90,0.55)'; ctx.fillText('HIVEFALL', -1.6 + glitch, 0);
  ctx.fillStyle = 'rgba(40,220,255,0.55)'; ctx.fillText('HIVEFALL', 1.6 - glitch, 0);
  ctx.globalCompositeOperation = 'source-over';
  const gr = ctx.createLinearGradient(0, -22 * s, 0, 22 * s);
  gr.addColorStop(0, '#fff6d6'); gr.addColorStop(0.45, '#ffc861'); gr.addColorStop(0.55, '#ff8a3c'); gr.addColorStop(1, '#b63e3e');
  ctx.shadowColor = 'rgba(255,130,50,0.8)'; ctx.shadowBlur = 18 * pixel * s;
  ctx.fillStyle = gr; ctx.fillText('HIVEFALL', 0, 0);
  ctx.shadowBlur = 0;
  ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(30,8,20,0.6)'; ctx.strokeText('HIVEFALL', 0, 0);
  // horizontal cut lines through the logo
  ctx.fillStyle = 'rgba(20,8,24,0.55)';
  for (let i = 0; i < 4; i++) ctx.fillRect(-140 * s, 4 * s + i * 4.5 * s, 280 * s, 1 * s);
  // glitch slice
  if (glitch) { ctx.fillStyle = 'rgba(140,245,255,0.5)'; ctx.fillRect(-120 * s, rand(-18, 18) * s, 240 * s, 2); }
  ctx.restore();
}

// ---- coin slot + quarter
function coinSlotRect() { return { x: VW / 2 - 62, y: VH - 178, w: 124, h: 92 }; }
function drawCoinDoor(label = true) {
  const r = coinSlotRect();
  uiButtons.push({ x: r.x - 10, y: r.y - 30, w: r.w + 20, h: r.h + 40, fn: () => insertCoin(state) });
  // plate
  const gr = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  gr.addColorStop(0, '#3a3440'); gr.addColorStop(0.5, '#1d1a22'); gr.addColorStop(1, '#2b2630');
  ctx.fillStyle = gr; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = 'rgba(255,200,140,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  ctx.fillStyle = '#58505e';
  for (const [bx, by] of [[6, 6], [r.w - 6, 6], [6, r.h - 6], [r.w - 6, r.h - 6]]) { ctx.beginPath(); ctx.arc(r.x + bx, r.y + by, 2, 0, TAU); ctx.fill(); }
  // lit insert with slot
  const ix = VW / 2 - 18, iy = r.y + 14, iw = 36, ih = 50;
  const lit = 0.65 + Math.sin(time * 5) * 0.35;
  ctx.fillStyle = `rgba(255,60,40,${0.25 + lit * 0.5})`;
  ctx.fillRect(ix, iy, iw, ih);
  glow(VW / 2, iy + ih / 2, 46, RGB.red, 0.35 + lit * 0.3);
  ctx.strokeStyle = '#0c0a0e'; ctx.lineWidth = 2; ctx.strokeRect(ix, iy, iw, ih);
  ctx.fillStyle = '#050305';
  ctx.fillRect(VW / 2 - 2.5, iy + 9, 5, 30);   // the slit
  ctx.fillStyle = 'rgba(255,220,200,0.9)';
  ctx.font = '700 7px Orbitron, monospace'; ctx.textAlign = 'center';
  ctx.fillText('25¢', VW / 2, iy + ih - 4);
  if (label) {
    const on = Math.floor(time * 2.2) % 2 === 0;
    txtGlow(credits > 0 ? 'INSERT MORE' : 'INSERT COIN', VW / 2, r.y + r.h - 12, 10, on ? '#ffe7c2' : 'rgba(255,231,194,0.35)', 'rgba(255,90,60,0.9)', 'center', 900);
  }
  // the coin itself
  if (coinAnim) drawCoin(VW / 2, iy + 9);
}
function updCoin(dt) {
  const c = coinAnim;
  c.t += dt;
  if (!c.clinked && c.t > 0.62) { c.clinked = true; SFX.coin(); }
  if (!c.bonged && c.t > 1.45) {
    c.bonged = true; SFX.bong(); credits = Math.min(9, credits + 1); flash = 0.12;
  }
  if (c.t > 1.9) coinAnim = null;
}
function drawCoin(slotX, slotTop) {
  const c = coinAnim, t = c.t;
  let x, y, sx, sc, rot;
  if (t < 0.38) { // flies up from the thumb, face-on, spinning a little
    const k = easeOut(t / 0.38);
    x = lerp(slotX + 70, slotX, k); y = lerp(VH + 30, slotTop - 34, k);
    sc = lerp(1.6, 1, k); sx = 1; rot = lerp(-0.8, 0, k);
  } else if (t < 0.55) { // turns edge-on above the slit
    const k = (t - 0.38) / 0.17;
    x = slotX; y = slotTop - 34; sc = 1; sx = Math.max(0.16, Math.cos(k * Math.PI / 2)); rot = 0;
  } else if (t < 0.8) { // drops into the slit
    const k = easeOut((t - 0.55) / 0.25);
    x = slotX; y = lerp(slotTop - 34, slotTop + 26, k); sc = 1; sx = 0.16; rot = 0;
  } else return;
  ctx.save();
  if (t >= 0.55) { ctx.beginPath(); ctx.rect(0, 0, VW, slotTop + 2); ctx.clip(); }
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sx * sc, sc);
  const R = 15;
  const gr = ctx.createLinearGradient(-R, -R, R, R);
  gr.addColorStop(0, '#fbfbff'); gr.addColorStop(0.45, '#b9bcc8'); gr.addColorStop(1, '#6d7080');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#5b5e6c'; ctx.lineWidth = 1;
  for (let i = 0; i < 48; i++) { const a = i / 48 * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a) * (R - 1.6), Math.sin(a) * (R - 1.6)); ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(80,80,95,0.8)'; ctx.beginPath(); ctx.arc(0, 0, R - 3.5, 0, TAU); ctx.stroke();
  if (sx > 0.4) {
    ctx.fillStyle = '#6a6d7c';
    ctx.font = '900 11px Orbitron, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('25', 0, 1);
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.32; ctx.fillRect(Math.cos(a) * (R - 6) - 0.6, Math.sin(a) * (R - 6) - 0.6, 1.2, 1.2); }
  }
  glow(-5, -6, 8, RGB.white, 0.5);
  ctx.restore();
}

// ---- screens
function drawBoot() {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VW, VH);
  const t = stateT;
  // CRT warm-up line
  const k = Math.min(1, t / 0.6);
  ctx.fillStyle = `rgba(160,250,255,${0.15 + 0.2 * Math.sin(t * 3)})`;
  ctx.fillRect(VW / 2 - VW * k / 2, VH / 2 - 0.5, VW * k, 1);
  if (t > 0.5) {
    const a = Math.min(1, (t - 0.5) / 0.6);
    ctx.globalAlpha = a;
    const jitter = Math.random() < 0.08 ? rand(-4, 4) : 0;
    ctx.save(); ctx.translate(VW / 2 + jitter, VH * 0.4);
    ctx.font = '900 92px Orbitron, Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,50,90,0.6)'; ctx.fillText('‽', -2, 0);
    ctx.fillStyle = 'rgba(60,230,255,0.9)'; ctx.fillText('‽', 1.5, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    txt('INTERROBANG ARCADE', VW / 2, VH * 0.4 + 70, 12, '#bff6ff', 'center', 700);
    txt('presents', VW / 2, VH * 0.4 + 90, 9, 'rgba(200,240,255,0.6)', 'center', 500);
    if (t > 1.4 && Math.floor(t * 2) % 2 === 0) txt('TAP TO POWER ON', VW / 2, VH * 0.78, 11, '#ffe7c2', 'center', 700);
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(BG.overlay.c, 0, 0, VW, VH);
}
let titleHero = { cloak: 0 };
function drawTitle() {
  const nx = 0.5 + Math.sin(time * 0.15) * 0.5, ny = 0.6 + Math.sin(time * 0.11) * 0.3;
  drawBackground(nx, ny, time);
  // a single girder with the hero standing watch and a swarm climbing below
  const gy = VH * 0.58;
  ctx.fillStyle = '#140d16'; ctx.fillRect(0, gy, VW, 5);
  ctx.fillStyle = '#0d0910'; ctx.fillRect(0, gy + 5, VW, 10);
  ctx.strokeStyle = '#2b1f2e'; ctx.lineWidth = 1.4; ctx.beginPath();
  for (let x = 0; x < VW; x += 18) { ctx.moveTo(x, gy + 5); ctx.lineTo(x + 9, gy + 14); ctx.lineTo(x + 18, gy + 5); }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,176,100,0.85)'; ctx.fillRect(0, gy, VW, 1);
  ctx.fillStyle = '#0d0910'; ctx.fillRect(0, gy + 15, VW, VH);
  // hero, big, cloak in the wind
  ctx.save();
  ctx.translate(VW * 0.72, gy); ctx.scale(-2.1, 2.1);
  const wind = 1.2, flut = Math.sin(time * 6) * 2.5;
  const body = col => {
    limb(col, 3, [-1, -14, -4, -7, -6, 0]);
    limb(col, 3, [1, -14, 3, -7, 3, 0]);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-4, -28); ctx.quadraticCurveTo(6, -30, 6.5, -20); ctx.lineTo(5, -10); ctx.lineTo(2, -11); ctx.lineTo(-2, -8);
    ctx.lineTo(-6 - wind * 6, -6 + flut); ctx.lineTo(-9 - wind * 10, -11 - wind * 3 + flut * 1.5); ctx.lineTo(-11 - wind * 13, -9 - wind * 6 - flut);
    ctx.quadraticCurveTo(-9 - wind * 4, -20, -4, -28); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-5, -27); ctx.quadraticCurveTo(-8, -36, -9, -41); ctx.quadraticCurveTo(2, -40, 6.5, -34); ctx.quadraticCurveTo(8, -30, 6, -27); ctx.closePath(); ctx.fill();
    limb(col, 2.6, [1, -25, 6, -21]);
  };
  sil(body, '#0a0912', RIM, 0.5, -0.5);
  ctx.fillStyle = '#020104'; ctx.beginPath(); ctx.ellipse(4.5, -31, 2.3, 3, 0.2, 0, TAU); ctx.fill();
  glow(5.2, -31.5, 3.5, RGB.cyan, 1);
  ctx.translate(6, -21); ctx.rotate(0.9);
  ctx.fillStyle = '#120f1c'; ctx.beginPath(); ctx.moveTo(1.5, -1.6); ctx.quadraticCurveTo(16, -3.5, 27, -9.5); ctx.quadraticCurveTo(18, 0.5, 1.5, 1.6); ctx.fill();
  ctx.strokeStyle = 'rgba(140,245,255,0.9)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(2, 1.4); ctx.quadraticCurveTo(18, 0.5, 27, -9.5); ctx.stroke();
  ctx.restore();
  glow(VW * 0.72 - 6 * 2.1 - 20, gy - 40, 20, RGB.cyan, 0.25);
  // creeping eyes in the dark below the girder
  for (let i = 0; i < 9; i++) {
    const ex = (i * 47 + time * (8 + i % 3 * 4)) % (VW + 40) - 20, ey = gy + 40 + (i * 29) % 120;
    if (Math.sin(time * 1.3 + i * 2) > -0.3) { const rgb = [RGB.red, RGB.green, RGB.magenta, RGB.orange][i % 4]; glow(ex, ey, 4, rgb, 0.8); glow(ex + 5, ey, 4, rgb, 0.8); }
  }
  // logo + tagline
  drawLogo(VW / 2, VH * 0.17 + Math.sin(time * 1.2) * 2);
  txt('SHROUD OF THE SPIRES', VW / 2, VH * 0.17 + 34, 9.5, '#ffe7c2', 'center', 700);
  txt(`HI-SCORE  ${String(hiscore).padStart(7, '0')}`, VW / 2, VH * 0.17 + 54, 9, 'rgba(160,245,255,0.9)', 'center', 500);
  // attract-mode story crawl
  const story = [
    'AURUM CITY, 2189.',
    'THE CHITIN SWARM HAS RISEN FROM THE UNDERCITY',
    'AND SEIZED THE IRON SKELETON OF THE NEW SPIRES.',
    'ONLY VEIL, LAST BLADE OF THE SHROUD ORDER, REMAINS.',
    'CLIMB TO LIGHT THE BEACONS. DESCEND TO CUT THE HIVE.',
    'DRAG TO MOVE  ·  TAP TO SLASH  ·  FLICK TO AIM',
    'UP TWICE TO LEAP A GIRDER  ·  DOWN TWICE TO DROP',
  ];
  const idx = Math.floor(time / 3.2) % story.length;
  const ka = Math.min(1, (time % 3.2) / 0.4, (3.2 - time % 3.2) / 0.4);
  ctx.globalAlpha = ka;
  txt(story[idx], VW / 2, VH * 0.17 + 78, 7.2, 'rgba(255,240,220,0.95)', 'center', 500);
  ctx.globalAlpha = 1;
  // coin door
  drawCoinDoor(!coinAnim);
  // credits + start
  txt(`CREDIT ${credits}`, VW - 12, VH - 14, 9, credits > 0 ? '#9dffb0' : 'rgba(255,230,200,0.6)', 'right', 700);
  txt('© INTERROBANG ARCADE', 12, VH - 14, 7, 'rgba(255,230,200,0.5)', 'left', 500);
  if (credits > 0 && !coinAnim) {
    const pulse = 0.75 + Math.sin(time * 6) * 0.25;
    ctx.globalAlpha = pulse;
    button('PRESS START', VW / 2 - 72, VH - 72, 144, 34, pressStart, { bg: 'rgba(20,60,40,0.85)', border: '#9dffb0', col: '#e9fff0', size: 13 });
    ctx.globalAlpha = 1;
  }
  iconButton('sound', VW - 22, 22, () => setMuted(!muted));
  ctx.drawImage(BG.overlay.c, 0, 0, VW, VH);
  if (flash > 0) { ctx.fillStyle = `rgba(255,240,210,${flash})`; ctx.fillRect(0, 0, VW, VH); }
}
function drawWorld() {
  const nx = Lv.W > VW ? cam.x / (Lv.W - VW) : 0.5;
  const span = Math.max(1, Lv.worldH - VH - (Lv.top - 170));
  const ny = clamp((cam.y - (Lv.top - 170)) / span, 0, 1);
  drawBackground(nx, ny, time);
  ctx.save();
  const sx = shake > 0 ? rand(-shake, shake) * 0.5 : 0, sy = shake > 0 ? rand(-shake, shake) * 0.5 : 0;
  ctx.translate(-Math.round(cam.x * 2) / 2 + sx, -Math.round(cam.y * 2) / 2 + sy);
  drawGirders();
  drawLadders();
  drawGoal();
  drawPickups();
  for (const e of enemies) drawEnemy(e);
  drawPlayer();
  drawSwing();
  drawBullets();
  drawWeapons();
  drawParts();
  for (const p of popups) {
    ctx.globalAlpha = 1 - p.t / p.life;
    txtGlow(p.text, p.x, p.y, p.size, p.col, 'rgba(255,120,40,0.9)', 'center', 900);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // warm haze rising from the undercity
  const hz = ctx.createLinearGradient(0, VH * 0.75, 0, VH);
  hz.addColorStop(0, 'rgba(255,120,70,0)'); hz.addColorStop(1, 'rgba(255,110,70,0.18)');
  ctx.fillStyle = hz; ctx.fillRect(0, VH * 0.75, VW, VH * 0.25);
  // screen-wide speed lines for heavy swings
  if (speedLines > 0 && P) {
    const k = speedLines / 0.16;
    const px = P.x - cam.x, py = P.y - 18 - cam.y;
    ctx.strokeStyle = `rgba(255,245,225,${0.35 * k})`; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const a = i / 28 * TAU + time * 3;
      const r0 = 120 + (i % 3) * 25, r1 = 420;
      ctx.moveTo(px + Math.cos(a) * r0, py + Math.sin(a) * r0);
      ctx.lineTo(px + Math.cos(a) * r1, py + Math.sin(a) * r1);
    }
    ctx.stroke();
  }
  ctx.drawImage(BG.overlay.c, 0, 0, VW, VH);
  if (hurtFlash > 0) {
    const gr = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.25, VW / 2, VH / 2, VH * 0.7);
    gr.addColorStop(0, 'rgba(255,0,30,0)'); gr.addColorStop(1, `rgba(255,0,30,${hurtFlash * 1.2})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
  }
  if (P && P.hp < 30 && !P.dead) {
    const gr = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.75);
    gr.addColorStop(0, 'rgba(255,0,30,0)'); gr.addColorStop(1, `rgba(255,0,30,${0.18 + Math.sin(time * 8) * 0.08})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
  }
  if (flash > 0) { ctx.fillStyle = `rgba(255,240,200,${flash})`; ctx.fillRect(0, 0, VW, VH); }
}
function drawIntro() {
  const t = stateT, a = Math.min(1, t / 0.3, introT / 0.3);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(6,3,10,0.55)'; ctx.fillRect(0, VH * 0.36, VW, 110);
  ctx.fillStyle = 'rgba(255,176,100,0.8)'; ctx.fillRect(0, VH * 0.36, VW, 1); ctx.fillRect(0, VH * 0.36 + 110, VW, 1);
  const slide = (1 - easeOut(Math.min(1, t / 0.4))) * 80;
  txtGlow(`LEVEL ${levelNum}`, VW / 2 - slide, VH * 0.36 + 34, 30, '#fff4dc', 'rgba(255,140,50,0.9)');
  txt(Lv.up ? '▲  ASCEND  ·  LIGHT THE BEACON' : '▼  DESCEND  ·  CUT THE HIVE CORE', VW / 2 + slide, VH * 0.36 + 70, 10, Lv.up ? '#a6f7ff' : '#ffc46a', 'center', 700);
  txt(`${Lv.floors} FLOORS OF GIRDER`, VW / 2, VH * 0.36 + 90, 8, 'rgba(255,230,200,0.75)', 'center', 500);
  ctx.globalAlpha = 1;
}
function drawTutorial() {
  if (!showTutorial || state !== 'play') return;
  const a = Math.min(1, tutorialT / 0.5);
  ctx.globalAlpha = a;
  panel(VW / 2 - 140, 58, 280, 115);
  const rows = [
    ['DRAG', 'run  ·  up: climb ladder or jump  ·  down: crouch'],
    ['UP ×2', 'leap to the girder above  ·  DOWN ×2: drop below'],
    ['TAP', 'slash the nearest bug (it picks the swing)'],
    ['FLICK', 'aimed slash: ← → lunge  ↑ rising  ↓ low sweep'],
    ['GRAB', 'pink LASER and orange FLAME pickups fire on tap'],
  ];
  rows.forEach((r, i) => {
    txt(r[0], VW / 2 - 128, 76 + i * 19, 8.5, '#ffd27a', 'left', 900);
    txt(r[1], VW / 2 - 84, 76 + i * 19, 7, 'rgba(255,245,230,0.92)', 'left', 500);
  });
  ctx.globalAlpha = 1;
}
function drawClear() {
  const t = stateT;
  if (t < 0.6) return;
  const a = Math.min(1, (t - 0.6) / 0.4);
  ctx.globalAlpha = a;
  panel(VW / 2 - 130, VH * 0.28, 260, 230);
  txtGlow(Lv.up ? 'BEACON LIT' : 'HIVE CORE CUT', VW / 2, VH * 0.28 + 34, 21, '#fff4dc', Lv.up ? 'rgba(80,220,255,0.9)' : 'rgba(255,160,40,0.9)');
  const rows = [['LEVEL BONUS', tally.level], ['HEALTH BONUS', tally.health], ['TIME BONUS', tally.time]];
  rows.forEach((r, i) => {
    if (t < 1 + i * 0.25) return;
    txt(r[0], VW / 2 - 104, VH * 0.28 + 78 + i * 24, 9, 'rgba(255,230,200,0.85)', 'left', 500);
    txt(String(r[1]), VW / 2 + 104, VH * 0.28 + 78 + i * 24, 11, '#fff4dc', 'right', 700);
  });
  if (t > 1.8) {
    txt('SCORE', VW / 2 - 104, VH * 0.28 + 158, 10, '#ffd27a', 'left', 900);
    txt(String(score).padStart(7, '0'), VW / 2 + 104, VH * 0.28 + 158, 13, '#ffd27a', 'right', 900);
    button('NEXT LEVEL ▸', VW / 2 - 70, VH * 0.28 + 182, 140, 32, () => startLevel(levelNum + 1));
  }
  ctx.globalAlpha = 1;
}
function drawGameOver() {
  const a = Math.min(1, stateT / 0.5);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(6,0,6,0.55)'; ctx.fillRect(0, 0, VW, VH);
  txtGlow('GAME OVER', VW / 2, VH * 0.25, 30, '#ffdcd0', 'rgba(255,40,60,0.9)');
  txt(`SCORE ${String(score).padStart(7, '0')}`, VW / 2, VH * 0.25 + 34, 11, '#fff4dc', 'center', 700);
  if (score >= hiscore && score > 0) txt('NEW HI-SCORE!', VW / 2, VH * 0.25 + 52, 10, '#9dffb0', 'center', 900);
  txtGlow('CONTINUE?', VW / 2, VH * 0.43, 18, '#fff4dc', 'rgba(255,140,50,0.9)');
  txtGlow(String(Math.max(0, Math.ceil(continueT))), VW / 2, VH * 0.43 + 46, 48, '#ffd27a', 'rgba(255,120,40,0.9)');
  if (credits > 0) {
    button(`CONTINUE  (CREDIT ${credits})`, VW / 2 - 90, VH * 0.43 + 86, 180, 34, tryContinue, { bg: 'rgba(20,60,40,0.85)', border: '#9dffb0', col: '#e9fff0' });
  }
  drawCoinDoor(credits === 0 && !coinAnim);
  ctx.globalAlpha = 1;
}
function drawPause() {
  ctx.fillStyle = 'rgba(6,3,10,0.6)'; ctx.fillRect(0, 0, VW, VH);
  txtGlow('PAUSED', VW / 2, VH * 0.38, 28, '#fff4dc', 'rgba(80,220,255,0.9)');
  txt('tap to resume', VW / 2, VH * 0.38 + 30, 10, 'rgba(255,230,200,0.8)', 'center', 500);
  button('QUIT TO TITLE', VW / 2 - 70, VH * 0.38 + 70, 140, 30, () => { saveHi(); setState('title'); musicPlay('title'); P = null; });
}

// ============================================================ main loop
function render() {
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  uiButtons = [];
  if (state === 'boot') { drawBoot(); return; }
  if (state === 'title') { drawTitle(); return; }
  drawWorld();
  if (state === 'intro') drawIntro();
  if (state === 'play' || state === 'pause' || state === 'intro' || state === 'clear') drawHUD();
  if (state === 'play') { drawTutorial(); drawStick(); }
  if (state === 'clear') drawClear();
  if (state === 'gameover') drawGameOver();
  if (state === 'pause') drawPause();
}
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  DT_LAST = dt;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
window.addEventListener('resize', resize);
resize();
if (document.fonts && document.fonts.load) document.fonts.load('900 20px Orbitron').catch(() => {});
requestAnimationFrame(frame);
// debug/testing hook
window.__hivefall = { get state() { return state; }, get cam() { return cam; }, get Lv() { return Lv; }, get pixel() { return pixel; }, get P() { return P; }, get enemies() { return enemies; }, startGame, insertCoin, get credits() { return credits; } };
})();
