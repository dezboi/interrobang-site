# LOWPASS

A three.js flight for phones held upright and for computers: you fly low and fast along a winding valley through endless mountains, and everything you see is made of glowing particles. It isn't a game: there's nothing to hit or score, just the flight. Drag to look around.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`). There are no image, model or sound files, and no sound.

## Controls
| Touch / mouse | Keys | Action |
|---|---|---|
| Drag | Arrows | Look around, all the way round and up and down. The view stays where you leave it |
| Double-tap / double-click | R | Look ahead again |
| Scroll wheel | W / S (or + / −) | Faster / slower |
| ❚❚ button | P / Space / Esc | Pause |
| | H | Hide the title and buttons |

The flight follows the valley on its own: it turns and banks with the bends and rises over the ground ahead. The readout under the title shows speed, height above the valley floor and distance flown.

## The mountains
Every visit makes a new range (a random seed), and it never ends. The ground is two square grids of points that stay centred under the camera: a coarse one out to the horizon and a fine one close by, where the coarse one would look sparse. The grids never change; a shader works out each point's place in the world and its height from ridged noise, nudges it a little off the grid so the rows don't show, and colours it by height: blue on the valley floor, cyan, then lilac and white on the peaks, with brighter contour lines every 10 units and a faint wave of light rolling out across the ground. The same noise runs in JavaScript so the camera can follow the ground. Stars sit in a dome overhead. On slower phones the resolution drops automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/lowpass/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
