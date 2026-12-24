// Small synthesised sound effects; nothing to download.
let ctx = null;
export const sound = { muted: false };

export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}

function tone(type, from, to, time, gain, delay = 0) {
  if (!ctx || sound.muted) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + time);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + time);
}

export function play(event) {
  switch (event.type) {
    case 'shot': if (event.owner === 'player') tone('square', 760, 220, 0.09, 0.04); break;
    case 'bounce': tone('sine', 1200, 900, 0.05, 0.03); break;
    case 'pop': tone('sawtooth', 320, 60, 0.16, 0.07); break;
    case 'thud': tone('triangle', 180, 80, 0.1, 0.09); break;
    case 'rivalHit': tone('square', 240, 50, 0.3, 0.08); break;
    case 'playerHit': tone('sawtooth', 440, 40, 0.6, 0.16); break;
    case 'hiveDown': tone('sawtooth', 200, 30, 0.7, 0.18); tone('square', 90, 40, 0.5, 0.12, 0.08); break;
    case 'won': [392, 494, 587, 784].forEach((f, i) => tone('square', f, f, 0.18, 0.07, i * 0.13)); break;
    case 'lost': [330, 262, 208, 131].forEach((f, i) => tone('triangle', f, f * 0.97, 0.3, 0.14, i * 0.22)); break;
  }
}
