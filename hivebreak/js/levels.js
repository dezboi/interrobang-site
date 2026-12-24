// The 234 levels: a letter (environment rules) and a number (scale).
export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function letterRules(letter) {
  const i = Math.max(0, LETTERS.indexOf(letter));
  const darters = i >= 4;            // E and up
  const brutes = i >= 9;             // J and up
  const rivals = i >= 22 ? 3 : i >= 17 ? 2 : i >= 12 ? 1 : 0; // M, R, W
  const accuracy = 0.15 + 0.8 * (i / 25);
  // From G the walls take turns: bouncing diagonals, then electrified.
  const bounce = i < 6 ? true : i % 3 !== 2;
  const zapWalls = i >= 7 && i % 2 === 1;          // H, J, L, ... Z
  const armoredHives = i >= 3 && i % 4 !== 0;      // hives shrug off enemy fire
  return { letter: LETTERS[i], darters, brutes, rivals, accuracy, bounce, zapWalls, armoredHives };
}

const MAX_SWARM = [10, 20, 30, 40, 60, 80, 100, 125, 150];
const HIVES      = [3, 3, 4, 4, 5, 5, 6, 8, 10];
const LIVES      = [5, 5, 5, 4, 4, 4, 3, 3, 2];

export function numberRules(n) {
  const i = Math.min(8, Math.max(0, n - 1));
  return { number: i + 1, maxSwarm: MAX_SWARM[i], hives: HIVES[i], lives: LIVES[i] };
}

export function makeLevel(letter, number, overrides = {}) {
  return { ...letterRules(letter), ...numberRules(number), ...overrides };
}
