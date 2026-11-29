// Bloom & Burrow — authoritative simulation, v22 "many hands".
//
// One small economy, two halves that feed each other (see DESIGN.md):
//
//   BLOOM sends foragers to patches  -> nectar, leaves, resin cross the dock
//   BURROW sends tenders into rooms  -> mushrooms, honey, new hands
//   every garden harvest leaves compost -> dock hands carry it up -> Bloom
//     enriches patches and sows new ones
//   every new ant naps on the shared doorstep until one of you calls it
//   anything the pantry can spare flows into the shared project
//
// Decisions stand: a hand stays where it was sent until someone moves it.
// Nothing decays, dies, or needs re-tapping to keep running.

'use strict';

// ---------- world ----------
const GRID = { cols: 10, rows: 14 };
const WORLD = { w: 1000, h: 620 };
const DOCK_POINT = { x: 975, y: 310 };
const ENTRANCE = { c: 0, r: 0 };
const HEARTH = { c: 4, r: 2 };

const RAW = ['nectar', 'leaves', 'resin'];
const GOODS = ['nectar', 'leaves', 'resin', 'fungus', 'honey'];
const ICON = { nectar: '🍯', leaves: '🍃', resin: '🟠', fungus: '🍄', honey: '🍯✦', compost: '🟤' };
const NAME = { nectar: 'nectar', leaves: 'leaves', resin: 'resin', fungus: 'mushrooms', honey: 'honey', compost: 'compost' };

// ---------- rhythm ----------
// Rates are chosen so one forager on a plain near patch brings about three
// goods a minute and feeds one to two rooms, so no ratio is obvious in advance.
const FORAGER_SPEED = 55;          // px / s in the meadow
const GATHER_TIME = [0, 14, 9, 6];  // s per load at richness 1..3, one forager
const CROWD_TOTAL = [0, 1, 1.6, 1.9, 2.1, 2.25];  // combined output of k foragers
const IN_SPEED = 1.6;              // cells / s underground
const DOCK_LANE = 8;
const BUILD_TIME = 4;

const ROOM = {
  garden: { time: 30, label: 'Garden' },
  nursery: { time: 180, label: 'Nursery' },
  honey: { time: 60, label: 'Honey pot' },
};

const COMPOST_CAP = 12;            // what Bloom can hold
const NEST_COMPOST_CAP = 16;       // what waits below for a dock hand
const ENRICH_COST = 3;
const SOW_COST = 4;
const WORK_COST = 8;
const DEEPEN_COST = { honey: 2, resin: 2 };

const WORK_RADIUS = 190;
const WORKS_CAP = 3;
const WORK_GAP = 150;
const WAY_CAP = 12;
const RUNNER_LOAD = 8;
const RUNNER_SPEED = 95;

const TIER_AT = [14, 22, 30];      // hands that open tiers 1, 2, 3

// An evening is a year: three ten-minute seasons and a short winter.
const SEASONS = [
  { name: 'Spring', len: 600, events: [{ t: 220, dur: 45, kind: 'rain' }] },
  { name: 'Summer', len: 600, events: [] },
  { name: 'Autumn', len: 600, events: [{ t: 300, dur: 50, kind: 'rain' }] },
  { name: 'Winter', len: 240, events: [] },
];
const SOIL_SEASON = { sunny: 'Spring', damp: 'Summer', sheltered: 'Autumn' };

// The meadow's fixed plots. Soil says which season favours what grows there.
const PLOTS = [
  { x: 790, y: 185, soil: 'sunny' },
  { x: 750, y: 445, soil: 'sheltered' },
  { x: 560, y: 330, soil: 'damp' },
  { x: 430, y: 145, soil: 'sunny' },
  { x: 285, y: 455, soil: 'damp' },
  { x: 135, y: 285, soil: 'sheltered' },
  { x: 215, y: 100, soil: 'sunny' },
  { x: 590, y: 520, soil: 'sheltered' },
  { x: 380, y: 300, soil: 'damp' },
];
const TERRACE_PLOTS = [
  { x: 120, y: 520, soil: 'sunny' },
  { x: 660, y: 90, soil: 'damp' },
];

const PROJECTS = {
  clover: { title: 'The Clover Bank', icon: '☘', needs: { nectar: 14, leaves: 10 }, perk: 'Flower patches gather 15% faster', tier: 0 },
  heap: { title: 'The Compost Heap', icon: '❦', needs: { leaves: 16, fungus: 4 }, perk: 'Every other garden harvest leaves an extra compost', tier: 0 },
  root: { title: 'The Great Root', icon: '⌇', needs: { leaves: 18, fungus: 6 }, perk: 'Two more places at the dock', tier: 0 },
  barrel: { title: 'The Rain Barrel', icon: '☂', needs: { nectar: 18, resin: 6 }, perk: 'Damp plots are favoured in every season', tier: 1 },
  terrace: { title: 'The Sun Terrace', icon: '☀', needs: { resin: 8, fungus: 6 }, perk: 'Two more plots open in the meadow', tier: 1 },
  gallery: { title: 'The Deep Gallery', icon: '⛏', needs: { resin: 10, honey: 4 }, perk: 'Room for four more chambers', tier: 1 },
  table: { title: 'The Long Table', icon: '⌓', needs: { fungus: 10, honey: 4 }, perk: 'Napping hands quietly help the dock', tier: 1 },
  royal: { title: 'The Royal Cell', icon: '♛', needs: { honey: 8, nectar: 20, fungus: 6 }, perk: 'A princess for the winter flight', tier: 3, repeat: true },
};

const NEST_GIFTS = {
  quick: { title: 'Quick tenders', text: 'Rooms work 20% faster this season' },
  deep: { title: 'A deeper pantry', text: '+8 nectar and leaf space this season' },
  warm: { title: 'Warm brood', text: 'Nurseries need one less nectar this season' },
  light: { title: 'Light loads', text: 'Dock hands carry two at a time this season' },
};
const MEADOW_GIFTS = {
  bloom: { title: 'Generous blooms', text: 'Every patch gathers 25% faster this season' },
  feet: { title: 'Lighter feet', text: 'Foragers walk 20% faster this season' },
  soil: { title: 'Rich soil', text: '+5 compost for the meadow, right now' },
  wide: { title: 'Wide patches', text: 'Every patch holds one more forager this season' },
};
const GIFT_AUTO = 75;              // an ignored gift card picks itself kindly

let SEQ = 1;
const nextId = () => SEQ++;

// ---------- construction ----------
function blankCell() {
  return { dug: false, kind: null, deep: false, batches: [], cycles: 0, glowT: 0 };
}

function newBatch() { return { active: false, progress: 0 }; }

function createGame() {
  const g = {
    v: 22,
    year: 1,
    seasonIdx: 0,
    seasonT: 0,
    time: 0,
    raining: false,
    gameOver: false,

    grid: Array.from({ length: GRID.rows }, () => Array.from({ length: GRID.cols }, blankCell)),
    plots: PLOTS.map((p, i) => ({ ...p, i })),
    sources: [],
    works: [],
    builds: [],
    ants: [],
    toasts: [],
    asks: [],

    store: { nectar: 6, leaves: 5, resin: 0, fungus: 2, honey: 0 },
    dock: { nectar: 0, leaves: 0, resin: 0 },
    nestCompost: 0,
    compost: 2,

    tier: 0,
    done: {},                 // finished one-off projects
    landmarks: [],
    project: null,
    offers: [],
    votes: { bloom: null, burrow: null },
    gift: null,
    boons: {},
    princesses: 0,
    heapToggle: false,
    longTableAcc: 0,

    flow: {},
    pinch: { key: null, scores: {}, evalT: 0, side: null, since: 0 },
    postcard: null,
    yearStats: null,
    stats: {
      births: 0, harvests: 0, honey: 0, sown: 0, enriched: 0, rooms: 0, delivered: 0,
      projects: 0, flights: 0, cmds: { bloom: 0, burrow: 0 },
      pinchT: { meadow: 0, nest: 0, anyone: 0, none: 0 }, pinchFlips: 0,
      idleSendFails: 0, antsByYear: [],
    },
  };
  for (const good of [...GOODS, 'compost']) g.flow[good] = { in: 0, out: 0, accIn: 0, accOut: 0 };

  const predug = [
    [0, 0], [1, 0], [2, 0], [3, 0], [4, 0],
    [4, 1], [3, 2], [4, 2], [5, 2], [3, 3], [4, 3], [5, 3],
  ];
  for (const [c, r] of predug) g.grid[r][c].dug = true;
  setRoom(g, 3, 3, 'garden');
  setRoom(g, 5, 3, 'nursery');
  // One beat before the payoff: the first mushroom and the first birth
  // arrive within seconds, so the loop teaches itself by moving.
  g.grid[3][3].batches[0] = { active: true, progress: 24 };
  g.grid[3][5].batches[0] = { active: true, progress: 82 };

  // Four patches of nine plots. Nectar is the scarce lane (every hand costs
  // two), so the near flowers are a little richer.
  addPatch(g, 0, 'nectar', 2);
  addPatch(g, 1, 'leaf', 1);
  addPatch(g, 2, 'nectar', 1);
  addPatch(g, 3, 'leaf', 1);

  // Eight hands: three foraging, garden + nursery tenders, one on the dock,
  // and two napping on the doorstep — so each player's first tap is the
  // central decision of the game.
  const s = g.sources;
  for (const id of [s[0].id, s[1].id, s[2].id]) {
    const a = newAnt(g, 'out');
    a.job = { kind: 'patch', id };
    a.x = DOCK_POINT.x - 20 - Math.random() * 40;
    a.y = DOCK_POINT.y + (Math.random() - 0.5) * 50;
    a.state = 'toPatch';
  }
  for (const [c, r] of [[3, 3], [5, 3]]) {
    const a = newAnt(g, 'in');
    a.job = { kind: 'room', c, r };
    a.x = c + 0.5; a.y = r + 0.5; a.state = 'tend';
  }
  const dock = newAnt(g, 'in');
  dock.job = { kind: 'dock' };
  dock.x = 0.5; dock.y = 0.5; dock.state = 'dockTop';
  newAnt(g, 'door');
  newAnt(g, 'door');

  g.yearStats = freshYear(g);
  startProject(g, 'clover', true);
  beginGift(g);
  return g;
}

