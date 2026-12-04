# HIVEFALL — Shroud of the Spires

A one-thumb arcade hack and slash for phones held upright. Built with Canvas 2D and Web Audio: no libraries, no image or sound files. Everything is drawn and synthesized in code.

**Aurum City, 2189.** The Chitin Swarm has risen from the undercity and seized the iron skeleton of the new spires. Veil, the last blade of the Shroud Order, climbs the girders with a plasma-edged scimitar. Odd levels: climb to the top and light the **Beacon**. Even levels: descend and cut the **Hive Core**.

## Controls
| Touch | Keys | Action |
|---|---|---|
| Drag left / right | ← → / A D | Run |
| Drag up | ↑ / W | Climb a ladder, or jump if there's none |
| Drag down | ↓ / S | Climb down a ladder, or crouch |
| Up twice | ↑ ↑ | Leap to the girder above: Veil reaches up, grabs the edge and pulls up |
| Down twice | ↓ ↓ | Drop through to the girder below, landing with a shockwave |
| Tap | Space / J / X | Slash. Auto-aims at the nearest bug and picks the swing: combo (crescent → backhand → whirlwind), lunge if it's a few steps away, rising cut if it's above you |
| Quick flick | ↑/↓ + Space | Aimed slash: ← → lunge, ↑ rising cut, ↓ low sweep (or a plunging dive in the air) |
| | P, M, C, Enter | Pause, mute, insert coin, start |

Jump over low orbs and crouch under high ones. Green capsules restore health. Gold capsules **Supercharge** the blade for 9s: longer reach, double damage, energy waves, and slashes that cut bullets out of the air.
Weapon pickups last 14s and fire with every tap: pink **Long Laser** (a beam across the floor that cuts through everything in line) and orange **Flame Wall** (a rolling wall of fire).

The game is meant to be easy and look spectacular. Every kill explodes, blasts set off nearby bugs, and health slowly comes back when you're out of trouble. The bugs can't leap; they have to use the ladders.

## The Swarm
- **Drone** (ant): claws, climbs ladders
- **Reaper** (mantis): fast scythe lunge
- **Carapace** (rhino beetle): armoured, heavy hits, can't climb
- **Spitter** (locust): lobs slow glowing orbs, high or low
- **Hornet** (wasp): flies, fires aimed orbs from its stinger

## Running locally
Any static server works: `python3 -m http.server`, then open `/index.html`.
Files: `index.html`, `game.js`, `icon.svg`. The only external request is the Orbitron font from Google Fonts, with a monospace fallback.
