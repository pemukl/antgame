// Feel metrics for v19 "the meadow breathes".
// Measures whether the shared loop stays visible and whether both players keep
// making a small number of meaningful actions rather than fighting upkeep.
// Usage: node feel.js [years] [runs]

'use strict';

const game = require('./game');
const bot = require('./bot');

const YEARS = +(process.argv[2] || 5);
const RUNS = +(process.argv[3] || 8);
const DT = 0.05;

function run() {
  const g = game.createGame();
  const bloom = bot.newBotState();
  const burrow = bot.newBotState();
  let t = 0;
  let roomActive = 0;
  let meadowMoving = 0;
  let bothHalves = 0;
  let firstRoute = null;
  let firstRoom = null;
  let firstBirth = null;
  const startRooms = game.roomCount(g);

  while (g.year <= YEARS) {
    bot.act(g, 'bloom', bloom, DT);
    bot.act(g, 'burrow', burrow, DT);
    game.tick(g, DT);
    t += DT;

    const roomOn = g.grid.flat().some(cell => cell.kind && cell.active);
    const meadowOn = g.ants.some(ant => ant.side === 'out' && ant.state !== 'idleOut');
    if (roomOn) roomActive += DT;
    if (meadowOn) meadowMoving += DT;
    if (roomOn && meadowOn) bothHalves += DT;
    if (firstRoute === null && g.edges.length) firstRoute = t;
    if (firstRoom === null && game.roomCount(g) > startRooms) firstRoom = t;
    if (firstBirth === null && g.stats.births) firstBirth = t;
  }

  return {
    ants: g.ants.length,
    firstRoute: firstRoute || t,
    firstRoom: firstRoom || t,
    firstBirth: firstBirth || t,
    roomUptime: roomActive / t,
    meadowUptime: meadowMoving / t,
    sharedUptime: bothHalves / t,
    bloomActions: g.stats.cmds.bloom / (t / 60),
    burrowActions: g.stats.cmds.burrow / (t / 60),
    giftsUp: g.stats.flowersPlanted,
    giftsDown: g.stats.delivered,
    wishes: g.stats.wishesCompleted,
  };
}

const results = Array.from({ length: RUNS }, run);
const avg = fn => results.reduce((sum, item) => sum + fn(item), 0) / results.length;

console.log(`=== little-hum feel · ${RUNS} runs × ${YEARS} years ===`);
console.log(`end colony          ${avg(r => r.ants).toFixed(1)} ants`);
console.log(`first trail         ${avg(r => r.firstRoute).toFixed(1)}s`);
console.log(`first new room      ${avg(r => r.firstRoom).toFixed(1)}s`);
console.log(`first birth         ${avg(r => r.firstBirth).toFixed(1)}s`);
console.log('');
console.log(`meadow moving       ${(avg(r => r.meadowUptime) * 100).toFixed(1)}%`);
console.log(`rooms working       ${(avg(r => r.roomUptime) * 100).toFixed(1)}%`);
console.log(`both humming        ${(avg(r => r.sharedUptime) * 100).toFixed(1)}%`);
console.log('');
console.log(`Bloom actions/min   ${avg(r => r.bloomActions).toFixed(1)}`);
console.log(`Burrow actions/min  ${avg(r => r.burrowActions).toFixed(1)}`);
console.log(`handoffs down/up    ${avg(r => r.giftsDown).toFixed(0)} goods / ${avg(r => r.giftsUp).toFixed(1)} rooted gifts`);
console.log(`wishes completed    ${avg(r => r.wishes).toFixed(1)}`);
