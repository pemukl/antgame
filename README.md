# Bloom & Burrow

A cozy two-player colony for an evening on the sofa. One player tends the
meadow, the other runs the nest, and each half makes what the other needs.
`DESIGN.md` explains why it is shaped this way.

## The loop

```
Bloom sends foragers  → nectar 🍯, leaves 🍃, resin 🟠 cross the dock
Burrow sends tenders  → gardens make mushrooms 🍄 and compost 🟤
                      → nurseries hatch new hands, honey pots make honey
dock hands carry compost up → Bloom enriches patches and sows new ones
new hands nap on the shared doorstep until either of you calls one
anything the pantry can spare flows into the shared project
```

**Tap anything to see what it does.** Every patch, plot, room, dig spot and
the dock opens a small card: what it is, what it turns into what, how fast,
what it is waiting for, and big **− / +** buttons for its ants. With a mouse,
hovering shows the same card in compact form. Decisions stand: nothing needs
re-tapping to keep running. If nobody is napping, + moves an ant from your
quietest place, and the card says so before you press it.

- **Bloom** sends foragers from a patch's card. Crowding shares a patch, so
  spreading out pays (the card shows what one more forager would add).
  Compost from the nest enriches a patch, or sows an empty plot from the
  plot's card; each plot's soil decides which season favours it.
- **Burrow** sends tenders from a room's card. A room with nobody in it
  rests, and a second tender speeds it up by half. The dock crew (− / + in
  the bar, or the dock's card) carries goods down and compost up. Tapping a
  dashed square around the nest offers gardens, nurseries and, later, honey
  pots, with each recipe and cost.

**The pinch** is the line under the top bar. It names the one thing holding
the colony back and whose move it is; when it is yours, the spots on your
board that would fix it glow softly. Tap any good on the shared strip to
ask your partner for it. **The project** card takes whatever the pantry can
spare. When it finishes, you both tap the same card to pick the next one.

**An evening is a year**: three ten-minute seasons and a four-minute winter.
Each season one of you picks a gift for the other's half. In winter the
foragers come home and keep the rooms company. Then any princesses take
flight and a postcard goes on the shelf. The colony is saved and opens on the
next spring.

Nothing can die, decay, or be lost. Either player can pause or set the pace
from ½× to 3×.

## Learning as you go

Nobody needs to read this README to play. A new player sees only the board
and a short lesson card. Each piece of the interface (the stores, the pinch
line, compost, the dock crew, building tools, the project, gifts) appears
when its lesson introduces it, at the moment it first matters, with a
pulsing ring showing where to tap. **?** recaps everything learned so far and
can replay the tutorial or reveal everything at once.

## Seats

- Open the page and choose a seat. A seat held by the bot can be taken
  anytime. If the other seat is empty, the bot simply moves across.
- **⇄** in the top bar (or **Switch seats** in the pause menu) swaps seats
  with whoever holds the other one: your partner, the bot, or nobody.
- A page keeps its seat across reloads and server restarts. A seat whose
  page has gone quiet for 12 seconds is free again, so a stale tab can never
  lock anyone out.

## Play locally

```sh
node server/server.js
```

Open <http://localhost:8420> in two browsers and choose opposite seats. For a
solo evening choose a seat and invite the bot, or open
<http://localhost:8420/?role=bloom&bot=1>.

`PORT` moves the server, `SPEED=N` sets where the pace dial starts, `SAVE=path`
moves the colony save (default `server/colony.json`), and `DEMO=1` puts bots
on both seats for watching.

## Checks

```sh
node --check server/game.js && node --check web/client.js
node server/harness.js 1     # one bot-played year, season by season
node server/feel.js 8 1      # the design checks from DESIGN.md
```

The server has no dependencies. `server/game.js` is the simulation,
`server/server.js` handles seats, saving and the SSE stream, and `web/` is a
procedurally drawn canvas client with no image assets.
