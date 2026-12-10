# OVERCLOCK

A one-thumb 3D arcade shooter for phones held upright. You play a person on foot. Each level is a room with an entrance, an exit and a few walls. The walls are live: touching one is death. The room is full of robots that plod toward you as soon as you arrive, and they don't look where they're going, so they fry themselves on the walls too. Destroy every robot, then take the exit. A clock counts down; if it runs out, dread music starts and the Master Robot materializes and comes for you, straight through the walls.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`) and Web Audio. Every model, the rooms and the sound are made in code: there are no image, model or sound files.

## Controls
| Touch | Keys | Action |
|---|---|---|
| Touch anywhere and push | Arrows / WASD | Walk. A stick appears under your thumb; push further to break into a run. Let go to stop |
| (automatic) | | Your blaster fires on its own, the way you face: the last way you pushed. It stops once the room is clear |
| Tap | Enter / Space | Start, play again |
| | P / Esc, M | Pause, mute |

## A room
- **You walk in** through the entrance at the bottom. An amber shutter closes behind you, and it's live like the walls.
- **The robots switch on** a moment later (their visors light red) and come for you. A robot that touches you destroys you. What else they do depends on their colour (below).
- **The clock** starts when the robots switch on: about 20 seconds in room 1, a little more in rooms with more robots (26 at most). It keeps running until you're out of the room, even after the room is clear, and ticks in the last five seconds.
- **The exit** at the top is sealed by a red barrier (deadly too) until every robot is gone. Then it opens, your blaster stops firing and green arrows show the way. The time left on the clock when you walk out is a bonus (10 points a second).
- **Too slow:** when the clock hits zero, a low droning dread and a heartbeat start, and after a few seconds the Master Robot materializes where you came in (or, if you're still near the entrance, at the far side of the room). It floats over the walls and through them, straight at you, a little faster the longer it's out. Shots can't hurt it. Its red glow lights up everything it passes. The clock can run out after the room is clear too, and then it still comes, so don't hang about.

Every room's layout is made fresh, with more robots and a little more speed as you go (5 robots in room 1, up to 13). Every layout is checked so there's always a way from the entrance to the exit.

## Robots
Every robot is a different colour for its type. New types join as the rooms go on, and the room where each first appears says so under its banner.
| Colour | From | What it does | Points |
|---|---|---|---|
| **Orange** | room 1 | Plods straight at you, swaying a little off line, and doesn't look where it's going: it fries itself on any wall in the way. | 50 |
| **Pink** (arm cannon) | room 3 | Plods like an orange one, into walls and all, but shoots back. When it can see you it stops to aim, raises its cannon with a rising whine and a pink glow, then fires a slow pink orb. Its next shot comes three or four seconds later (a little sooner in later rooms). Walls stop the orbs; an orb that touches you destroys you. | 75 |
| **Green** (sensor dome) | room 5 | Smart: finds its way around the walls to reach you and never touches one. Walks straight at you when nothing is in the way. | 100 |
| **Purple** (cannon and dome) | room 7 | Both: steers around the walls like a green one and shoots like a pink one. | 150 |

The mix shifts as you go. Room 3 has one pink robot, room 5 two pink and one green, room 7 three pink, two green and one purple. By room 13 there are three or four of each special type, and there are always at least three orange ones.

## Power-ups
They sit on the floor of the room: one per room, two from room 3. Walk into one to take it.
- **Time** (gold clock): 5 more seconds, but never more than the room's clock started with. If the Master Robot is already out, it sends it away and the clock restarts at 5.
- **Weapon** (cyan crystal): the next gun up. **Blaster** (one shot) → **Twin** (two side by side) → **Spread** (three in a fan) → **Storm** (four in a fan, fired twice as fast). Once you have Storm, rooms only hold time power-ups.

## Lives and scoring
Three lives. When you're killed, the room starts over (same layout, all its robots back, the clock reset) and your gun drops one step. Robots score by type (see above), whether you shot them or they walked into a wall. Best score is kept in the browser.

## How the 3D works
The camera looks down on the room from the south, tipped so the walls show their height, and drifts a little with you while the room stays put on screen, so the depth shifts. You play a person in a light armoured suit and a helmet with a cyan visor, holding a blaster out in front. They walk with swinging legs and a bob in the step, break into a run the further you push, lean into turns and lean forward as they speed up. The robots swing their arms and legs and bob as they plod. The walls are bevelled blocks of dark metal with a live strip along the top and a faint glow on the floor around them. A pool of point lights goes each frame to the brightest things (shots, sparks off the walls, explosions, the crackle along the live strips, the Master Robot), so the bevels, the robots' faces and the floor plates catch their light. On slower phones the game lowers its resolution automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/overclock/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
