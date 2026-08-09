// Headless balance harness for v19 "the meadow breathes".
// Usage: node harness.js [years] [runs] [mode]
// mode: both (default) | lazybloom | lazyburrow

'use strict';

const {
  createGame,
  tick,
  score,
  SEASONS,
  routeCap,
  roomCap,
  roomCount,
  resourceNeed,
} = require('./game');
const bot = require('./bot');

const MAX_YEARS = +(process.argv[2] || 6);
const RUNS = +(process.argv[3] || 1);
const MODE = process.argv[4] || 'both';
const DT = 0.05;

function kindCount(g, kind) {
  return g.grid.flat().filter(cell => cell.kind === kind).length;
}

function run(verbose) {
  const g = createGame();
  const bloom = bot.newBotState();
  const burrow = bot.newBotState();
  let simT = 0;
  let lastSeason = -1;
  let activeRoomSeconds = 0;
  let flowSeconds = 0;

  while (g.year <= MAX_YEARS) {
    if (MODE !== 'lazybloom') bot.act(g, 'bloom', bloom, DT);
    if (MODE !== 'lazyburrow') bot.act(g, 'burrow', burrow, DT);
    tick(g, DT);
    simT += DT;

    if (g.grid.flat().some(cell => cell.kind && cell.active)) activeRoomSeconds += DT;
    if (g.ants.some(ant => ant.carry) || g.dock.nectar + g.dock.leaves > 0) flowSeconds += DT;

    if (g.seasonIdx !== lastSeason) {
      lastSeason = g.seasonIdx;
      if (verbose) {
        console.log(
          `Y${g.year} ${SEASONS[g.seasonIdx].name.padEnd(6)} ` +
          `🐜${String(g.ants.length).padStart(3)} ` +
          `pantry 🍯${String(g.store.nectar).padStart(3)} 🍃${String(g.store.leaves).padStart(3)} 🍄${String(g.store.fungus).padStart(3)} ` +
          `trails ${g.edges.length}/${routeCap(g)} · rooms ${roomCount(g)}/${roomCap(g)} ` +
          `(🍄${kindCount(g, 'garden')} ♡${kindCount(g, 'nursery')} ▣${kindCount(g, 'larder')}) · ` +
          `seeds ${g.seedStore}+${g.ledge} · wants ${resourceNeed(g)}`);
      }
    }
  }

  const result = {
    ants: g.ants.length,
    score: score(g),
    curve: g.stats.antsByYear.slice(),
    births: g.stats.births,
    harvests: g.stats.gardenHarvests,
    planted: g.stats.flowersPlanted,
    delivered: g.stats.delivered,
    focusChanges: g.stats.focusChanges,
    wishes: g.stats.wishesCompleted,
    rooms: roomCount(g),
    trails: g.edges.length,
    roomUptime: activeRoomSeconds / simT,
    flowUptime: flowSeconds / simT,
    cmdsPerMin: {
      bloom: g.stats.cmds.bloom / (simT / 60),
      burrow: g.stats.cmds.burrow / (simT / 60),
    },
  };

  if (verbose) {
    console.log(`COMPLETED ${MAX_YEARS} years — 🐜${result.ants} · ✦${result.score}`);
    console.log(`growth: [${result.curve.join(', ')}]`);
    console.log(
      `hum: room uptime ${(result.roomUptime * 100).toFixed(0)}% · visible flow ${(result.flowUptime * 100).toFixed(0)}% · ` +
      `${result.delivered} deliveries · ${result.harvests} harvests · ${result.births} births · ${result.wishes} wishes`);
    console.log(
      `actions/min: Bloom ${result.cmdsPerMin.bloom.toFixed(1)} · Burrow ${result.cmdsPerMin.burrow.toFixed(1)} ` +
      `(routing, layout, storage, and shifts are the decisions)`);
  }
  return result;
}

const results = Array.from({ length: RUNS }, (_, i) => run(i === 0));
if (RUNS > 1) {
  const avg = fn => (results.reduce((sum, item) => sum + fn(item), 0) / results.length).toFixed(1);
  console.log(`\n=== ${MODE} · ${RUNS} runs × ${MAX_YEARS} years ===`);
  console.log(`avg 🐜${avg(r => r.ants)} · ✦${avg(r => r.score)} · rooms ${avg(r => r.rooms)} · trails ${avg(r => r.trails)}`);
  console.log(`avg room uptime ${avg(r => r.roomUptime * 100)}% · flow uptime ${avg(r => r.flowUptime * 100)}%`);
  console.log(`avg growth: [${results[0].curve.map((_, year) => avg(r => r.curve[year] || r.ants)).join(', ')}]`);
}
