# BULWARK

A one-thumb 3D arcade shooter for phones held upright. Forty aliens, ten across and four deep, march from side to side and step lower every time they reach an edge, dropping bombs. Shoot them all down from your cannon at the bottom. Four shields give you cover, but they crumble under the bombs, and your own shots can't get through them either, so you have to come out into the open to fire.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`) and Web Audio. Every model, the scenery and the sound are made in code: there are no image, model or sound files.

## Controls
| Touch | Keys | Action |
|---|---|---|
| Drag anywhere | Arrows / A D | Move. The cannon follows your thumb's movement, so your thumb never covers it |
| Tap | Space / Up / W / X | Fire (hold the key to keep firing) |
| Second finger while dragging | | Fire without lifting the first |
| | P / Esc, M, Enter | Pause, mute, start |

Up to two shots can be in the air at once (more with power-ups).

## Power-ups
Now and then a hit alien drops a glowing power-up. It drifts down, passing through the shields, and lies on the ground blinking for a moment before it goes. Touch it with the cannon to take it. Only one falls at a time, at least 7 seconds apart (about one hit in eight drops one).
- **Triple shot** (cyan, three darts): for 12 seconds each shot is three bolts in a fan.
- **Rapid fire** (yellow, two chevrons): for 12 seconds the cannon fires faster and up to five shots can be in the air. With triple shot as well, that's fifteen.
- **Drone** (pink): a helper drone that flies just above the shields beside your cannon, keeping to the open side, and fires slow orbs that steer themselves toward the nearest alien. It stays until a bomb hits it or an alien reaches it, through lost cannons and new waves. Only one drone at a time.

Taking a timed power-up again starts its 12 seconds over. Losing a cannon ends the timed ones. The active power-ups are listed under the score.

## How a wave plays
- **The march.** The formation steps sideways together, to a two-note beat. When its outermost alien reaches an edge, the whole formation drops a step and turns back. The fewer aliens are left, the faster they march, so the last few rush. Clearing a whole column at one end gives them further to go before the next drop.
- **Bombs.** The bottom alien in a column drops bombs, often the one above you. A shot can hit a bomb head-on and destroy it.
- **Shields.** Four shields made of small blocks. Bombs knock chunks out of the top, and your shots knock chunks out from underneath. An alien that sinks into a shield crushes every block it touches. The shields regenerate after every wave.
- **Overrun.** If the aliens get down to the cannon's level, the game is over, however many cannons you have left.
- **Waves.** Clear all 40 to finish the wave. Each new wave starts a little lower, marches a little faster and drops more bombs.

## Scoring
Top row 30, second row 20, the bottom two rows 10. Shooting down a bomb is 5. Aliens the drone shoots score the same. Three cannons. After you're hit, the cannon comes back blinking for two seconds. Best score is kept in the browser.

## How the 3D works
Everything that plays sits on one flat plane, so it plays like a 2D game, but the models are 3D, flat-shaded and lit. The aliens lean into the march, dip on every step, turn to face where they're going and flick their legs or claws; when they drop at an edge they pitch forward. The cannon banks as it moves and kicks back when it fires. The camera never turns, but it slides a little with the cannon, and its view is shifted so the play field stays still on screen: only depth changes, so the mountain ranges drift past at different speeds and the models are seen from a slightly different angle. A pool of point lights goes to the brightest things each frame (explosions, shots, bombs), so the faces and edges of the aliens, the shield blocks and the flying debris catch their light. Behind it all: four faceted mountain ranges, each further back and paler, a faceted plain running to the horizon, a dusk glow, a moon and stars. On slower phones the game lowers its resolution automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/bulwark/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