function freshYear(g) {
  return {
    handsFrom: g.ants.length, sown: 0, enriched: 0, rooms: 0, landmarks: [], princesses: 0,
    harvests: 0, births: 0,
  };
}

function newAnt(g, side) {
  const a = {
    id: nextId(), side, state: side === 'door' ? 'nap' : 'idle', job: null,
    x: side === 'out' ? DOCK_POINT.x : ENTRANCE.c + 0.5, y: side === 'out' ? DOCK_POINT.y : ENTRANCE.r + 0.5,
    path: [], carry: null, load: 0, timer: 0, dropId: null, napT: 0, wx: 0, wy: 0, wt: 0,
  };
  g.ants.push(a);
  return a;
}

function setRoom(g, c, r, kind) {
  const cell = g.grid[r][c];
  cell.dug = true;
  cell.kind = kind;
  cell.deep = false;
  cell.batches = [newBatch()];
  cell.glowT = 2;
}

function addPatch(g, plotIndex, type, rich) {
  const plot = g.plots[plotIndex];
  const src = {
    id: nextId(), plot: plotIndex, type, rich: rich || 1,
    x: plot.x, y: plot.y, soil: plot.soil, sproutT: 0,
  };
  plot.taken = src.id;
  g.sources.push(src);
  return src;
}

