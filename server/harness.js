// Season-by-season trace of one bot-played colony.
// Usage: node server/harness.js [years]

'use strict';

const G = require('./game');
const bot = require('./bot');

const YEARS = +(process.argv[2] || 1);
const DT = 0.05;
const g = G.createGame();
const bloom = bot.newBotState();
const burrow = bot.newBotState();
let t = 0, nextLog = 0;

function line() {
  const s = G.publicState(g);
  const store = ['nectar', 'leaves', 'resin', 'fungus', 'honey'].map(k => `${k[0]}${s.store[k]}/${s.caps[k]}`).join(' ');
  const rooms = s.rooms.map(r => r.kind[0] + (r.tenders ? '' : '!')).join('');
  const proj = s.project ? `${s.project.title} ${Object.keys(s.project.needs).map(k => `${s.project.got[k]}/${s.project.needs[k]}`).join(',')}` : `choosing ${s.offers.map(o => o.key)}`;
  console.log(`Y${s.year} ${s.seasons[s.seasonIdx].name.padEnd(6)} ${String(Math.floor(s.seasonT)).padStart(3)}s 🐜${String(s.hands).padStart(3)} nap${s.doorstep} dock${s.dockCrew.used}/${s.dockCrew.cap} [${store}] 🟤${s.compost}/${s.nestCompost} rooms ${rooms} patches ${s.sources.map(x => x.type[0] + x.rich + ':' + x.crew).join(' ')} | ${proj} | ${s.pinch.key || 'humming'}`);
}

while (g.year <= YEARS) {
  if (t >= nextLog) { line(); nextLog += 120; }
  bot.act(g, 'bloom', bloom, DT);
  bot.act(g, 'burrow', burrow, DT);
  G.tick(g, DT);
  t += DT;
}
line();
console.log('postcard', JSON.stringify({ ...g.postcard, meadow: undefined, nest: undefined }));
console.log('cmds', g.stats.cmds, 'pinchT', Object.fromEntries(Object.entries(g.stats.pinchT).map(([k, v]) => [k, Math.round(v)])), 'flips', g.stats.pinchFlips);
