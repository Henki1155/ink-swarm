# Ink Swarm

A doodle survival game for the browser. Your doodles came alive in the middle of class:
keep the paper plane flying, collect gold stars and pick upgrades.

**Play it here: https://henki1155.github.io/ink-swarm/**

- 50 kinds of doodle, 5 of them bosses
- 25 upgrades and 13 power-ups
- a desk made of 14 kinds of sheet, 7 of which change the rules

## Controls

- `W` `A` `S` `D` (or `Z` `Q` `S` `D`) or the arrow keys to fly. Dragging with the mouse or a finger works too.
- The plane shoots by itself.
- `P` pauses, `M` turns the sound on or off.

## Running it yourself

There is nothing to install or build. Download the files and open `index.html`.

| File | What is in it |
|---|---|
| `data.js` | every doodle, upgrade, power-up and piece of the map |
| `game.js` | the rules of the game |
| `draw.js` | how everything looks |
| `main.js` | input, sound and menus |

The rules have tests. With [Node.js](https://nodejs.org) installed, run `node --test`.

The file `fbe37d407ad1429f9c7679359dde9569.txt` is an [IndexNow](https://www.indexnow.org) key. Search
engines such as Bing read it to check that a request to list this site really comes from the site.
It is meant to be public; it is not a password.

## Privacy and safety

The game is a static page. It loads nothing from other websites, sends nothing anywhere and uses no
cookies. Your best time is stored only in your own browser. A Content Security Policy in `index.html`
blocks any script or request that does not come from this site.

© 2026 Henki1155. All rights reserved.
