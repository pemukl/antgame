# Bloom & Burrow

A cozy two-player ant-colony simulation. One player tends the meadow, the
other shapes the burrow, and everything they make crosses the same little dock.

## The whole demo

There are two roles and one loop:

`Bloom routes food → Burrow turns it into rooms → nurseries hatch ants`

**Bloom** taps flower or leaf patches to send foragers there. Gold-ringed
patches carry more; faded patches need a rest. If every forager is already
busy, tapping a fresh patch moves the forager from the tiredest active patch in
the same tap. Root-seeds can permanently strengthen a favourite patch.

**Burrow** places only two useful rooms:

- 🍄 **Gardens** turn 1🍃 leaf into 1🍄 mushroom.
- ♡ **Nurseries** turn 2🍯 nectar + 1🍄 mushroom into a new ant.

Rooms run automatically, and neighbouring gardens help nearby rooms work a
little faster. More ants unlock another forager or room space. There are no
worker sliders, seasonal quests, storage buildings, or activation meters to
manage in the demo.

The opening state starts one beat before several payoffs: Burrow can place two
rooms immediately, and the first mushroom and new ant arrive in roughly six
seconds. Players learn by watching the loop happen, then make the next choice.

Nothing can die and there is no upkeep. A shortage simply makes a room wait.
Either player can pause the shared clock or change its pace from ½× to 3×.
Winter brings the foragers home and lets every meadow patch recover.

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
