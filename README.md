# Bloom & Burrow

A cozy two-player ant-colony simulation. One player tends the meadow, the
other shapes the burrow, and everything they make crosses the same little dock.

## The whole game

**Bloom** commits one forager to each open scent trail. The eight meadow
patches are permanent, so trails are calm routing decisions rather than
disposable chores. Every patch has a season or weather affinity; when its icon
glows it harvests two goods at once but also empties twice as quickly. Rare
root-seeds from Burrow permanently enlarge and speed up a chosen patch.
The colony can sustain at most five trails, so even a fully rooted meadow
always leaves three patches idle and keeps routing relevant in the long game.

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

The pantry has tight finite capacity; milestones add a little breathing room,
but Larders are the main way to expand it. A shared supply strip keeps a
compact recipe key beside the ingredients demanded by the next room cycles,
and current stock versus capacity. When fungus storage fills, mature
gardens wait rather than wasting their harvest. Burrow can also put nurseries
into **Reserve** after their current cycle, saving nectar and fungus for a
planned brood push or seasonal wish.

At the start of Spring, Summer, and Autumn, Burrow chooses one of two **colony
wishes**. Bloom decides whether to pursue its requested deliveries or exploit
temporarily abundant patches. Completing the wish gives a room-type-specific
burst; missing it has no penalty.

Rooms work automatically—there is nothing to tend one click at a time. More
ants unlock a few more foragers and chamber spaces, so the shared loop stays
small and readable:

`planned trails → pantry → gardens → roots → stronger patches → nurseries → ants`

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