// ---------- small helpers ----------
function season(g) { return SEASONS[g.seasonIdx]; }
function isWinter(g) { return season(g).name === 'Winter'; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function span(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function sourceById(g, id) { return g.sources.find(s => s.id === id) || null; }
function sourceGood(src) { return src.type === 'leaf' ? 'leaves' : src.type; }
// Only problems with your own action, and the few shared moments worth
// stopping for, are marked to be shown; the rest are a quiet log.
function toast(g, msg, bad, role, important) {
  g.toasts.push({ id: nextId(), msg, bad: !!bad, role: role || 'all', important: !!(bad || important) });
  if (g.toasts.length > 12) g.toasts.shift();
}
function flowIn(g, good, n) { if (g.flow[good]) g.flow[good].accIn += n; }
function flowOut(g, good, n) { if (g.flow[good]) g.flow[good].accOut += n; }

function tierOf(hands) { let t = 0; while (t < TIER_AT.length && hands >= TIER_AT[t]) t++; return t; }
function nextTierAt(g) { return TIER_AT[g.tier] || null; }
function roomCap(g) { return [4, 6, 8, 10][g.tier] + (g.done.gallery ? 3 : 0); }
function dockCap(g) { return (g.tier >= 1 ? 3 : 2) + (g.done.root ? 2 : 0); }
function broodNectar(g) { return Math.max(1, 2 + 2 * g.tier - (g.boons.warm ? 1 : 0)); }

function pantryCaps(g) {
  const extra = g.boons.deep ? 8 : 0;
  return {
    nectar: 12 + 4 * g.tier + extra,
    leaves: 12 + 4 * g.tier + extra,
    resin: g.tier >= 1 ? 10 + 2 * g.tier : 0,
    fungus: 6 + 2 * g.tier,
    honey: g.tier >= 1 ? 8 : 0,
  };
}

function countKind(g, kind) {
  let n = 0;
  for (const row of g.grid) for (const cell of row) if (cell.kind === kind) n++;
  return n;
}
function roomCount(g) {
  let n = 0;
  for (const row of g.grid) for (const cell of row) if (cell.kind) n++;
  return n;
}
function roomCells(g) {
  const out = [];
  for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) {
    if (g.grid[r][c].kind) out.push({ c, r, cell: g.grid[r][c] });
  }
  return out;
}

function napping(g) { return g.ants.filter(a => a.side === 'door'); }
function jobIs(a, kind) { return a.job && a.job.kind === kind; }
function foragersOn(g, id) { return g.ants.filter(a => jobIs(a, 'patch') && a.job.id === id); }
function tendersOf(g, c, r) { return g.ants.filter(a => jobIs(a, 'room') && a.job.c === c && a.job.r === r); }
function dockHands(g) { return g.ants.filter(a => jobIs(a, 'dock')); }
function presentTenders(g, c, r) {
  return tendersOf(g, c, r).filter(a => a.side === 'in' && a.state === 'tend').length;
}

// ---------- meadow ----------
function hedged(g, src) { return g.works.some(w => w.kind === 'hedge' && span(w, src) <= WORK_RADIUS); }
function stationFor(g, src) {
  return g.works.find(w => w.kind === 'waystation' && span(w, src) <= WORK_RADIUS
    && wayTotal(w) < WAY_CAP) || null;
}
function wayTotal(w) { return w.store.nectar + w.store.leaves + w.store.resin; }
function workById(g, id) { return g.works.find(w => w.id === id) || null; }

function patchSlots(g, src) {
  return src.rich + 1 + (hedged(g, src) ? 1 : 0) + (g.boons.wide ? 1 : 0);
}

function sourceFavored(g, src) {
  if (isWinter(g)) return false;
  if (src.soil === 'damp' && (g.raining || g.done.barrel)) return true;
  return SOIL_SEASON[src.soil] === season(g).name;
}

// What one trip carries and how long the gathering takes. Crowding shares a
// patch's output: k foragers together gather CROWD_TOTAL[k] times as fast as
// one, so spreading out beats piling up until a good lives on one patch only.
function crowdShare(k) {
  if (k <= 1) return 1;
  return k / CROWD_TOTAL[Math.min(k, CROWD_TOTAL.length - 1)];
}
function gatherBase(g, src) {
  let t = GATHER_TIME[src.rich];
  if (sourceFavored(g, src)) t *= 0.6;
  if (hedged(g, src)) t *= 0.8;
  if (g.boons.bloom) t *= 0.75;
  if (src.type === 'nectar' && g.done.clover) t *= 0.85;
  return t / ((g.tune && g.tune.meadow) || 1);
}
function gatherSeconds(g, src) {
  return gatherBase(g, src) * crowdShare(foragersOn(g, src.id).length);
}
function tripLoad() { return 1; }

function foragerSpeed(g) {
  const sn = season(g).name;
  return FORAGER_SPEED * (sn === 'Summer' ? 1.12 : 1) * (g.raining ? 0.9 : 1) * (g.boons.feet ? 1.2 : 1);
}

// Goods a minute a patch would send home with its current crew — the number
// the meadow is judged by, and what the bot reads.
function patchRate(g, src, extra = 0) {
  const k = foragersOn(g, src.id).length + extra;
  if (k <= 0 || src.sproutT > 0) return 0;
  const near = g.works.find(w => w.kind === 'waystation' && span(w, src) <= WORK_RADIUS);
  const walk = 2 * span(src, near || DOCK_POINT) / foragerSpeed(g);
  return k * tripLoad(src) * 60 / (walk + gatherBase(g, src) * crowdShare(k));
}

function placeWorkProblem(g, kind, x, y) {
  if (!['waystation', 'hedge'].includes(kind)) return 'That is not something Bloom can build.';
  if (g.tier < 2) return `Meadow works open at ${TIER_AT[1]} hands.`;
  if (g.works.length >= WORKS_CAP) return `The meadow holds ${WORKS_CAP} works.`;
  if (x < 60 || y < 45 || x > WORLD.w - 90 || y > WORLD.h - 45) return 'Too close to the edge of the meadow.';
  if (span({ x, y }, DOCK_POINT) < 120) return 'The dock already gathers everything here.';
  if (g.plots.some(p => span(p, { x, y }) < 40)) return 'That spot is a plot — build between them.';
  if (g.works.some(w => span(w, { x, y }) < WORK_GAP)) return 'Too close to another work.';
  return null;
}

function updateWorks(g, dt) {
  for (const w of g.works) {
    if (w.kind !== 'waystation') continue;
    const run = w.runner;
    if (run.state === 'idle') {
      run.x = w.x; run.y = w.y;
      w.waitT = wayTotal(w) > 0 ? (w.waitT || 0) + dt : 0;
      if (wayTotal(w) >= RUNNER_LOAD || (wayTotal(w) > 0 && w.waitT > 8)) {
        for (const good of RAW) {
          const take = Math.min(w.store[good], RUNNER_LOAD - totalCarry(run.carry));
          w.store[good] -= take;
          run.carry[good] += take;
        }
        run.state = 'toDock';
      }
    } else if (run.state === 'toDock') {
      if (moveToward(run, DOCK_POINT.x, DOCK_POINT.y, RUNNER_SPEED, dt, 4)) {
        for (const good of RAW) {
          const put = Math.min(run.carry[good], dockFree(g, good));
          run.carry[good] -= put;
          g.dock[good] += put;
          g.stats.delivered += put;
        }
        if (totalCarry(run.carry) === 0) run.state = 'back';
      }
    } else if (run.state === 'back') {
      if (moveToward(run, w.x, w.y, RUNNER_SPEED, dt, 4)) run.state = 'idle';
    }
  }
}
function totalCarry(c) { return c ? (c.nectar || 0) + (c.leaves || 0) + (c.resin || 0) : 0; }

// ---------- movement ----------
function moveToward(a, tx, ty, speed, dt, snap) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy);
  if (d <= snap || speed * dt >= d) { a.x = tx; a.y = ty; return true; }
  a.x += dx / d * speed * dt;
  a.y += dy / d * speed * dt;
  return false;
}
function cellOf(x, y) {
  return { c: clamp(Math.floor(x), 0, GRID.cols - 1), r: clamp(Math.floor(y), 0, GRID.rows - 1) };
}
function passable(g, c, r) {
  return c >= 0 && r >= 0 && c < GRID.cols && r < GRID.rows && g.grid[r][c].dug;
}
function bfs(g, start, goal) {
  const key = (c, r) => r * GRID.cols + c;
  const prev = new Map([[key(start.c, start.r), null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    if (cur.c === goal.c && cur.r === goal.r) {
      const path = [];
      for (let p = cur; p; p = prev.get(key(p.c, p.r))) path.unshift(p);
      path.shift();
      return path;
    }
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = cur.c + dc, r = cur.r + dr;
      if (!passable(g, c, r) || prev.has(key(c, r))) continue;
      prev.set(key(c, r), cur);
      queue.push({ c, r });
    }
  }
  return null;
}
function routeTo(g, a, target) {
  a.path = bfs(g, cellOf(a.x, a.y), target) || [];
}
function followPath(a, dt, speed) {
  if (!a.path.length) return true;
  const p = a.path[0];
  if (moveToward(a, p.c + 0.5, p.r + 0.5, speed, dt, 0.06)) a.path.shift();
  return a.path.length === 0;
}

function dockFree(g, good) { return Math.max(0, DOCK_LANE - (g.dock[good] || 0)); }
function dockTotal(g) { return g.dock.nectar + g.dock.leaves + g.dock.resin; }

// ---------- foragers ----------
function toDoorstep(g, a) {
  a.side = 'door';
  a.state = 'nap';
  a.job = null;
  a.path = [];
  a.carry = null;
  a.load = 0;
  a.napT = 0;
}

function deliver(g, a) {
  if (!a.carry) return true;
  const put = Math.min(a.load, dockFree(g, a.carry));
  if (put <= 0) return false;
  g.dock[a.carry] += put;
  g.stats.delivered += put;
  a.load -= put;
  if (a.load <= 0) { a.carry = null; a.load = 0; }
  return !a.carry;
}

function updateOutside(g, a, dt) {
  const speed = foragerSpeed(g);
  const src = jobIs(a, 'patch') ? sourceById(g, a.job.id) : null;
  if (a.state !== 'home' && (!src || isWinter(g))) {
    // Recalled, moved to a vanished patch, or winter: head for the dock.
    a.state = 'home';
  }
  switch (a.state) {
    case 'toPatch':
      if (a.carry) { a.state = 'toDrop'; break; }
      if (moveToward(a, src.x + (a.id % 5 - 2) * 4, src.y + (a.id % 3 - 1) * 4, speed, dt, 3)) {
        a.state = 'gather';
        a.timer = gatherSeconds(g, src);
        a.gatherFor = src.id;
      }
      break;
    case 'gather':
      if (a.gatherFor !== src.id) { a.state = 'toPatch'; break; }
      a.timer -= dt;
      if (a.timer <= 0) {
        a.carry = sourceGood(src);
        a.load = tripLoad(src);
        const st = stationFor(g, src);
        a.dropId = st ? st.id : null;
        a.state = 'toDrop';
      }
      break;
    case 'toDrop': {
      const st = a.dropId ? workById(g, a.dropId) : null;
      const drop = st || DOCK_POINT;
      if (!moveToward(a, drop.x, drop.y, speed * 1.05, dt, 4)) break;
      if (st) {
        const room = Math.max(0, WAY_CAP - wayTotal(st));
        const put = Math.min(room, a.load);
        st.store[a.carry] += put;
        a.load -= put;
        if (a.load <= 0) { a.carry = null; a.load = 0; }
        a.dropId = null;
        if (a.carry) break;            // station filled while walking: carry on to the dock
      } else if (!deliver(g, a)) {
        a.state = 'waitDock';
        break;
      }
      a.state = 'toPatch';
      break;
    }
    case 'waitDock':
      if (deliver(g, a)) a.state = 'toPatch';
      else wander(a, dt);
      break;
    case 'home':
      if (!moveToward(a, DOCK_POINT.x, DOCK_POINT.y, speed * 1.05, dt, 4)) break;
      if (a.carry) deliver(g, a);
      a.carry = null; a.load = 0;
      if (a.job && a.job.kind !== 'patch') {
        // Sent into the nest from the meadow: go down and start there.
        const target = a.job;
        a.side = 'in';
        a.x = ENTRANCE.c + 0.5; a.y = ENTRANCE.r + 0.5;
        a.state = target.kind === 'dock' ? 'dockUp' : 'toRoom';
        routeTo(g, a, target.kind === 'dock' ? ENTRANCE : { c: target.c, r: target.r });
      } else if (jobIs(a, 'patch') && isWinter(g)) {
        // Winter: foragers come home and keep the rooms company.
        a.side = 'in';
        a.x = ENTRANCE.c + 0.5; a.y = ENTRANCE.r + 0.5;
        a.state = 'company';
      } else if (jobIs(a, 'patch') && src) {
        a.state = 'toPatch';
      } else {
        toDoorstep(g, a);
      }
      break;
    default:
      a.state = 'toPatch';
  }
}

function wander(a, dt) {
  a.wt -= dt;
  if (a.wt <= 0) {
    a.wt = 1.5 + Math.random() * 2;
    a.wx = DOCK_POINT.x - 40 - Math.random() * 60;
    a.wy = DOCK_POINT.y + (Math.random() - 0.5) * 80;
  }
  moveToward(a, a.wx, a.wy, 30, dt, 3);
}

// ---------- nest hands ----------
function haulLoad(g) { return 1 + (g.tier >= 2 ? 1 : 0) + (g.boons.light ? 1 : 0); }

function pantryFree(g, good) {
  return Math.max(0, (pantryCaps(g)[good] || 0) - g.store[good] - incoming(g, good));
}
function incoming(g, good) {
  let n = 0;
  for (const a of g.ants) if (a.carry && typeof a.carry === 'object') n += a.carry[good] || 0;
  return n;
}

function pickHaul(g, n) {
  const caps = pantryCaps(g);
  const carry = { nectar: 0, leaves: 0, resin: 0, compost: 0 };
  const order = RAW.filter(good => g.dock[good] > 0 && pantryFree(g, good) > 0)
    .sort((x, y) => g.store[x] / Math.max(1, caps[x]) - g.store[y] / Math.max(1, caps[y]));
  for (const good of order) {
    const take = Math.min(n, g.dock[good], pantryFree(g, good));
    g.dock[good] -= take;
    carry[good] += take;
    n -= take;
    if (n <= 0) break;
  }
  return carry;
}

function updateInside(g, a, dt) {
  // Bloom's winter guests and anyone whose job ended walk back out.
  if (a.state === 'company') {
    if (!isWinter(g) || !jobIs(a, 'patch')) {
      routeTo(g, a, ENTRANCE);
      a.state = 'leaveOut';
    } else wanderInside(g, a, dt);
    return;
  }
  if (a.state === 'leaveOut') {
    if (followPath(a, dt, IN_SPEED)) {
      if (jobIs(a, 'patch')) {
        a.side = 'out'; a.x = DOCK_POINT.x; a.y = DOCK_POINT.y; a.state = 'toPatch';
      } else toDoorstep(g, a);
    }
    return;
  }
  if (!a.job) {
    if (a.state !== 'leaving') { routeTo(g, a, ENTRANCE); a.state = 'leaving'; }
    if (followPath(a, dt, IN_SPEED)) toDoorstep(g, a);
    return;
  }

  if (jobIs(a, 'room')) {
    const cell = g.grid[a.job.r] && g.grid[a.job.r][a.job.c];
    if (!cell || !cell.kind) { a.job = null; return; }
    if (a.state === 'tend') {
      a.wt -= dt;
      if (a.wt <= 0) {
        a.wt = 0.8 + Math.random();
        a.wx = a.job.c + 0.3 + Math.random() * 0.4;
        a.wy = a.job.r + 0.3 + Math.random() * 0.4;
      }
      moveToward(a, a.wx || a.x, a.wy || a.y, 0.35, dt, 0.02);
      return;
    }
    if (a.state !== 'toRoom') { routeTo(g, a, { c: a.job.c, r: a.job.r }); a.state = 'toRoom'; }
    if (followPath(a, dt, IN_SPEED)) a.state = 'tend';
    return;
  }

  if (jobIs(a, 'dock')) {
    switch (a.state) {
      case 'dockTop': {
        if (a.carry && a.carry.compost) {
          const put = Math.min(a.carry.compost, COMPOST_CAP - g.compost);
          g.compost += put;
          a.carry.compost -= put;
          g.nestCompost += a.carry.compost;   // no room up top: it waits below
          flowIn(g, 'compost', put);
        }
        a.carry = null;
        a.timer = (a.timer || 0) - dt;
        if (a.timer > 0) break;
        const carry = pickHaul(g, haulLoad(g));
        const wantsCompost = g.nestCompost > 0 && g.compost < COMPOST_CAP;
        if (totalCarry(carry) > 0 || wantsCompost) {
          a.carry = carry;
          routeTo(g, a, HEARTH);
          a.state = 'dockDown';
        } else {
          a.timer = 0.5;
          a.x = ENTRANCE.c + 0.5 + Math.sin(g.time + a.id) * 0.15;
        }
        break;
      }
      case 'dockDown':
        if (!followPath(a, dt, IN_SPEED)) break;
        if (a.carry) {
          for (const good of RAW) {
            if (!a.carry[good]) continue;
            g.store[good] += a.carry[good];
            flowIn(g, good, a.carry[good]);
          }
        }
        {
          const up = Math.min(haulLoad(g), g.nestCompost, Math.max(0, COMPOST_CAP - g.compost));
          g.nestCompost -= up;
          a.carry = up > 0 ? { nectar: 0, leaves: 0, resin: 0, compost: up } : null;
        }
        routeTo(g, a, ENTRANCE);
        a.state = 'dockUp';
        break;
      case 'dockUp':
        if (followPath(a, dt, IN_SPEED)) { a.state = 'dockTop'; a.timer = 0.4; }
        break;
      default:
        routeTo(g, a, ENTRANCE);
        a.state = 'dockUp';
    }
  }
}

function wanderInside(g, a, dt) {
  a.wt -= dt;
  if (a.wt <= 0 || !a.path.length) {
    if (a.wt <= 0) {
      a.wt = 2 + Math.random() * 3;
      const rooms = roomCells(g);
      const pick = rooms.length ? rooms[Math.floor(Math.random() * rooms.length)] : HEARTH;
      routeTo(g, a, { c: pick.c, r: pick.r });
    }
  }
  if (a.path.length) followPath(a, dt, 1.1);
}

// ---------- rooms ----------
function adjacent(g, c, r, test) {
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dc && !dr) continue;
    const nc = c + dc, nr = r + dr;
    if (nc < 0 || nr < 0 || nc >= GRID.cols || nr >= GRID.rows) continue;
    if (test(g.grid[nr][nc])) n++;
  }
  return n;
}
function roomBonus(g, cell, c, r) {
  const gardens = adjacent(g, c, r, o => o.kind === 'garden');
  if (cell.kind === 'garden') return Math.min(0.3, gardens * 0.1);
  if (cell.kind === 'honey') return Math.min(0.3, adjacent(g, c, r, o => o.kind === 'nursery') * 0.1);
  const byHearth = Math.max(Math.abs(c - HEARTH.c), Math.abs(r - HEARTH.r)) <= 1;
  return Math.min(0.5, gardens * 0.18 + (byHearth ? 0.15 : 0));
}
function companyBonus(g) {
  if (!isWinter(g)) return 0;
  const guests = g.ants.filter(a => a.state === 'company').length;
  return 0.3 * clamp(guests / Math.max(1, roomCount(g)), 0, 1);
}
function roomPace(g, cell, c, r) {
  return (1 + roomBonus(g, cell, c, r)) * (g.boons.quick ? 1.2 : 1) * (1 + companyBonus(g))
    * ((g.tune && g.tune.nest) || 1);
}

