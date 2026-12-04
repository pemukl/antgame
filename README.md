# Bloom & Burrow

A cozy two-player ant-colony simulation. One player tends the meadow, the
other shapes the burrow, and everything they make crosses the same little dock.

## The whole game

**Bloom** commits one forager to each open scent trail, and that forager stays
there — what reaches the pantry is exactly the mix Bloom routed. The eight
meadow patches are permanent, but they only recover while resting: a worked
patch just trickles, while an idle one refills in about half a minute.

How full a patch is decides what a trip is worth — brimming carries **2**,
steady **1**, and a thin patch makes the forager work slowly for one. A season
or weather affinity doubles that again, so a brimming favoured patch pays **4**
a trip and burns out in three. The colony sustains at most five trails, so
three patches are always breathing.

So Bloom works a rotation: skim patches while they are brimming, move foragers
on before they run thin, and keep rested patches in reserve for a colony wish
or a rain window. A patch picked bare is never lost — its forager just waits by
the dock until you move it. A forager that keeps the same patch learns the way and walks up to 40% faster,
so staying put has a case too and every rotation is a judgement.

Rare root-seeds from Burrow buy one of three things, which is Bloom's real
build: **root** a patch to enlarge it, drop a **waystation** whose shuttle
hauls ten goods at a time from the patches in its ring, or grow a **hedgerow**
so its ring rests back far faster. Three works fit in a meadow, their rings
overlap, and no two colonies look alike.

**Burrow** places three kinds of chamber:

- 🍄 **Gardens** consume 1🍃 leaf to make 1🍄 fungus and root progress.
- ♡ **Nurseries** consume 2🍯 nectar + 1🍄 fungus to hatch one ant.
- ▣ **Larders** cost 2🍯 + 2🍃 and permanently add 6 capacity for each raw
  ingredient and 3 for fungus.

The nest has one shared six-crew **Work Shift**. Four crews can concentrate on
gardens, nurseries, or pantry hauling while one remains on each other job.
Production focus speeds its chosen rooms; pantry focus doubles carrying loads
and makes haulers 45% faster, at the cost of slower rooms. Placement matters
too: gardens strengthen neighbouring gardens, while nurseries thrive beside
gardens and the warm hearth.

Rooms work up to 50% faster when the ingredient they eat is plentiful, and
goods delivered into a full pantry turn into root-seed progress rather than
going to waste — so a generous meadow always buys something.

The pantry has tight finite capacity; milestones add a little breathing room,
but Larders are the main way to expand it. A shared supply strip keeps a
compact recipe key beside the ingredients demanded by the next room cycles,
and current stock versus capacity. When fungus storage fills, mature
gardens wait rather than wasting their harvest. Burrow can also put nurseries
into **Reserve** after their current cycle, saving nectar and fungus for a
planned brood push or seasonal wish.

At the start of Spring, Summer, and Autumn, Burrow chooses one of two **colony
wishes**. The ask grows with the colony, so answering one means pointing a
rested meadow at a single good for a season. Bloom decides whether to pursue it
or exploit temporarily abundant patches. Completing the wish gives a
room-type-specific burst; missing it has no penalty.

The colony has one shared clock. Either player can pause it, or set the pace
from ½× to 3× with the button beside the pause control — the meadow, the
seasons and the nest all move together, so the two of you always watch the same
moment.

Rooms work automatically—there is nothing to tend one click at a time. More
ants unlock a few more foragers and chamber spaces, so the shared loop stays
small and readable:

`rotated trails → pantry → gardens → roots → stronger patches → nurseries → ants`

Nectar and leaves wait in separate lanes on the dock, so over-routing one good
backs that lane up in plain sight without ever stalling the other. The meadow
holds five flower patches to three leaf piles, because every ant costs 2🍯 and
— through one mushroom — 1🍃.

There are no death spirals or upkeep traps. Shortages, full storage, and
reserved nurseries create soft bottlenecks: rooms simply wait and show why.
Winter brings the foragers home and makes the nest hum faster. The simulation
pauses whenever either human is away.

## Play locally

```sh
node server/server.js
```

Open <http://localhost:8420> in two browsers and choose opposite roles. For a
solo preview, choose a role and invite the gentle bot partner, or open:

```text
http://localhost:8420/?role=bloom&bot=1
```

`PORT` moves the server, and `SPEED=N` only chooses where the in-game pace dial
starts. `DEMO=1` puts a bot on *both* roles for watching the simulation — it is
a development flag, not a way to play.

## Checks

```sh
node --check server/game.js
node --check web/client.js
node server/harness.js 6 8
node server/feel.js 5 8
```

The server is dependency-free: `server/game.js` owns the simulation,
`server/server.js` handles roles and streams state over SSE, and `web/` is a
procedurally drawn canvas client with no image assets.
