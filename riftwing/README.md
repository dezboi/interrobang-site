# RIFTWING

A one-thumb 3D side-scroller for phones held upright. Fly a starfighter through an alien rift: over mountains, under stalactites and through caves. Shoot the flying saucers and bomb the missile silos before their missiles find you.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`) and Web Audio. Every model, the terrain and the sound are made in code: there are no image, model or sound files.

## Controls
| Touch | Keys | Action |
|---|---|---|
| Drag anywhere | Arrows / WASD | Fly. The ship follows your thumb's movement, so your thumb never covers it |
| Tap | Space / B / X | Drop a bomb |
| (automatic) | | Lasers fire on their own |
| Double-tap | E | Fire an EMP, if you're carrying one |
| | P / Esc, M, Enter | Pause, mute, start |

## Power-ups
About every 20 to 30 seconds a glowing power-up floats in. Fly through it to take it (100 points).
- **Shield** (cyan): 10 seconds of protection. Enemies that touch it blow up, and rock pushes you away instead of wrecking the ship. It blinks when it's about to run out.
- **Mega beam** (pink): for 8 seconds the guns become one thick, continuous beam that cuts through everything in its path until it meets rock.
- **EMP** (yellow): kept for later, up to 3 at a time. Double-tap to set it off: a shockwave spreads out from the ship in every direction and destroys every enemy it reaches. While you're carrying an EMP, a single tap drops its bomb a moment later, to tell it apart from a double-tap.

## Enemies and scoring
- **Flying saucers** (150): come at you in ones or in threes, some weaving and some hunting your height. Two laser hits. From sector 2 they fire pink orbs (10 to shoot one down).
- **Missile silos** (300): sit on flat pads in the valleys and launch homing missiles as you approach. One bomb, or three laser hits if you're low enough.
- **Missiles** (50): shoot or bomb them.
- Distance scores too, and each new sector (every 320 units) gives a bonus. The game speeds up and the caves narrow sector by sector.

Three ships. After a crash you get a few seconds of blinking invulnerability. Best score is kept in the browser.

## How the 3D works
The camera looks at the flight plane side-on, in perspective. Terrain is faceted, flat-shaded rock with depth; two background ranges sit further back, so they drift by more slowly, and a ringed planet and the stars barely move. The ship banks and pitches as it climbs and dives. A pool of point lights is handed out each frame to the brightest things (explosions, missile exhaust, laser bolts, the ship's engines), so the edges of the ship, saucers, debris and rock catch their light. On slower phones the game lowers its resolution automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/riftwing/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