// Brood grows hungrier and slower with each tier, so growth accelerates
// gently instead of compounding.
function roomTime(g, kind) {
  return kind === 'nursery' ? ROOM.nursery.time * (1 + 0.5 * g.tier) : ROOM[kind].time;
}

// Every room takes a second tender who speeds it by half, so a hand in the
// meadow is always a hand not quickening a room — the split is a real trade.
// A deepened room runs two batches, each with up to two tenders.
const SECOND_TENDER = 1.5;
function roomSlots(cell) { return cell.deep ? 4 : 2; }
function batchCrew(cell, present, i) {
  const n = cell.batches.length;
  return Math.floor(present / n) + (i < present % n ? 1 : 0);
}

function recipe(g, kind) {
  if (kind === 'garden') return { leaves: 1 };
  if (kind === 'nursery') return { nectar: broodNectar(g), fungus: 1 };
  return { nectar: 3 };
}

// Why a batch is not running, or null. The pinch reads this.
function roomBlock(g, cell, i) {
  if (batchCrew(cell, presentTenders(g, cellC(g, cell), cellR(g, cell)), i) < 1) return 'tender';
  const caps = pantryCaps(g);
  if (cell.kind === 'garden') {
    if (g.store.fungus >= caps.fungus) return 'space:fungus';
  }
  if (cell.kind === 'honey' && g.store.honey >= caps.honey) return 'space:honey';
  const need = recipe(g, cell.kind);
  for (const good of Object.keys(need)) if (g.store[good] < need[good]) return good;
  return null;
}
// Cells know their own coordinates through a cache filled each tick.
function cellC(g, cell) { return cell._c; }
function cellR(g, cell) { return cell._r; }

function updateRooms(g, dt) {
  for (const { c, r, cell } of roomCells(g)) {
    cell._c = c; cell._r = r;
    cell.glowT = Math.max(0, cell.glowT - dt);
    const tenders = presentTenders(g, c, r);
    cell.batches.forEach((b, i) => {
      if (!b.active) {
        if (roomBlock(g, cell, i)) return;
        const need = recipe(g, cell.kind);
        for (const good of Object.keys(need)) { g.store[good] -= need[good]; flowOut(g, good, need[good]); }
        b.active = true;
        b.progress = 0;
        return;
      }
      const crew = batchCrew(cell, tenders, i);
      if (crew < 1) return;              // a batch only runs with someone in the room
      b.progress += dt * roomPace(g, cell, c, r) * (crew >= 2 ? SECOND_TENDER : 1);
      if (b.progress < roomTime(g, cell.kind)) return;
      if (cell.kind === 'garden' && g.store.fungus >= pantryCaps(g).fungus) { b.progress = roomTime(g, 'garden'); return; }
      if (cell.kind === 'honey' && g.store.honey >= pantryCaps(g).honey) { b.progress = roomTime(g, 'honey'); return; }
      b.active = false;
      b.progress = 0;
      cell.cycles++;
      cell.glowT = 2.5;
      finishBatch(g, cell, c, r);
    });
  }
}

function finishBatch(g, cell, c, r) {
  if (cell.kind === 'garden') {
    g.store.fungus++;
    flowIn(g, 'fungus', 1);
    let compost = 1;
    if (g.done.heap) { g.heapToggle = !g.heapToggle; if (g.heapToggle) compost++; }
    // Compost never blocks a garden: what nobody can carry up returns to the soil.
    g.nestCompost = Math.min(NEST_COMPOST_CAP, g.nestCompost + compost);
    g.stats.harvests++;
    g.yearStats.harvests++;
  } else if (cell.kind === 'honey') {
    g.store.honey++;
    flowIn(g, 'honey', 1);
    g.stats.honey++;
  } else {
    // A new hand walks up to the doorstep and naps in the sun.
    const a = newAnt(g, 'door');
    a.bornAt = g.time;
    g.stats.births++;
    g.yearStats.births++;
    checkTier(g);
  }
}

function checkTier(g) {
  const t = tierOf(g.ants.length);
  while (g.tier < t) {
    g.tier++;
    if (g.tier === 1) {
      // Resin arrives: a wild pine takes an open plot.
      const open = g.plots.filter(p => !p.taken);
      const plot = open.sort((a, b) => span(a, DOCK_POINT) - span(b, DOCK_POINT))[0];
      if (plot) addPatch(g, plot.i, 'resin', 1);
      toast(g, `${TIER_AT[0]} hands! A wild pine grows in the meadow 🟠 — honey pots and a third dock place open.`, false, 'all', true);
    } else if (g.tier === 2) {
      toast(g, `${TIER_AT[1]} hands! Meadow works and deeper rooms open.`, false, 'all', true);
    } else if (g.tier === 3) {
      toast(g, `${TIER_AT[2]} hands! The Royal Cell can be built — a princess for the winter flight ♛`, false, 'all', true);
      if (!g.project && !g.offers.includes('royal')) g.offers = offerDeck(g);
    }
  }
}

