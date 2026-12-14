# SWELL

A one-thumb 3D arcade game for phones, held upright or sideways. Hold a finger on the field to blow a bubble there. It swells for as long as you hold, and you can drag it about. Spike balls bounce around the field: if one touches a bubble you're still blowing, it pops. Let go and the bubble sets; from then on the spike balls bounce off it, and it floats up the screen. Bigger bubbles score more. Reach each level's target before your bubbles run out.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`) and Web Audio. Every model, the field and the sound are made in code: there are no image, model or sound files.

## Controls
| Touch / mouse | Keys | Action |
|---|---|---|
| Hold on the field | Arrows / WASD to aim, hold Space | Blow a bubble there |
| Drag while holding | Arrows / WASD while holding Space | Move the bubble as it grows |
| Let go | Let go of Space | Set the bubble |
| Tap | Enter / Space | Start, play again |
| | P / Esc, M | Pause, mute |

## Bubbles
- **Blowing:** a bubble starts small under your finger and swells. While you're holding it, a spike ball that touches it pops it, and that bubble is lost.
- **Walls don't stop it:** a bubble that reaches a wall, the edge of the field or a set bubble keeps swelling and slides away from it. It only stops growing when it's wedged in and can't swell any more while staying under your finger, or when it's as big as a bubble can get.
- **Moving it:** drag and the bubble follows your finger, even into a wall or a corner. If there's less room there it shrinks to fit, and swells again once there's room.
- **Setting it:** let go and the bubble sets. Spike balls bounce off set bubbles.
- **Floating up:** a set bubble floats up the screen, easing up to a steady speed, until something stops it: a wall, the top edge or another bubble. Bubbles pile up under each other at the top.
- **Slanted walls:** the bars that run across the field are set at a slant, so a bubble floating up under one slides along it, off its end and on up. A bubble that comes up square under a flat wall or the end of a block leans towards the side with more room and slips off. Bubbles are as wide as they are blown, though: one bigger than the gap it has floated into (between two walls, or a wall and the edge) stays wedged there.
- **Set bubbles get knocked about:** they're never fixed in place. A bubble you're blowing shoves aside any set bubble it swells or is dragged into, and they bump each other. A spike ball that hits one knocks it away (a small bubble goes further than a big one). Pushed against a wall, a set bubble stops, and the bubble you're blowing then stops swelling there. Bubbles that are moving can box spike balls in, and then fizzle them.
- **You can't start one** on a wall, inside a set bubble or right on top of a spike ball (a low buzz says so). Starting at the edge of a set bubble is fine: it gets pushed away.

## Spike balls
They bounce around at a steady speed, off the walls, the edges, set bubbles (which they push) and each other. When a set bubble boxes one into a small enough space, it glows, shrinks and fizzles out.

## Levels and scoring
- Each set bubble scores by its size: 10 points per unit of area (the field is 10 by 16 units).
- Each level has a target, shown under the level number with a bar. Reach it and the level is clear: any spike balls left fizzle out and the next level starts.
- Every bubble you didn't need is a bonus: 100 points each, added when the level is cleared.
- You get 10 bubbles a level, refilled each level. Run out before reaching the target and you try the level again: the same walls and spike balls, 10 fresh bubbles, and your score goes back to what it was when the level began. You get 3 retries for the whole game (not refilled between levels), shown under your score. Run out of bubbles with no retries left and the game is over.
- Best score is saved each time you clear a level.
- The walls are bars and blocks kept at least 2.6 units apart, and the bars that run across the field are slanted. Level 1 has 2 spike balls and 2 walls. Each level adds one of each (up to 8 spike balls and 7 walls), the spike balls get a little faster, and the target rises from 40% to at most 60% of the open floor.
- Best score is kept in the browser.

## Upright or sideways
The field is 10 by 16. With the screen upright it stands tall; turn the phone (or use a wide window) and it lies the long way across. Turning mid-game turns everything on the field with it; a bubble you're holding at that moment sets.

## How the 3D works
The camera looks down on the field from a little south of overhead, so the walls and spike balls show their sides. The bubbles are domes standing on the floor, drawn with their own film of colour: rainbow bands that drift, a rim that catches the light, a window highlight and a glint, and each throws a ring of shadow with a bright spot of focused light inside it. The spike balls are steel-spiked red cores that roll as they go and squash a little on each bounce. Walls are bevelled blocks with a glowing top, some turned at a slant. A small studio (a violet dome, a big soft window, coloured strips) is rendered once into a reflection map, so the metal has something to mirror. On slower phones the game lowers its resolution automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/swell/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
