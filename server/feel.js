// Feel metrics — does the underground actually give Burrow interesting choices?
//
// The balance harness answers "does the colony survive and grow?". This answers
// the different question the v10 nest redesign is aimed at: "is the player making
// varied decisions in a space they actually use, or performing a two-address
// ritual?" Run it before and after a mechanic change and compare.
//
// Usage: node feel.js [maxYears] [runs]

'use strict';

const game = require('./game');
const { createGame, tick, GRID } = game;

const MAX_YEARS = +(process.argv[2] || 8);
const RUNS = +(process.argv[3] || 10);
const DT = 0.05;

// Count commands by type without touching game.js. bot.js destructures
// `command` at load time, so the wrapper must be installed on the module
// export BEFORE the bot is first required — hence the require() below it.
const realCommand = game.command;
let cmdCounts = {};
game.command = function countingCommand(g, role, cmd) {
  if (role === 'burrow' && cmd && cmd.type) {
    cmdCounts[cmd.type] = (cmdCounts[cmd.type] || 0) + 1;
  }
  return realCommand(g, role, cmd);
};
const bot = require('./bot');

// Shannon entropy over a distribution, normalised 0..1 against a perfectly
// even spread of the same number of options. High = varied play, low = ritual.
function evenness(counts) {
  const vals = Object.values(counts).filter(n => n > 0);
  const total = vals.reduce((a, b) => a + b, 0);
  if (total === 0 || vals.length <= 1) return 0;
  let h = 0;
  for (const n of vals) { const p = n / total; h -= p * Math.log(p); }
  return h / Math.log(vals.length);
}

function run() {
  cmdCounts = {};
  const g = createGame();
  const sb = bot.newBotState(), su = bot.newBotState();

  const queenRows = {};        // row -> seconds
  const occupiedCells = new Set();
  let sampleAcc = 0, simT = 0;
  // the headline number for the warm-nest design: how many degrees above bare
  // earth the colony keeps its own queen. This is climate the players MADE.
  let madeSum = 0, madeN = 0, coldSum = 0;

  while (!g.gameOver && g.year <= MAX_YEARS) {
    bot.act(g, 'bloom', sb, DT);
    bot.act(g, 'burrow', su, DT);
    tick(g, DT);
    simT += DT; sampleAcc += DT;
    if (sampleAcc >= 1) {
      sampleAcc = 0;
      queenRows[g.queenCell.r] = (queenRows[g.queenCell.r] || 0) + 1;
      if (game.cellT) {
        const qt = game.cellT(g, g.queenCell.c, g.queenCell.r);
        madeSum += qt - game.earthT(g, g.queenCell.r);
        coldSum += qt;
        madeN++;
      }
    }
  }
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID.cols; c++) if (g.grid[r][c].dug) occupiedCells.add(c + ',' + r);
  }
  // Bloom's network shape: arteries = children of the dock; a healthy v12 tree
  // radiates (several arteries, shallow) instead of daisy-chaining (one, deep).
  let arteries = 0; const depth = { 0: 0 }; let maxDepth = 0;
  {
    const ids = Object.keys(g.parent).map(Number);
    for (const id of ids) if (g.parent[id] === 0) arteries++;
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of ids) {
        const p = g.parent[id];
        if (p !== null && depth[p] !== undefined && depth[id] === undefined) {
          depth[id] = depth[p] + 1; maxDepth = Math.max(maxDepth, depth[id]); changed = true;
        }
      }
    }
  }

  const rowSamples = Object.values(queenRows).reduce((a, b) => a + b, 0) || 1;
  const sortedRows = Object.entries(queenRows).sort((a, b) => b[1] - a[1]);
  const top2 = sortedRows.slice(0, 2).reduce((n, [, c]) => n + c, 0);

  return {
    died: g.gameOver, year: g.year, ants: g.ants.length,
    // "ritual index": share of the game the queen spends in her two favourite
    // rows. 1.0 = she has two addresses and nothing else matters.
    ritual: top2 / rowSamples,
    rowsUsed: Object.keys(queenRows).length,
    rowSpread: evenness(queenRows),
    cellsDug: occupiedCells.size,
    cmdMix: { ...cmdCounts },
    cmdEvenness: evenness(cmdCounts),
    cmdTypes: Object.keys(cmdCounts).length,
    warmthMade: madeN ? madeSum / madeN : 0,
    queenAvgT: madeN ? coldSum / madeN : 0,
    arteries, maxDepth,
  };
}

const rs = [];
for (let i = 0; i < RUNS; i++) rs.push(run());
const avg = (f) => rs.reduce((n, r) => n + f(r), 0) / rs.length;

// aggregate the command mix across runs
const mix = {};
for (const r of rs) for (const [k, v] of Object.entries(r.cmdMix)) mix[k] = (mix[k] || 0) + v;
const mixTotal = Object.values(mix).reduce((a, b) => a + b, 0) || 1;

console.log(`=== feel metrics · ${RUNS} runs x ${MAX_YEARS} years ===`);
console.log(`survived            ${rs.filter(r => !r.died).length}/${RUNS}`);
console.log(`ants (end)          ${avg(r => r.ants).toFixed(1)}`);
console.log('');
console.log('-- climate the colony MADE for itself --');
console.log(`warmth made        +${avg(r => r.warmthMade).toFixed(1)}°   (queen's room vs bare earth — this is the players' doing)`);
console.log(`queen's room       ${avg(r => r.queenAvgT).toFixed(1)}°  average over the whole game`);
console.log('');
console.log('-- the trail network (v12: crowds punish the chain) --');
console.log(`arteries            ${avg(r => r.arteries).toFixed(1)}   (trunks leaving the pit; 1 = the old degenerate chain)`);
console.log(`max tree depth      ${avg(r => r.maxDepth).toFixed(1)}`);
console.log('');
console.log('-- is the space actually used? --');
console.log(`RITUAL INDEX        ${(100 * avg(r => r.ritual)).toFixed(1)}%   (queen's time in her top-2 rows; lower = livelier)`);
console.log(`queen rows used     ${avg(r => r.rowsUsed).toFixed(1)} of ${GRID.rows}`);
console.log(`queen row spread    ${avg(r => r.rowSpread).toFixed(3)}   (0 = one address, 1 = uses depth evenly)`);
console.log(`cells dug           ${avg(r => r.cellsDug).toFixed(1)} of ${GRID.rows * GRID.cols}`);
console.log('');
console.log('-- is Burrow making varied decisions? --');
console.log(`command types       ${avg(r => r.cmdTypes).toFixed(1)}`);
console.log(`command evenness    ${avg(r => r.cmdEvenness).toFixed(3)}   (0 = one verb spammed, 1 = balanced play)`);
console.log('command mix:');
for (const [k, v] of Object.entries(mix).sort((a, b) => b[1] - a[1])) {
  console.log(`   ${k.padEnd(12)} ${String(v).padStart(6)}  ${(100 * v / mixTotal).toFixed(1).padStart(5)}%`);
}