// ---------- the project ----------
function scaledNeeds(g, key) {
  const def = PROJECTS[key];
  const scale = 1 + 0.25 * (g.year - 1) + (key === 'royal' ? 0.25 * g.princesses : 0);
  const out = {};
  for (const good of Object.keys(def.needs)) out[good] = Math.round(def.needs[good] * scale);
  return out;
}

function startProject(g, key, quiet) {
  g.project = { key, needs: scaledNeeds(g, key), got: {} };
  for (const good of Object.keys(g.project.needs)) g.project.got[good] = 0;
  g.offers = [];
  g.votes = { bloom: null, burrow: null };
  if (!quiet) toast(g, `Together you begin ${PROJECTS[key].title} ${PROJECTS[key].icon}`, false, 'all');
}

function offerDeck(g) {
  const keys = Object.keys(PROJECTS).filter(k => PROJECTS[k].tier <= g.tier && (PROJECTS[k].repeat || !g.done[k]));
  // Needs must be goods this colony can make by now.
  const ok = keys.filter(k => Object.keys(PROJECTS[k].needs).every(good =>
    !['resin', 'honey'].includes(good) || g.tier >= 1));
  const pick = [];
  if (ok.includes('royal')) pick.push('royal');
  const rest = ok.filter(k => k !== 'royal');
  while (pick.length < 3 && rest.length) pick.push(rest.splice((g.stats.projects * 7 + pick.length * 3) % rest.length, 1)[0]);
  return pick;
}

// The sink that never fills: anything the pantry can spare flows in by
// itself. Rooms are served first, so only goods above half their space go.
function updateProject(g, dt) {
  const p = g.project;
  if (!p) return;
  p.acc = (p.acc || 0) + dt;
  if (p.acc < 0.6) return;
  p.acc = 0;
  const caps = pantryCaps(g);
  for (const good of Object.keys(p.needs)) {
    if (p.got[good] >= p.needs[good]) continue;
    const keep = isWinter(g) ? Math.max(2, Math.ceil(caps[good] / 5)) : Math.ceil(caps[good] / 2);
    if (g.store[good] > keep) {
      g.store[good]--;
      p.got[good]++;
      flowOut(g, good, 1);
    }
  }
  if (Object.keys(p.needs).every(good => p.got[good] >= p.needs[good])) finishProject(g);
}

function finishProject(g) {
  const key = g.project.key;
  const def = PROJECTS[key];
  g.stats.projects++;
  g.yearStats.landmarks.push(def.title);
  g.landmarks.push({ key, year: g.year, n: g.landmarks.filter(l => l.key === key).length });
  if (key === 'royal') {
    g.princesses++;
    g.yearStats.princesses++;
  } else {
    g.done[key] = true;
  }
  if (key === 'terrace') {
    for (const p of TERRACE_PLOTS) g.plots.push({ ...p, i: g.plots.length });
  }
  toast(g, `${def.icon} ${def.title} is finished — ${def.perk.toLowerCase()}.`, false, 'all', true);
  g.project = null;
  g.offers = offerDeck(g);
  g.votes = { bloom: null, burrow: null };
}

// ---------- season gifts ----------
function beginGift(g) {
  const sn = season(g).name;
  if (sn === 'Winter') { g.gift = null; return; }
  const chooser = sn === 'Summer' ? 'burrow' : 'bloom';
  const deck = chooser === 'bloom' ? NEST_GIFTS : MEADOW_GIFTS;
  const keys = Object.keys(deck);
  const start = (g.year * 3 + g.seasonIdx) % keys.length;
  const options = [keys[start], keys[(start + 1 + (g.year % 2)) % keys.length]];
  // The card arrives a little into the season, and much later in a brand-new
  // colony's first spring, so a new pair learns the basics before any choice
  // is asked of them. A negative t is "not shown yet".
  const firstSpring = g.year === 1 && g.seasonIdx === 0;
  g.gift = { chooser, forHalf: chooser === 'bloom' ? 'nest' : 'meadow', options, t: firstSpring ? -240 : -20 };
}

function chooseGift(g, key, by) {
  const gift = g.gift;
  if (!gift || gift.t < 0 || !gift.options.includes(key)) return;
  const deck = gift.forHalf === 'nest' ? NEST_GIFTS : MEADOW_GIFTS;
  g.boons[key] = true;
  if (key === 'soil') { const n = Math.min(5, COMPOST_CAP - g.compost); g.compost += n; flowIn(g, 'compost', n); }
  toast(g, `${by === 'auto' ? 'The season chose' : (gift.chooser === 'bloom' ? 'Bloom' : 'Burrow') + ' chose'} a gift for the ${gift.forHalf}: ${deck[key].title}.`, false, gift.chooser === 'bloom' ? 'burrow' : 'bloom', true);
  g.gift = null;
}

// ---------- the pinch ----------
// One soft line, the same on both screens, naming the stage that has waited
// longest lately and whose move it is.
const PINCH_TEXT = {
  'short:nectar': ['meadow', '🍯 Nectar is thin — the meadow\'s move.'],
  'short:leaves': ['meadow', '🍃 Leaves are thin — the meadow\'s move.'],
  'short:resin': ['meadow', '🟠 Resin is thin — the meadow\'s move.'],
  'short:fungus': ['nest', '🍄 Nurseries are waiting for mushrooms — the nest\'s move.'],
  'short:honey': ['nest', '🍯✦ Honey is short — the nest\'s move.'],
  dock: ['nest', '📦 Goods are queueing at the dock — the nest\'s move.'],
  'full:nectar': ['nest', '🍯 The pantry is brimming with nectar — the nest\'s move.'],
  'full:leaves': ['nest', '🍃 The pantry is brimming with leaves — the nest\'s move.'],
  'full:resin': ['nest', '🟠 Resin is piling up — the nest\'s move.'],
  'full:fungus': ['nest', '🍄 Mushrooms fill the pantry — the nest\'s move.'],
  compost: ['meadow', '🟤 Compost is piling up — the meadow\'s move.'],
  untended: ['nest', '⌂ A room is resting without a tender — the nest\'s move.'],
  nap: ['anyone', '💤 Hands are napping on the doorstep — anyone\'s move.'],
};

function pinchConditions(g) {
  const on = new Set();
  if (isWinter(g)) return on;
  const caps = pantryCaps(g);
  for (const { c, r, cell } of roomCells(g)) {
    cell._c = c; cell._r = r;
    const tenders = tendersOf(g, c, r).length;
    if (tenders === 0) { on.add('untended'); continue; }
    cell.batches.forEach((b, i) => {
      if (b.active || batchCrew(cell, tenders, i) < 1) return;
      const why = roomBlock(g, cell, i);
      if (!why || why === 'tender') return;
      if (why.startsWith('space:')) on.add('full:' + why.slice(6));
      else on.add('short:' + why);
    });
  }
  // A lane backed up behind a full pantry is a full pantry, not a dock crew
  // problem; only a queue the pantry could take is the dock's.
  if (RAW.some(good => g.dock[good] >= DOCK_LANE - 2 && g.store[good] < caps[good] - 1)) on.add('dock');
  for (const good of ['nectar', 'leaves', 'resin']) {
    if (caps[good] && g.store[good] >= caps[good] && !(g.project && g.project.needs[good] > (g.project.got[good] || 0))) on.add('full:' + good);
  }
  if (g.compost >= COMPOST_CAP) on.add('compost');
  if (napping(g).some(a => a.napT > 6)) on.add('nap');
  return on;
}

function updatePinch(g, dt) {
  const p = g.pinch;
  p.evalT += dt;
  if (p.evalT < 0.5) {
    g.stats.pinchT[p.key ? pinchSide(g, p.key) : 'none'] += dt;
    return;
  }
  const step = p.evalT;
  p.evalT = 0;
  const on = pinchConditions(g);
  const decay = Math.exp(-step / 20);
  for (const k of Object.keys(PINCH_TEXT)) {
    p.scores[k] = (p.scores[k] || 0) * decay + (on.has(k) ? step : 0);
  }
  let best = null;
  for (const k of Object.keys(PINCH_TEXT)) {
    if (!on.has(k) && p.scores[k] < 6) continue;
    if (p.scores[k] < 2) continue;
    if (!best || p.scores[k] > p.scores[best]) best = k;
  }
  if (best !== p.key) {
    p.key = best;
  }
  const side = p.key ? pinchSide(g, p.key) : 'none';
  if (side === 'meadow' || side === 'nest') {
    if (p.side && p.side !== side) g.stats.pinchFlips++;
    p.side = side;
  }
  g.stats.pinchT[side] += step;
}

