// Design checks for v22 "many hands" (see "How we will know" in DESIGN.md).
// Usage: node server/feel.js [runs] [years]

'use strict';

const G = require('./game');
const bot = require('./bot');

const RUNS = +(process.argv[2] || 4);
const YEARS = +(process.argv[3] || 1);
const DT = 0.05;

function run(opts = {}) {
  const g = G.createGame();
  if (opts.tune) g.tune = opts.tune;
  const bloom = bot.newBotState();
  const burrow = bot.newBotState();
  let t = 0;
  let roomOn = 0, meadowOn = 0;
  let quietBefore = null, quietCheck = null;
  const quiet = opts.quietAt ? [opts.quietAt, opts.quietAt + 180] : null;
  while (g.year <= YEARS) {
    const silent = quiet && t >= quiet[0] && t < quiet[1];
    if (!silent) { bot.act(g, 'bloom', bloom, DT); bot.act(g, 'burrow', burrow, DT); }
    if (quiet && quietBefore === null && t >= quiet[0]) quietBefore = snapshot(g);
    if (quiet && quietCheck === null && t >= quiet[1]) quietCheck = snapshot(g);
    G.tick(g, DT);
    t += DT;
    if (G.roomCells(g).some(({ cell }) => cell.batches.some(b => b.active))) roomOn += DT;
    if (g.ants.some(a => a.side === 'out')) meadowOn += DT;
  }
  const minutes = t / 60;
  const pt = g.stats.pinchT;
  const pinchTotal = pt.meadow + pt.nest + pt.anyone + pt.none;
  return {
    hands: g.ants.length,
    minutes,
    projects: g.stats.projects,
    flights: g.stats.flights,
    meadowShare: pt.meadow / pinchTotal,
    nestShare: pt.nest / pinchTotal,
    anyoneShare: pt.anyone / pinchTotal,
    humming: pt.none / pinchTotal,
    flipsPerMin: g.stats.pinchFlips / minutes,
    bloomApm: g.stats.cmds.bloom / minutes,
    burrowApm: g.stats.cmds.burrow / minutes,
    roomUp: roomOn / t,
    meadowUp: meadowOn / t,
    sown: g.stats.sown,
    enriched: g.stats.enriched,
    quiet: quietBefore && quietCheck ? { before: quietBefore, after: quietCheck } : null,
  };
}

function snapshot(g) {
  return {
    hands: g.ants.length,
    goods: G.GOODS.reduce((n, k) => n + g.store[k], 0) + g.compost + g.nestCompost,
    harvests: g.stats.harvests,
    births: g.stats.births,
  };
}

const avg = (rs, f) => rs.reduce((n, r) => n + f(r), 0) / rs.length;
const pct = v => `${(v * 100).toFixed(0)}%`;

const base = Array.from({ length: RUNS }, () => run());
const meadowUp = Array.from({ length: RUNS }, () => run({ tune: { meadow: 1.2 } }));
const nestUp = Array.from({ length: RUNS }, () => run({ tune: { nest: 1.2 } }));
const wine = run({ quietAt: 600 });

const h = avg(base, r => r.hands);
console.log(`=== many hands · ${RUNS} runs × ${YEARS} year(s) ===`);
console.log(`year length         ${avg(base, r => r.minutes / YEARS).toFixed(1)} min`);
console.log(`hands at end        ${h.toFixed(1)}`);
console.log(`projects / flights  ${avg(base, r => r.projects).toFixed(1)} / ${avg(base, r => r.flights).toFixed(1)}`);
console.log(`sown / enriched     ${avg(base, r => r.sown).toFixed(1)} / ${avg(base, r => r.enriched).toFixed(1)}`);
console.log(`rooms / meadow up   ${pct(avg(base, r => r.roomUp))} / ${pct(avg(base, r => r.meadowUp))}`);
console.log('');
const mGain = avg(meadowUp, r => r.hands) / h - 1;
const nGain = avg(nestUp, r => r.hands) / h - 1;
console.log(`supply matters      meadow +20% → ${pct(mGain)} hands · nest +20% → ${pct(nGain)}   (want ≥ 5% each)`);
const ms = avg(base, r => r.meadowShare), ns = avg(base, r => r.nestShare);
console.log(`the seesaw          pinch on meadow ${pct(ms)} · nest ${pct(ns)} · anyone ${pct(avg(base, r => r.anyoneShare))} · humming ${pct(avg(base, r => r.humming))}`);
console.log(`                    side flips ${avg(base, r => r.flipsPerMin).toFixed(2)}/min   (want neither side > 60%, ≥ 0.5 flips/min)`);
const ba = avg(base, r => r.bloomApm), ua = avg(base, r => r.burrowApm);
console.log(`even hands          Bloom ${ba.toFixed(2)}/min · Burrow ${ua.toFixed(2)}/min   (want 1–3 each, within 2×)`);
if (wine.quiet) {
  const { before, after } = wine.quiet;
  console.log(`glass of wine       3 quiet min: goods ${before.goods}→${after.goods}, harvests +${after.harvests - before.harvests}, births +${after.births - before.births}, hands ${before.hands}→${after.hands}`);
}
