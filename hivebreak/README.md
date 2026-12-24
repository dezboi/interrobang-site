# Hivebreak

A single player 3D maze shooter in plain JavaScript and three.js (vendored in `lib/`), with no build step.

Run it from any static server, e.g. `python3 -m http.server` in this folder. `node test.mjs` checks the maze and game rules across all 234 levels.

- `js/levels.js` what each letter and number changes
- `js/maze.js` wrap-around maze generator
- `js/sim.js` game rules
- `js/models.js` the 3D creatures
- `js/render.js` three.js scene
- `js/main.js` menu, input, HUD and radar