// ---------- flows ----------
function updateFlows(g, dt) {
  g.flowT = (g.flowT || 0) + dt;
  if (g.flowT < 5) return;
  const k = 60 / g.flowT;
  g.flowT = 0;
  for (const f of Object.values(g.flow)) {
    f.in = f.in * 0.7 + f.accIn * k * 0.3;
    f.out = f.out * 0.7 + f.accOut * k * 0.3;
    f.accIn = 0;
    f.accOut = 0;
  }
}

// ---------- seasons ----------
function updateWeather(g) {
  g.raining = season(g).events.some(ev => ev.kind === 'rain' && g.seasonT >= ev.t && g.seasonT < ev.t + ev.dur);
}

function applySeasonStart(g) {
  g.boons = {};
  const sn = season(g).name;
  if (sn === 'Winter') {
    toast(g, '❄ Winter — the foragers come home and keep the rooms company. Pour what you can into the project.', false, 'all');
  }
  if (sn === 'Spring') endYear(g);
  beginGift(g);
}

function endYear(g) {
  const ys = g.yearStats;
  const flights = g.princesses;
  g.stats.flights += flights;
  g.postcard = {
    id: nextId(),
    year: g.year,
    handsFrom: ys.handsFrom,
    handsTo: g.ants.length,
    births: ys.births,
    harvests: ys.harvests,
    sown: ys.sown,
    enriched: ys.enriched,
    rooms: ys.rooms,
    landmarks: ys.landmarks.slice(),
    princesses: flights,
    verdict: flights === 0 ? 'wintered well' : (flights === 1 ? 'one princess flew' : `${flights} princesses flew`),
    meadow: g.sources.map(s => ({ x: s.x, y: s.y, t: s.type, r: s.rich })),
    nest: roomCells(g).map(({ c, r, cell }) => ({ c, r, k: cell.kind })),
  };
  if (flights) toast(g, `♛ ${flights === 1 ? 'A princess takes' : flights + ' princesses take'} flight over the meadow.`, false, 'all', true);
  g.princesses = 0;
  g.stats.antsByYear.push(g.ants.length);
  g.year++;
  g.yearStats = freshYear(g);
  if (g.project) {
    // The deck grows a little hungrier each year; a project in progress keeps
    // what it has.
    const needs = scaledNeeds(g, g.project.key);
    for (const good of Object.keys(needs)) g.project.needs[good] = Math.max(g.project.needs[good], needs[good]);
  }
}

// ---------- tick ----------
function tick(g, dt) {
  if (g.gameOver) return;
  g.time += dt;
  g.seasonT += dt;
  if (g.seasonT >= season(g).len) {
    g.seasonT -= season(g).len;
    g.seasonIdx = (g.seasonIdx + 1) % SEASONS.length;
    applySeasonStart(g);
  }
  updateWeather(g);
  if (g.gift) {
    g.gift.t += dt;
    if (g.gift.t >= GIFT_AUTO) chooseGift(g, g.gift.options[0], 'auto');
  }
  for (const src of g.sources) if (src.sproutT > 0) src.sproutT = Math.max(0, src.sproutT - dt);
  for (const b of g.builds.slice()) {
    b.t -= dt;
    if (b.t <= 0) {
      setRoom(g, b.c, b.r, b.kind);
      g.builds.splice(g.builds.indexOf(b), 1);
      g.stats.rooms++;
      g.yearStats.rooms++;
    }
  }
  g.asks = g.asks.filter(a => g.time - a.t < 8);
  updateWorks(g, dt);
  for (const a of g.ants) {
    if (a.side === 'out') updateOutside(g, a, dt);
    else if (a.side === 'in') updateInside(g, a, dt);
    else a.napT += dt;
    if (a.side === 'in' && jobIs(a, 'patch') && a.state !== 'company' && a.state !== 'leaveOut') a.state = 'company';
  }
  // Winter calls every forager home.
  if (isWinter(g)) for (const a of g.ants) if (a.side === 'out' && a.state !== 'home') a.state = 'home';
  if (g.done.table) {
    // Napping hands help the dock: a slow, invisible trickle.
    g.longTableAcc += dt * napping(g).length / 12;
    while (g.longTableAcc >= 1) {
      g.longTableAcc -= 1;
      const c = pickHaul(g, 1);
      for (const good of RAW) if (c[good]) { g.store[good] += c[good]; flowIn(g, good, c[good]); }
    }
  }
  updateRooms(g, dt);
  updateProject(g, dt);
  updatePinch(g, dt);
  updateFlows(g, dt);
}

// ---------- commands ----------
function roomCost(g, kind) {
  const cost = kind === 'garden' ? { leaves: 2 } : (kind === 'nursery' ? { nectar: 2 } : { nectar: 2, resin: 1 });
  if (g.tier >= 1 && kind !== 'honey') cost.resin = 1;
  return cost;
}
function canPay(g, cost) { return Object.keys(cost).every(k => (g.store[k] || 0) >= cost[k]); }
function pay(g, cost) { for (const k of Object.keys(cost)) { g.store[k] -= cost[k]; flowOut(g, k, cost[k]); } }
function costText(cost) { return Object.keys(cost).map(k => `${cost[k]}${ICON[k]}`).join(' '); }

function buildFrontier(g, c, r) {
  if (c < 0 || r < 2 || c >= GRID.cols || r >= GRID.rows) return false;
  if (c === HEARTH.c && r === HEARTH.r) return false;
  if (g.builds.some(b => b.c === c && b.r === r)) return false;
  if (g.grid[r][c].dug) return !g.grid[r][c].kind;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => passable(g, c + dc, r + dr));
}

function placeCap(g, target) {
  if (target.kind === 'patch') { const s = sourceById(g, target.id); return s ? patchSlots(g, s) : 0; }
  if (target.kind === 'dock') return dockCap(g);
  const cell = g.grid[target.r] && g.grid[target.r][target.c];
  return cell && cell.kind ? roomSlots(cell) : 0;
}
function handsAt(g, target) {
  if (target.kind === 'patch') return foragersOn(g, target.id);
  if (target.kind === 'dock') return dockHands(g);
  return tendersOf(g, target.c, target.r);
}

// When the doorstep is empty, Send moves a hand from this player's own
// least-productive place, so reshuffling is always one tap.
// Hands that are free right now: napping, or already walking to the doorstep
// after being called back (so "−" then "+" moves an ant straight across).
function freeHands(g) {
  return g.ants.filter(a => a.side === 'door' || (!a.job && (a.state === 'home' || a.state === 'leaving')));
}

function spareHand(g, role, target) {
  const nap = napping(g).sort((a, b) => b.napT - a.napT)[0];
  if (nap) return nap;
  const walking = freeHands(g).find(a => a.side !== 'door');
  if (walking) return walking;
  if (role === 'bloom') {
    let best = null, bestScore = -Infinity;
    for (const src of g.sources) {
      if (target.kind === 'patch' && src.id === target.id) continue;
      const crew = foragersOn(g, src.id);
      if (!crew.length) continue;
      // The forager whose leaving costs the least: crowded and far.
      const score = -(patchRate(g, src) - patchRate(g, src, -1));
      if (score > bestScore) { bestScore = score; best = crew[crew.length - 1]; }
    }
    return best;
  }
  // Burrow: a tender in a room that is waiting anyway, else a spare dock hand.
  for (const { c, r, cell } of roomCells(g)) {
    if (target.kind === 'room' && target.c === c && target.r === r) continue;
    cell._c = c; cell._r = r;
    const crew = tendersOf(g, c, r);
    if (!crew.length) continue;
    if (cell.batches.every((b, i) => !b.active && roomBlock(g, cell, i) && roomBlock(g, cell, i) !== 'tender')) return crew[0];
  }
  if (target.kind !== 'dock' && dockHands(g).length > 1 && dockTotal(g) === 0) return dockHands(g)[0];
  return null;
}

function assign(g, a, target) {
  const wasDoor = a.side === 'door';
  a.job = { ...target };
  a.path = [];
  if (target.kind === 'patch') {
    if (wasDoor) {
      a.side = 'out'; a.x = DOCK_POINT.x - 10; a.y = DOCK_POINT.y; a.state = isWinter(g) ? 'home' : 'toPatch';
    } else if (a.side === 'in') {
      if (a.state !== 'company') { routeTo(g, a, ENTRANCE); a.state = 'leaveOut'; }
    } else if (a.state !== 'toDrop' && a.state !== 'waitDock') {
      a.state = a.carry ? 'toDrop' : 'toPatch';
    }
  } else {
    if (wasDoor) { a.side = 'in'; a.x = ENTRANCE.c + 0.5; a.y = ENTRANCE.r + 0.5; }
    if (a.side === 'out') { a.state = 'home'; return; }
    // Anything carried is set down where it belongs before the new job.
    if (a.carry && typeof a.carry === 'object') {
      for (const good of RAW) if (a.carry[good]) { g.store[good] += a.carry[good]; flowIn(g, good, a.carry[good]); }
      if (a.carry.compost) g.nestCompost += a.carry.compost;
    }
    a.carry = null;
    a.state = target.kind === 'dock' ? 'dockUp' : 'toRoom';
    routeTo(g, a, target.kind === 'dock' ? ENTRANCE : { c: target.c, r: target.r });
  }
}

