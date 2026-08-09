# Bloom & Burrow

A cozy two-player ant-colony simulation. One player tends the meadow, the
other shapes the burrow, and everything they make crosses the same little dock.

## The whole game

**Bloom** commits one forager to each open scent trail. The eight meadow
patches are permanent, so trails are calm routing decisions rather than
disposable chores. Rare root-seeds from Burrow permanently enlarge and speed
up a chosen flower or leaf patch.

**Burrow** places two kinds of chamber:

- 🍄 **Gardens** turn 🍃 leaves into 🍄 fungus and slowly shape root-seeds.
- ♡ **Nurseries** turn 🍯 nectar + 🍄 fungus into new ants.

The nest has one shared production **Hum**. Focusing gardens speeds every
garden while nurseries soften their pace; focusing nurseries reverses that
rhythm. Placement matters too: gardens strengthen neighbouring gardens, while
nurseries thrive beside gardens and the warm hearth.

Rooms work automatically—there is nothing to tend one click at a time. More
ants unlock a few more foragers and chamber spaces, so the shared loop stays
small and readable:

`trails → ingredients → gardens → roots → stronger patches → nurseries → ants`

There are no death spirals or upkeep traps. A room without an ingredient rests
and shows what it wants. Winter brings the foragers home and makes the nest hum
faster. The simulation pauses whenever either human is away.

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
