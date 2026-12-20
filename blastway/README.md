# BLASTWAY

A one-thumb 3D arcade game for phones, held upright or sideways. You look down on a maze of hallways with a person (you) in it and creatures crawling after you. Drop bombs. A bomb sends a wave of fire down the hallway it sits in, both ways, and across the crossing too if it sits at an intersection. Catch every creature in a blast without being caught in one yourself, and the level is clear.

Built with [three.js](https://threejs.org) (r171, MIT licence, in `lib/`) and Web Audio. Every model, the hallways and the sound are made in code: there are no image, model or sound files.

## Controls
| Touch | Keys | Action |
|---|---|---|
| Touch anywhere and push | Arrows / WASD | Walk along the hallways. A stick appears under your thumb. Let go to stop |
| Quick tap (or a tap from a second finger while you're pushing) | Space / Enter / X / Z | Drop a bomb. With the REMOTE, set it off |
| Tap | Enter / Space | Start, play again |
| | P / Esc, M | Pause, mute |

You only ever walk along a hallway. Push along it to go that way; lean the push towards a side hallway before you reach the crossing and you turn into it when you get there.

## The field
- **Upright** the field is 4 crossings across and 6 down; **sideways** it is 6 across and 4 down. Turning the phone mid-game turns the whole field with it.
- Hallways join the crossings. Every level has a different maze: every crossing can be reached, and there are loops, so there's always somewhere to run.
- The walls are blocks of dark metal with bevelled edges. Every blast lights them up: the walls, the edges, the floor plates and the creatures all catch the glow.

## Bombs
- **Dropping:** you drop a bomb where you stand. Within a short way of a crossing it goes onto the crossing. You can have 2 bombs down at once (shown as two pips under your lives).
- **The fuse** is 2.4 seconds. The bomb ticks faster as it goes, glows hotter, and strips on the floor show the hallways it will blast.
- **The blast** runs straight down the hallway, both ways, to a limit of 1.4 cells (a crossing is 1 cell on). A bomb on a crossing blasts every hallway that leaves it; a bomb in the middle of a hallway blasts only that hallway. The fire runs on through crossings but only in a straight line, and stops at the end of a hallway. It lasts under a second.
- **Caught in a blast:** you, or a creature, anywhere in the fire loses (a creature is destroyed; you lose a life). Fire that reaches another bomb sets it off at once, so bombs can chain.
- **Bombs block hallways:** once you've stepped off one, neither you nor a creature can walk through it. You can drop one between you and a creature to hold it up. A creature that finds a bomb in its way turns round and looks for another way to you.

## Creatures
They are six-legged crawlers with a green shell and two glowing eyes. They wake a moment after the level starts, then skitter along the hallways after you by the shortest way. The earlier the level, the more they wander at crossings. One that touches you catches you. Only a blast destroys them.

## Power-ups
They sit on the floor at the crossings: one when a level starts, then a new one every 9 to 13 seconds (never more than two at once; one vanishes after 16 seconds if nobody takes it). Walk into one to take it.
- **FIRE** (orange flame): for 12 seconds your blasts run 1.6 cells further (3.0 in all). A bar under your score shows what's left.
- **REMOTE** (cyan remote): for 14 seconds your bombs have no fuse. Drop one, get clear, and tap again to set it off when a creature is in its reach. One remote bomb at a time. If the REMOTE runs out, or a bomb has waited 10 seconds, the bomb goes on a short fuse instead.

## Levels, lives and scoring
- The level is clear when every creature is destroyed.
- Level 1 has 3 creatures; each level adds one, up to 9. They get a little faster each level, and wander less.
- 100 points for a creature. Creatures destroyed within 1.3 seconds of each other score 100, 200, 300 and so on, one after the other, so a double or triple with one bomb pays off.
- You have 3 lives. If you're caught (by a creature or by a blast), the level starts over with the same hallways and all its creatures. No lives left is game over. If a blast gets the last creature and you in the same moment, you lose the life and the level starts over.
- Best score is kept in the browser.

## How the 3D works
The camera looks down on the field from a little south of overhead, so the walls and the models show their sides, and it drifts a little with you so the depth shows as you walk. You are a person in a light armoured suit with a helmet and a cyan visor, with a pack of bombs on your back; you swing your legs and arms as you walk and lean into turns. The creatures are faceted crawlers whose legs step in alternating threes. A pool of point lights goes each frame to the brightest things (the head of each wave of fire, the middle of the blast, bombs, eyes), so the bevelled edges of the walls, the faces of the models and the floor plates catch the light of every explosion as it runs down the hallways. On slower phones the game lowers its resolution automatically.

## Running locally
It's an ES module, so serve it rather than opening the file: `python3 -m http.server`, then open `/blastway/`.
Files: `index.html`, `game.js`, `icon.svg`, `lib/three.module.min.js`, `lib/three.core.min.js`. The only external request is the Orbitron font from Google Fonts.