function command(g, role, cmd) {
  if (g.gameOver || !cmd || (role !== 'bloom' && role !== 'burrow')) return;
  if (g.stats.cmds[role] !== undefined) g.stats.cmds[role]++;
  const half = role === 'bloom' ? 'meadow' : 'nest';

  switch (cmd.type) {
    case 'send': {
      const target = normTarget(g, role, cmd.target);
      if (!target) return;
      if (handsAt(g, target).length >= placeCap(g, target)) {
        toast(g, target.kind === 'patch' ? 'That patch has all the foragers it can hold.' : 'That place is full.', true, role);
        return;
      }
      const a = spareHand(g, role, target);
      if (!a) {
        g.stats.idleSendFails++;
        toast(g, 'No free hands — the next birth will nap on the doorstep, or ask your partner for one.', true, role);
        return;
      }
      assign(g, a, target);
      return;
    }
    case 'recall': {
      const target = normTarget(g, role, cmd.target);
      if (!target) return;
      const crew = handsAt(g, target);
      const a = crew[crew.length - 1];
      if (!a) return;
      a.job = null;
      if (a.side === 'out') a.state = 'home';
      else { a.state = 'leaving'; routeTo(g, a, ENTRANCE); }
      return;
    }
    case 'ask': {
      const good = [...GOODS, 'compost'].includes(cmd.good) ? cmd.good : null;
      if (!good) return;
      g.asks.push({ id: nextId(), from: role, good, t: g.time });
      if (g.asks.length > 6) g.asks.shift();
      return;
    }
    case 'vote': {
      if (!g.offers.includes(cmd.key)) return;
      g.votes[role] = cmd.key;
      if (g.votes.bloom && g.votes.bloom === g.votes.burrow) startProject(g, cmd.key);
      return;
    }
    case 'gift': {
      if (!g.gift || g.gift.chooser !== role) return;
      chooseGift(g, cmd.key, role);
      return;
    }
    default:
  }

  if (half === 'meadow') {
    if (cmd.type === 'enrich') {
      const src = sourceById(g, cmd.id | 0);
      if (!src) return;
      if (src.rich >= 3) { toast(g, 'That patch is as rich as a patch gets.', false, role); return; }
      if (g.compost < ENRICH_COST) { toast(g, `Enriching takes ${ENRICH_COST}🟤 compost — gardens below make it.`, true, role); return; }
      g.compost -= ENRICH_COST;
      flowOut(g, 'compost', ENRICH_COST);
      src.rich++;
      g.stats.enriched++;
      g.yearStats.enriched++;
      toast(g, `The patch grows richer — quicker gathering and room for ${patchSlots(g, src)} foragers.`, false, role);
      return;
    }
    if (cmd.type === 'sow') {
      const plot = g.plots[cmd.plot | 0];
      const type = ['nectar', 'leaf', 'resin'].includes(cmd.good) ? cmd.good : null;
      if (!plot || plot.taken || !type) return;
      if (type === 'resin' && g.tier < 1) { toast(g, `Pines can be sown from ${TIER_AT[0]} hands.`, true, role); return; }
      if (g.compost < SOW_COST) { toast(g, `Sowing takes ${SOW_COST}🟤 compost.`, true, role); return; }
      g.compost -= SOW_COST;
      flowOut(g, 'compost', SOW_COST);
      const src = addPatch(g, plot.i, type, 1);
      src.sproutT = 12;
      g.stats.sown++;
      g.yearStats.sown++;
      toast(g, `Sown on ${plot.soil} soil — favoured in ${plot.soil === 'damp' ? 'Summer and rain' : SOIL_SEASON[plot.soil]}.`, false, role);
      return;
    }
    if (cmd.type === 'work') {
      const kind = cmd.kind === 'hedge' ? 'hedge' : 'waystation';
      const x = +cmd.x, y = +cmd.y;
      if (!isFinite(x) || !isFinite(y)) return;
      const problem = placeWorkProblem(g, kind, x, y);
      if (problem) { toast(g, problem, true, role); return; }
      if (g.compost < WORK_COST) { toast(g, `A work takes ${WORK_COST}🟤 compost.`, true, role); return; }
      g.compost -= WORK_COST;
      flowOut(g, 'compost', WORK_COST);
      g.works.push({
        id: nextId(), kind, x: Math.round(x), y: Math.round(y),
        store: { nectar: 0, leaves: 0, resin: 0 },
        runner: { x, y, state: 'idle', carry: { nectar: 0, leaves: 0, resin: 0 } },
      });
      toast(g, kind === 'waystation' ? 'A waystation stands — patches in its ring drop off close by.'
        : 'A hedgerow shelters its ring — faster gathering and room for one more forager.', false, role);
    }
    return;
  }

  // ---- nest ----
  if (cmd.type === 'room' || cmd.type === 'build') {
    const kind = ROOM[cmd.kind] ? cmd.kind : null;
    const c = cmd.c | 0, r = cmd.r | 0;
    if (!kind) return;
    if (kind === 'honey' && g.tier < 1) { toast(g, `Honey pots open at ${TIER_AT[0]} hands.`, true, role); return; }
    if (!buildFrontier(g, c, r)) { toast(g, 'Grow from the edge of an existing chamber.', true, role); return; }
    if (roomCount(g) + g.builds.length >= roomCap(g)) {
      toast(g, `The nest has room for ${roomCap(g)} chambers for now — more hands open more.`, true, role);
      return;
    }
    const cost = roomCost(g, kind);
    if (!canPay(g, cost)) { toast(g, `A ${ROOM[kind].label.toLowerCase()} needs ${costText(cost)}.`, true, role); return; }
    pay(g, cost);
    g.builds.push({ id: nextId(), c, r, kind, t: BUILD_TIME });
    return;
  }
  if (cmd.type === 'deepen') {
    const c = cmd.c | 0, r = cmd.r | 0;
    const cell = g.grid[r] && g.grid[r][c];
    if (!cell || !cell.kind) return;
    if (g.tier < 2) { toast(g, `Rooms can be deepened from ${TIER_AT[1]} hands.`, true, role); return; }
    if (cell.deep) { toast(g, 'That room is already deep.', false, role); return; }
    if (!canPay(g, DEEPEN_COST)) { toast(g, `Deepening needs ${costText(DEEPEN_COST)}.`, true, role); return; }
    pay(g, DEEPEN_COST);
    cell.deep = true;
    cell.batches.push(newBatch());
    cell.glowT = 2;
    toast(g, 'The room is deeper — it runs two batches side by side, with room for four tenders.', false, role);
  }
}

function normTarget(g, role, t) {
  if (!t) return null;
  if (role === 'bloom') {
    const src = sourceById(g, t.id | 0);
    return t.kind === 'patch' && src && !src.sproutT ? { kind: 'patch', id: src.id } : null;
  }
  if (t.kind === 'dock') return { kind: 'dock' };
  const c = t.c | 0, r = t.r | 0;
  const cell = g.grid[r] && g.grid[r][c];
  return t.kind === 'room' && cell && cell.kind ? { kind: 'room', c, r } : null;
}

// ---------- serialization ----------
function restoreGame(data) {
  if (!data || data.v !== 22) return null;
  let max = 0;
  const visit = o => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(visit); return; }
    if (typeof o.id === 'number') max = Math.max(max, o.id);
    for (const k of Object.keys(o)) visit(o[k]);
  };
  visit(data);
  SEQ = Math.max(SEQ, max + 1);
  return data;
}

function saveGame(g) {
  return JSON.stringify(g, (k, v) => (k === '_c' || k === '_r' ? undefined : v));
}

