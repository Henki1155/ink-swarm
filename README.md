# Ink Swarm

A doodle survival game for the browser. Your doodles came alive in the middle of class:
keep the paper plane flying, collect gold stars and pick upgrades.

**Play it here: https://henki1155.github.io/ink-swarm/**

- 50 kinds of doodle, 5 of them bosses
- 25 upgrades and 13 power-ups
- a desk made of 14 kinds of sheet, 7 of which change the rules
- 6 planes to fly, each with its own strengths; 5 of them have to be unlocked
- 24 stickers to collect in the sticker book
- 6 surprises that turn up during a flight: a pop quiz, a gold rush, the lights going out...
- a report card with a grade at the end of every flight
- a run of the day: the same desk for everyone, and a new one every day

## Controls

- `W` `A` `S` `D` (or `Z` `Q` `S` `D`) or the arrow keys to fly. Dragging with the mouse or a finger works too.
- The plane shoots by itself.
- `P` pauses, `M` turns the sound on or off.
- On the title screen, the left and right arrow keys choose a plane.

## Running it yourself

There is nothing to install or build. Download the files and open `index.html`.

| File | What is in it |
|---|---|
| `data.js` | every doodle, upgrade, power-up, piece of the map, plane, surprise and sticker |
| `game.js` | the rules of the game |
| `progress.js` | what is kept between flights: stickers, planes, the report card, the run of the day |
| `draw.js` | how everything looks |
| `main.js` | input, sound and menus |
| `preview.jpg` | the picture shown when a link to the game is shared |

The rules have tests. With [Node.js](https://nodejs.org) installed, run `node --test`.

The file `fbe37d407ad1429f9c7679359dde9569.txt` is an [IndexNow](https://www.indexnow.org) key. Search
engines such as Bing read it to check that a request to list this site really comes from the site.
It is meant to be public; it is not a password.

## Privacy and safety

The game is a static page. It loads nothing from other websites, sends nothing anywhere and uses no
cookies. Your stickers, your planes and your best flight are stored only in your own browser. A
Content Security Policy in `index.html` blocks any script or request that does not come from this site.

© 2026 Henki1155. All rights reserved.