function publicState(g) {
  const rooms = [];
  const grid = g.grid.map((row, r) => row.map((cell, c) => {
    if (!cell.dug) return '#';
    if (!cell.kind) return '.';
    cell._c = c; cell._r = r;
    const tenders = tendersOf(g, c, r).length;
    const present = presentTenders(g, c, r);
    let waiting = null;
    if (!tenders) waiting = 'tender';
    else {
      const idle = cell.batches.findIndex((b, i) => !b.active && batchCrew(cell, tenders, i) >= 1);
      if (idle >= 0) waiting = roomBlock(g, cell, idle);
      const full = cell.batches.find(b => b.active && b.progress >= roomTime(g, cell.kind));
      if (full) waiting = 'space:' + (cell.kind === 'garden' ? 'fungus' : 'honey');
      if (waiting === 'tender') waiting = null;
    }
    rooms.push({
      c, r, kind: cell.kind, deep: cell.deep ? 1 : 0,
      tenders, present, cap: roomSlots(cell),
      batches: cell.batches.map(b => ({ a: b.active ? 1 : 0, p: Math.round(clamp(b.progress / roomTime(g, cell.kind), 0, 1) * 100) / 100 })),
      active: cell.batches.some(b => b.active) ? 1 : 0,
      progress: Math.round(clamp((cell.batches[0].progress || 0) / roomTime(g, cell.kind), 0, 1) * 100) / 100,
      bonus: Math.round(roomBonus(g, cell, c, r) * 100),
      pace: Math.round(roomPace(g, cell, c, r) * 100) / 100,
      glow: cell.glowT > 0 ? 1 : 0,
      cycles: cell.cycles,
      waiting,
    });
    return cell.kind === 'garden' ? 'G' : (cell.kind === 'nursery' ? 'N' : 'H');
  }).join(''));

  const pinchKey = g.pinch.key;
  const caps = pantryCaps(g);
  const flows = {};
  for (const good of Object.keys(g.flow)) {
    flows[good] = { in: Math.round(g.flow[good].in * 10) / 10, out: Math.round(g.flow[good].out * 10) / 10 };
  }
  const project = g.project ? {
    key: g.project.key, ...PROJECTS[g.project.key], needs: { ...g.project.needs }, got: { ...g.project.got },
  } : null;
  const giftDeck = g.gift ? (g.gift.forHalf === 'nest' ? NEST_GIFTS : MEADOW_GIFTS) : null;

  return {
    v: 22,
    world: WORLD,
    gridDim: GRID,
    dockLane: DOCK_LANE,
    seasons: SEASONS.map(s => ({ name: s.name, len: s.len })),
    year: g.year,
    seasonIdx: g.seasonIdx,
    seasonT: Math.round(g.seasonT * 10) / 10,
    seasonLen: season(g).len,
    raining: g.raining,
    winter: isWinter(g),
    time: Math.round(g.time * 10) / 10,

    hands: g.ants.length,
    tier: g.tier,
    nextTier: nextTierAt(g),
    tierAt: TIER_AT,
    room: { used: roomCount(g) + g.builds.length, cap: roomCap(g) },
    freeHands: freeHands(g).length,
    recipes: {
      garden: { time: roomTime(g, 'garden'), in: recipe(g, 'garden'), out: { fungus: 1, compost: g.done.heap ? 1.5 : 1 } },
      nursery: { time: roomTime(g, 'nursery'), in: recipe(g, 'nursery'), out: { ant: 1 } },
      honey: { time: roomTime(g, 'honey'), in: recipe(g, 'honey'), out: { honey: 1 } },
    },
    secondTender: SECOND_TENDER,
    dockCrew: { used: dockHands(g).length, cap: dockCap(g), present: dockHands(g).filter(a => a.side === 'in').length },
    doorstep: napping(g).length,
    broodNectar: broodNectar(g),

    store: { ...g.store },
    caps,
    dock: { ...g.dock },
    compost: g.compost,
    compostCap: COMPOST_CAP,
    nestCompost: g.nestCompost,
    flows,
    costs: {
      enrich: ENRICH_COST, sow: SOW_COST, work: WORK_COST, deepen: DEEPEN_COST,
      garden: roomCost(g, 'garden'), nursery: roomCost(g, 'nursery'), honey: roomCost(g, 'honey'),
    },
    pinch: pinchKey ? { key: pinchKey, side: pinchSide(g, pinchKey), text: pinchText(g, pinchKey) }
      : { key: null, side: 'none', text: isWinter(g) ? '❄ The nest is warm. Pour the stores into the project.' : '✦ The colony is humming.' },
    project,
    offers: g.offers.map(k => ({ key: k, ...PROJECTS[k], needs: scaledNeeds(g, k) })),
    votes: { ...g.votes },
    gift: g.gift && g.gift.t >= 0 ? {
      chooser: g.gift.chooser, forHalf: g.gift.forHalf, left: Math.max(0, Math.ceil(GIFT_AUTO - g.gift.t)),
      options: g.gift.options.map(k => ({ key: k, ...giftDeck[k] })),
    } : null,
    boons: Object.keys(g.boons).map(k => ({ key: k, ...(NEST_GIFTS[k] || MEADOW_GIFTS[k]) })),
    landmarks: g.landmarks.slice(),
    princesses: g.princesses,
    asks: g.asks.map(a => ({ id: a.id, from: a.from, good: a.good })),

    plots: g.plots.map(p => ({ i: p.i, x: p.x, y: p.y, soil: p.soil, taken: p.taken ? 1 : 0, favored: !isWinter(g) && (SOIL_SEASON[p.soil] === season(g).name || (p.soil === 'damp' && (g.raining || g.done.barrel))) ? 1 : 0 })),
    sources: g.sources.map(s => {
      const crew = foragersOn(g, s.id).length;
      const slots = patchSlots(g, s);
      return {
        id: s.id, x: s.x, y: s.y, type: s.type, rich: s.rich, soil: s.soil,
        crew, slots, sprout: s.sproutT > 0 ? Math.ceil(s.sproutT) : 0,
        favored: sourceFavored(g, s) ? 1 : 0,
        fill: Math.round((1 - 0.6 * crew / Math.max(1, slots)) * 100) / 100,
        rate: Math.round(patchRate(g, s) * 10) / 10,
        gain: Math.round((patchRate(g, s, 1) - patchRate(g, s)) * 10) / 10,
        hedge: hedged(g, s) ? 1 : 0,
        near: g.works.some(w => w.kind === 'waystation' && span(w, s) <= WORK_RADIUS) ? 1 : 0,
      };
    }),
    works: g.works.map(w => ({
      id: w.id, kind: w.kind, x: w.x, y: w.y, r: WORK_RADIUS, held: wayTotal(w), cap: w.kind === 'waystation' ? WAY_CAP : 0,
    })),
    worksCap: WORKS_CAP,
    workRadius: WORK_RADIUS,
    runners: g.works.filter(w => w.kind === 'waystation' && w.runner.state !== 'idle').map(w => ({
      x: Math.round(w.runner.x), y: Math.round(w.runner.y), c: carryBits(w.runner.carry),
    })),

    ants: g.ants.filter(a => a.side !== 'door').map(a => ({
      i: a.id,
      s: a.side === 'out' ? 1 : 0,
      x: Math.round(a.x * 100) / 100,
      y: Math.round(a.y * 100) / 100,
      c: carryBits(a.carry),
      j: a.job ? (a.job.kind === 'patch' ? 'p' : (a.job.kind === 'dock' ? 'd' : 'r')) : '',
    })),
    grid,
    rooms,
    builds: g.builds.map(b => ({ c: b.c, r: b.r, kind: b.kind })),

    stats: {
      births: g.stats.births, harvests: g.stats.harvests, honey: g.stats.honey,
      sown: g.stats.sown, enriched: g.stats.enriched, projects: g.stats.projects, flights: g.stats.flights,
      delivered: g.stats.delivered,
    },
    postcard: g.postcard,
    toasts: g.toasts,
    gameOver: false,
  };
}

function nestCanGrow(g) { return roomCount(g) + g.builds.length < roomCap(g); }
function pinchSide(g, key) {
  if (key && key.startsWith('full:') && RAW.includes(key.slice(5)) && !nestCanGrow(g)) return 'meadow';
  return PINCH_TEXT[key][0];
}

function pinchText(g, key) {
  if (key.startsWith('full:') && RAW.includes(key.slice(5)) && !nestCanGrow(g)) {
    const good = key.slice(5);
    return `${ICON[good]} The pantry can't use more ${NAME[good]} — the meadow's move.`;
  }
  if (key === 'nap') {
    const n = napping(g).length;
    return n === 1 ? '💤 A hand is napping on the doorstep — anyone\'s move.' : `💤 ${n} hands are napping on the doorstep — anyone's move.`;
  }
  return PINCH_TEXT[key][1];
}

function carryBits(c) {
  if (!c) return 0;
  if (typeof c === 'string') return c === 'nectar' ? 1 : (c === 'leaves' ? 2 : 8);
  return (c.nectar ? 1 : 0) | (c.leaves ? 2 : 0) | (c.compost ? 4 : 0) | (c.resin ? 8 : 0);
}

function score(g) { return g.ants.length * 10 + g.stats.projects * 25 + g.stats.flights * 100; }
function colonyTier(n) {
  if (n >= 40) return 'a humming mound';
  if (n >= 30) return 'a royal colony';
  if (n >= 22) return 'a busy nest';
  if (n >= 14) return 'a growing burrow';
  return 'a young colony';
}

module.exports = {
  createGame, tick, command, publicState, restoreGame, saveGame, score, colonyTier,
  SEASONS, GRID, WORLD, DOCK_POINT, ENTRANCE, HEARTH, TIER_AT, PROJECTS, RAW, GOODS,
  pantryCaps, roomCap, roomCount, dockCap, patchSlots, patchRate, foragersOn, tendersOf,
  dockHands, napping, sourceGood, sourceFavored, buildFrontier, roomCost, canPay, broodNectar,
  placeWorkProblem, roomCells, roomBlock, presentTenders, countKind, span, pinchConditions,
  ENRICH_COST, SOW_COST, WORK_COST, DEEPEN_COST, COMPOST_CAP,
};
