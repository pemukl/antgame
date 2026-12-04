// Bloom & Burrow — authoritative simulation, v19 "the meadow breathes".
//
// The whole game is one friendly loop shared by two people:
//
//   BLOOM rotates scent trails -> ants bring nectar and leaves home
//   BURROW grows gardens -> fungus and seeds
//   BURROW grows nurseries -> more ants
//   seeds return to BLOOM -> permanent flowers -> a larger colony
//
// There are no survival traps, upkeep chores, per-ant worker sliders, room climates,
// or hidden fail states. If an ingredient runs out, a room simply waits and
// shows what it wants. The interesting choices are where the flow goes and
// how the two halves grow together.

'use strict';

// ---------- world & rhythm ----------
const GRID = { cols: 10, rows: 14 };
const WORLD = { w: 1000, h: 620 };
const DOCK_POINT = { x: 975, y: 310 };
const ENTRANCE = { c: 0, r: 0 };
const HEARTH = { c: 4, r: 2 };

// Nectar and leaves queue in their own lanes on the dock. One good backing up
// is honest feedback on Bloom's routing; it must never stall the other good.
const DOCK_LANE = 10;
const DOCK_CAP = DOCK_LANE * 2;
const LEDGE_CAP = 2;
const ANT_SPEED_OUT = 125;
const ANT_SPEED_IN = 3.0;
const HARVEST_TIME = 0.9;
const BUILD_TIME = 2.8;
const HAUL_LOAD = 2;

const GARDEN_TIME = 43;
const NURSERY_TIME = 95;
const ROOT_BONUS = 6;

// A well-stocked larder makes the nest hum. Each room works faster when the
// raw good Bloom routes for it is plentiful, so a generous meadow speeds the
// colony up instead of just topping a cap off. Without this the colony is
// purely demand-bound — every extra good Bloom carries home is thrown away,
// and no amount of clever routing can change the outcome.
const WELL_FED = 0.5;

// Goods delivered into an already-full pantry become root-seed progress
// instead of evaporating, so Bloom's surplus always buys something.
const SURPLUS_PER_SEED = 3;

// The meadow breathes. A patch only truly recovers while no forager is
// committed to it, and how full it is decides how much each trip carries.
// Together those two rules turn "pick the best five patches" into a rotation:
// skim a patch while it is brimming, then let it rest and lean on another.
const REST_FULL = 26;          // seconds for an empty resting patch to refill
const WORKED_REST_MULT = 10;   // a worked patch only trickles; resting is how a patch recovers
const BRIMMING = 0.5;          // fullness at or above this carries double
const THIN = 0.2;              // below this the harvest itself gets slow
const THIN_HARVEST = 1.9;

// Bloom builds too. Meadow works are Bloom's half of the layout puzzle: a few
// permanent structures placed between the fixed patches, paid for with the
// same rare root-seeds, so every seed asks "strengthen one patch, or change a
// whole neighbourhood?" Overlapping rings are the point.
const WORK_RADIUS = 190;
const WORKS_CAP = 3;
const WORK_GAP = 150;          // works must stand this far apart
const WAY_CAP = 12;            // goods a waystation holds before it backs up
const RUNNER_LOAD = 10;        // one batched shuttle trip beats ten long walks
const RUNNER_SPEED = 128;
const HEDGE_REST = 0.6;        // patches inside a hedgerow recover this much faster

// A forager that keeps the same patch learns the way: the walk gets quicker
// every trip, and moving it starts that over. Rotation now has something to
// trade against, and distant patches reward commitment most.
const FAMILIAR_STEP = 0.1;
const FAMILIAR_MAX = 4;

const SEASONS = [
  { name: 'Spring', len: 52, events: [{ t: 14, dur: 6, kind: 'rain' }] },
  { name: 'Summer', len: 52, events: [] },
  { name: 'Autumn', len: 46, events: [{ t: 20, dur: 7, kind: 'rain' }] },
  { name: 'Winter', len: 24, events: [] },
];

const WISH_DEFS = {
  brood: {
    type: 'brood', icon: '♡', title: 'Brood picnic',
    target: { nectar: 5, leaves: 0 },
    ask: 'Bring 5 nectar', reward: 'Nurseries leap ahead',
  },
  mulch: {
    type: 'mulch', icon: '🍄', title: 'Mushroom mulch',
    target: { nectar: 0, leaves: 5 },
    ask: 'Bring 5 leaves', reward: 'Gardens and roots surge',
  },
  weave: {
    type: 'weave', icon: '✦', title: 'Shared table',
    target: { nectar: 3, leaves: 3 },
    ask: 'Bring 3 of each', reward: 'Every chamber skips ahead',
  },
};

let TOAST_SEQ = 1;
let SOURCE_SEQ = 1;
let EDGE_SEQ = 1;
let CARD_SEQ = 1;
let WORK_SEQ = 1;

// ---------- construction ----------
function blankCell() {
  return {
    dug: false,
    kind: null,                 // garden | nursery | larder | null (plain tunnel)
    active: false,
    progress: 0,
    cycles: 0,
    glowT: 0,
  };
}

function createGame() {
  const g = {
    year: 1,
    seasonIdx: 0,
    seasonT: 0,
    raining: false,
    gameOver: false,
    overMsg: '',

    grid: Array.from({ length: GRID.rows }, () =>
      Array.from({ length: GRID.cols }, blankCell)),
    ants: [],
    sources: [],
    edges: [],                  // every edge is one direct, player-opened route
    works: [],                  // Bloom's placed meadow structures
    parent: { 0: null },        // retained as a useful public/debug shape
    builds: [],
    toasts: [],

    store: { nectar: 7, leaves: 7, fungus: 1 },
    dock: { nectar: 0, leaves: 0 },
    seedStore: 0,
    ledge: 1,
    seedAcc: 0,
    surplusAcc: 0,
    focus: 'garden',
    broodOpen: true,
    wish: { round: 0, offers: [], active: null, clearT: 0, choiceT: 0 },

    milestone: 0,
    rebalanceT: 0,
    sourceT: 0,
    postcard: null,
    queen: { x: HEARTH.c + 0.5, y: HEARTH.r + 0.5 },

    stats: {
      gardenHarvests: 0,
      flowersPlanted: 0,
      delivered: 0,
      births: 0,
      tends: 0,
      focusChanges: 0,
      wishChoices: 0,
      wishesCompleted: 0,
      broodChanges: 0,
      cmds: { bloom: 0, burrow: 0 },
      dangerT: 0,               // compatibility: cozy colonies are never in danger
      antsByYear: [],
    },
    yearStats: { antsStart: 8, harvests: 0, planted: 0, rooms: 0 },
  };

  // A small, readable starter nest. Every chamber is already useful, so
  // Burrow sees the loop running before being asked to expand it.
  const predug = [
    [0, 0], [1, 0], [2, 0], [3, 0], [4, 0],
    [4, 1], [3, 2], [4, 2], [5, 2], [3, 3], [4, 3], [5, 3],
  ];
  for (const [c, r] of predug) g.grid[r][c].dug = true;
  g.grid[3][3].kind = 'garden';
  g.grid[3][5].kind = 'nursery';
  // Drop players into a colony already mid-breath: the first mushroom and
  // first hatch arrive quickly enough to reveal the loop before any waiting.
  g.grid[3][3].active = true;
  g.grid[3][3].progress = 20;
  g.grid[3][5].active = true;
  g.grid[3][5].progress = 68;
  g.store.leaves--;
  g.store.nectar -= 2;
  g.store.fungus--;

  for (let i = 0; i < 8; i++) g.ants.push(newAnt(i < 3 ? 'out' : 'in'));

  // Starter geography is intentionally composed, not random: both resources
  // are obvious and in reach, and farther patches invite later rerouting.
  //
  // The mix is not decorative. Every ant costs 2🍯 and — through one mushroom —
  // 1🍃, so the colony drinks nectar about twice as fast as it eats leaves. A
  // meadow of four and four therefore runs dry of nectar the moment Burrow
  // stops over-building gardens; five richer flower patches keep the scarce
  // lane deep enough that Bloom always has somewhere rested to rotate to.
  const starters = [
    ['nectar', 790, 185, 12, 'spring'],
    ['leaf', 750, 445, 11, 'autumn'],
    ['nectar', 560, 330, 15, 'rain'],
    ['leaf', 430, 145, 13, 'summer'],
    ['nectar', 285, 455, 16, 'summer'],
    ['leaf', 135, 285, 14, 'rain'],
    ['nectar', 215, 100, 14, 'spring'],
    ['nectar', 590, 520, 13, 'autumn'],
  ];
  for (const [type, x, y, max, trait] of starters) addPatch(g, type, x, y, max, false, trait);

  beginWishChoice(g);

  return g;
}

function newAnt(side) {
  if (side === 'out') {
    return {
      side, state: 'idleOut',
      x: DOCK_POINT.x - 35 - Math.random() * 35,
      y: DOCK_POINT.y + (Math.random() - 0.5) * 55,
      path: [], carry: null, load: 0, routeId: null, timer: 0, fam: 0, dropId: null,
      wx: 0, wy: 0, wt: 0, build: null,
    };
  }
  return {
    side, state: 'idleIn',
    x: 3.4 + Math.random() * 1.2,
    y: 1.8 + Math.random() * 1.2,
    path: [], carry: null, load: 0, routeId: null, timer: 0, fam: 0, dropId: null,
    wx: 0, wy: 0, wt: 0, build: null,
  };
}

// ---------- small helpers ----------
function season(g) { return SEASONS[g.seasonIdx]; }

function milestoneThreshold(n) {
  return n < 4 ? [10, 14, 20, 28][n] : 28 + (n - 3) * 10;
}

// The meadow always has eight patches but never more than five trail charms.
// That permanent scarcity is Bloom's long-game decision space: even a fully
// rooted meadow must be rerouted around wishes, seasons, rain, and regrowth.
function routeCap(g) { return Math.min(5, 3 + Math.ceil(g.milestone / 2)); }
function roomCap(g) { return Math.min(18, 3 + g.milestone); }

function pantryCaps(g) {
  const larders = countKind(g, 'larder');
  return {
    nectar: Math.min(48, 12 + Math.min(8, g.milestone) + larders * 6),
    leaves: Math.min(48, 12 + Math.min(8, g.milestone) + larders * 6),
    fungus: Math.min(24, 5 + Math.ceil(Math.min(6, g.milestone) / 2) + larders * 3),
  };
}

function demandForecast(g) {
  const gardens = countKind(g, 'garden');
  const nurseries = countKind(g, 'nursery');
  return { nectar: nurseries * 2, leaves: gardens, fungus: nurseries };
}

function roomCount(g) {
  let n = 0;
  for (const row of g.grid) for (const cell of row) if (cell.kind) n++;
  return n;
}

function storeTotals(g) {
  // sugar/protein aliases keep older diagnostics useful while the public game
  // speaks the friendlier nectar/leaves/fungus language.
  return {
    nectar: g.store.nectar,
    leaves: g.store.leaves,
    fungus: g.store.fungus,
    sugar: g.store.nectar,
    protein: g.store.leaves,
  };
}

function stockCaps() { return 30; }

function score(g) {
  return g.ants.length * 10
    + g.stats.gardenHarvests * 3
    + g.stats.flowersPlanted * 6
    + g.stats.wishesCompleted * 8
    + Math.floor(g.stats.delivered / 4);
}

function colonyTier(n) {
  if (n >= 64) return 'a wonder of the meadow';
  if (n >= 48) return 'a thriving mound';
  if (n >= 32) return 'a humming colony';
  if (n >= 20) return 'a busy nest';
  if (n >= 14) return 'a growing burrow';
  if (n >= 10) return 'a young colony';
  return 'a tiny beginning';
}

function toast(g, msg, bad, role) {
  g.toasts.push({ id: TOAST_SEQ++, msg, bad: !!bad, role: role || 'all' });
  if (g.toasts.length > 12) g.toasts.shift();
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function moveToward(a, tx, ty, speed, dt, snap) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy);
  if (d <= snap || speed * dt >= d) { a.x = tx; a.y = ty; return true; }
  a.x += dx / d * speed * dt;
  a.y += dy / d * speed * dt;
  return false;
}

function cellOf(x, y) {
  return {
    c: clamp(Math.floor(x), 0, GRID.cols - 1),
    r: clamp(Math.floor(y), 0, GRID.rows - 1),
  };
}

function passable(g, c, r) {
  return c >= 0 && r >= 0 && c < GRID.cols && r < GRID.rows && g.grid[r][c].dug;
}

function bfs(g, start, goalTest) {
  const key = (c, r) => r * GRID.cols + c;
  const prev = new Map();
  const queue = [start];
  prev.set(key(start.c, start.r), null);
  while (queue.length) {
    const cur = queue.shift();
    if (goalTest(cur.c, cur.r)) {
      const path = [];
      let p = cur;
      while (p) { path.unshift(p); p = prev.get(key(p.c, p.r)); }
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

function followPath(a, dt, speed) {
  if (!a.path.length) return true;
  const p = a.path[0];
  if (moveToward(a, p.c + 0.5, p.r + 0.5, speed, dt, 0.07)) a.path.shift();
  return a.path.length === 0;
}

function goIdleIn(a) {
  if (a.build) { a.build.assigned = false; a.build = null; }
  a.state = 'idleIn';
  a.path = [];
  a.carry = null;
}

function activeEdge(g, sourceId) { return g.edges.find(e => e.b === sourceId); }
function sourceById(g, id) { return g.sources.find(s => s.id === id); }
function sourceGood(source) { return source.type === 'leaf' ? 'leaves' : 'nectar'; }
function dockTotal(g) { return g.dock.nectar + g.dock.leaves; }
function dockFree(g, good) { return Math.max(0, DOCK_LANE - g.dock[good]); }

function rebuildParent(g) {
  g.parent = { 0: null };
  for (const e of g.edges) g.parent[e.b] = 0;
}

// ---------- meadow works ----------
function span(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function workCovers(work, point) { return span(work, point) <= WORK_RADIUS; }
function wayTotal(work) { return work.store.nectar + work.store.leaves; }

function hedged(g, src) {
  return g.works.some(w => w.kind === 'hedge' && workCovers(w, src));
}

// A waystation only takes deliveries from the patches inside its ring, and
// only while it has room — a backed-up station sends foragers the long way
// round rather than stalling them.
function stationFor(g, src) {
  return g.works.find(w => w.kind === 'waystation'
    && workCovers(w, src) && wayTotal(w) < WAY_CAP) || null;
}

function workById(g, id) { return g.works.find(w => w.id === id) || null; }
function workRadius() { return WORK_RADIUS; }
function worksCap() { return WORKS_CAP; }

// Where this forager is currently walking its load: its station if one covers
// the patch it works, otherwise the dock.
function dropPoint(g, a) {
  const work = a.dropId ? workById(g, a.dropId) : null;
  return work || DOCK_POINT;
}

function placeWorkProblem(g, kind, x, y) {
  if (!['waystation', 'hedge'].includes(kind)) return 'That is not something Bloom can build.';
  if (g.works.length >= WORKS_CAP) {
    return `The meadow holds ${WORKS_CAP} works. This one is already as tended as it gets.`;
  }
  if (x < 60 || y < 45 || x > WORLD.w - 90 || y > WORLD.h - 45) {
    return 'Too close to the edge of the meadow.';
  }
  if (span({ x, y }, DOCK_POINT) < 120) return 'The dock already gathers everything here.';
  if (g.sources.some(src => span(src, { x, y }) < 36)) return 'That spot belongs to a patch.';
  if (g.works.some(w => span(w, { x, y }) < WORK_GAP)) {
    return 'Too close to another work — spread them over different patches.';
  }
  return null;
}

function addWork(g, kind, x, y) {
  const work = {
    id: WORK_SEQ++,
    kind,
    x: Math.round(x),
    y: Math.round(y),
    store: { nectar: 0, leaves: 0 },
    runner: kind === 'waystation'
      ? { x, y, state: 'wait', carry: { nectar: 0, leaves: 0 }, timer: 0 }
      : null,
  };
  g.works.push(work);
  return work;
}

// The shuttle is the whole point of a waystation: foragers make short hops to
// the station, and one runner batches six goods down the long walk to the dock.
function updateWorks(g, dt) {
  for (const work of g.works) {
    const runner = work.runner;
    if (!runner) continue;
    switch (runner.state) {
      case 'wait': {
        runner.timer += dt;
        const held = wayTotal(work);
        if (!held || (held < RUNNER_LOAD && runner.timer < 5)) break;
        let room = RUNNER_LOAD;
        for (const good of ['nectar', 'leaves']) {
          const take = Math.min(room, work.store[good]);
          work.store[good] -= take;
          runner.carry[good] = take;
          room -= take;
        }
        runner.timer = 0;
        runner.state = 'toDock';
        break;
      }
      case 'toDock': {
        if (moveToward(runner, DOCK_POINT.x, DOCK_POINT.y, RUNNER_SPEED, dt, 4)) runner.state = 'unload';
        break;
      }
      case 'unload': {
        for (const good of ['nectar', 'leaves']) {
          const drop = Math.min(runner.carry[good], dockFree(g, good));
          if (!drop) continue;
          g.dock[good] += drop;
          runner.carry[good] -= drop;
          g.stats.delivered += drop;
          noteSurplus(g, good, drop);
          addWishDelivery(g, good, drop);
        }
        if (runner.carry.nectar + runner.carry.leaves === 0) runner.state = 'home';
        break;
      }
      case 'home': {
        if (moveToward(runner, work.x, work.y, RUNNER_SPEED, dt, 4)) {
          runner.state = 'wait';
          runner.timer = 0;
        }
        break;
      }
      default:
        runner.state = 'wait';
    }
  }
}

// ---------- meadow ----------
function addPatch(g, type, x, y, max, planted, trait) {
  const src = {
    id: SOURCE_SEQ++,
    type,
    x: Math.round(x),
    y: Math.round(y),
    amt: max,
    max,
    planted: !!planted,
    trait: trait || 'steady',
    sproutT: 0,
    regrowAcc: 0,
    bareT: 0,
  };
  g.sources.push(src);
  return src;
}

function sourceFavored(g, src) {
  const sn = season(g).name;
  if (sn === 'Winter') return false;
  if (src.trait === 'rain') return g.raining;
  if (src.trait === 'spring') return sn === 'Spring';
  if (src.trait === 'summer') return sn === 'Summer';
  if (src.trait === 'autumn') return sn === 'Autumn';
  return false;
}

// Fullness is the whole meadow language: brimming patches pay double, thin
// ones make the forager work slowly for a single good. Nothing is ever lost —
// a neglected patch just becomes a poor place to send someone.
function patchFill(src) { return src.amt / Math.max(1, src.max); }

function patchTier(src) {
  const fill = patchFill(src);
  if (fill >= BRIMMING) return 'brimming';
  if (fill >= THIN) return 'steady';
  return src.amt > 0 ? 'thin' : 'bare';
}

function harvestYield(g, src) {
  const base = patchTier(src) === 'brimming' ? 2 : 1;
  return Math.min(src.amt, base * (sourceFavored(g, src) ? 2 : 1));
}

function harvestSeconds(src) {
  return patchTier(src) === 'thin' ? HARVEST_TIME * THIN_HARVEST : HARVEST_TIME;
}

// One resting patch always refills in about the same half-minute, whatever its
// size, so rooting a patch buys a longer brimming phase rather than a slower
// one. Winter rests everything: spring opens on a full meadow.
function sourceRegrowSeconds(g, src) {
  const sn = season(g).name;
  const nectar = src.type === 'nectar';
  let full = REST_FULL;
  if (nectar && sn === 'Spring') full *= 0.75;
  if (!nectar && sn === 'Autumn') full *= 0.75;
  if (sn === 'Summer') full *= 0.9;
  if (sn === 'Winter') full *= 1.3;
  if (src.planted) full *= 0.7;
  if (hedged(g, src)) full *= HEDGE_REST;
  const per = full / Math.max(1, src.max);
  return activeEdge(g, src.id) ? per * WORKED_REST_MULT : per;
}

// Running a patch dry is never punished, but it is always announced: an idle
// forager by the dock is the game asking Bloom for one small decision.
function noteBarePatch(g, src) {
  if (src.bareT > 0) return;
  src.bareT = 50;
  toast(g, `${src.type === 'leaf' ? 'A leaf patch' : 'A flower patch'} is picked bare — `
    + 'let it breathe and move that forager somewhere brimming.', false, 'bloom');
}

function updateSources(g, dt) {
  for (const src of g.sources) {
    src.bareT = Math.max(0, (src.bareT || 0) - dt);
    if (src.sproutT > 0) {
      src.sproutT = Math.max(0, src.sproutT - dt);
      if (src.sproutT === 0) src.amt = 3;
      continue;
    }
    if (src.amt >= src.max) continue;
    const every = sourceRegrowSeconds(g, src);
    if (!isFinite(every)) continue;
    src.regrowAcc += dt;
    while (src.regrowAcc >= every && src.amt < src.max) {
      src.regrowAcc -= every;
      src.amt++;
    }
  }
}

function resourceNeed(g) {
  if (g.wish.active && !g.wish.active.completed) {
    const active = g.wish.active;
    const nectarLeft = Math.max(0, active.target.nectar - active.progress.nectar);
    const leavesLeft = Math.max(0, active.target.leaves - active.progress.leaves);
    if (nectarLeft || leavesLeft) return nectarLeft >= leavesLeft ? 'nectar' : 'leaves';
  }
  const gardens = Math.max(1, countKind(g, 'garden'));
  const nurseries = Math.max(1, countKind(g, 'nursery'));
  const nectarOnWay = g.store.nectar + g.dock.nectar;
  const leavesOnWay = g.store.leaves + g.dock.leaves;
  const nectarPressure = nurseries * 5 - nectarOnWay;
  const leafPressure = gardens * 4 - leavesOnWay;
  return nectarPressure >= leafPressure ? 'nectar' : 'leaves';
}

function addWishDelivery(g, type, amount) {
  const wish = g.wish.active;
  if (!wish || wish.completed || !wish.target[type]) return;
  wish.progress[type] = Math.min(wish.target[type], wish.progress[type] + amount);
  const done = ['nectar', 'leaves'].every(good => wish.progress[good] >= wish.target[good]);
  if (done) completeWish(g);
}

// Goods that arrive with the pantry already brimming are not wasted: the
// colony carries the excess back out as seed stock. This is the one sink that
// never fills, so a Bloom who out-supplies the nest is rewarded with a meadow
// that improves faster — surplus routing funds rooting and new works.
function noteSurplus(g, good, amount) {
  if (amount <= 0 || pantryFree(g, good) > 0 || meadowDone(g)) return;
  g.surplusAcc = (g.surplusAcc || 0) + amount;
  while (g.surplusAcc >= SURPLUS_PER_SEED) {
    g.surplusAcc -= SURPLUS_PER_SEED;
    addSeedProgress(g);
  }
}

function deliverCarry(g, ant) {
  if (!ant.carry) return false;
  const amount = Math.min(ant.load || 1, dockFree(g, ant.carry));
  if (amount <= 0) return false;
  g.dock[ant.carry] += amount;
  g.stats.delivered += amount;
  noteSurplus(g, ant.carry, amount);
  addWishDelivery(g, ant.carry, amount);
  ant.load = Math.max(0, (ant.load || 1) - amount);
  if (ant.load === 0) ant.carry = null;
  return true;
}

// A trail keeps its forager. Nothing quietly reassigns ants toward whatever
// the pantry is short of any more: what arrives at the dock is exactly the mix
// Bloom routed, so a routing choice can finally be right or wrong.
function trailStaffed(g, sourceId, exceptAnt) {
  return g.ants.some(ant => ant !== exceptAnt && ant.side === 'out'
    && ant.routeId === sourceId && ant.state !== 'plantGo');
}

function claimTrail(g, ant) {
  const free = g.edges
    .map(e => sourceById(g, e.b))
    .filter(src => src && !trailStaffed(g, src.id, ant));
  if (!free.length) return null;
  free.sort((a, b) => patchFill(b) - patchFill(a));
  return free[0];
}

function outsideSpeed(g) {
  const sn = season(g).name;
  const seasonal = sn === 'Summer' ? 1.12 : (sn === 'Autumn' ? 0.92 : 1);
  return ANT_SPEED_OUT * seasonal * (g.raining ? 0.86 : 1);
}

// A forager that has kept the same patch knows the way by heart.
function antSpeed(g, a) {
  return outsideSpeed(g) * (1 + Math.min(FAMILIAR_MAX, a.fam || 0) * FAMILIAR_STEP);
}

function updateOutsideAnt(g, a, dt) {
  switch (a.state) {
    case 'idleOut': {
      if (season(g).name === 'Winter') { a.state = 'goingIn'; break; }
      // Stay with my own trail; only look for a new one if Bloom closed it.
      let src = a.routeId && activeEdge(g, a.routeId) ? sourceById(g, a.routeId) : null;
      if (!src) {
        // Moving a forager costs it everything it had learned about the walk.
        if (a.fam) a.fam = 0;
        a.routeId = null;
        src = claimTrail(g, a);
        if (src) a.routeId = src.id;
      }
      // A patch picked bare is a visible ask, not a loss: the forager waits by
      // the dock until it comes back or Bloom moves it somewhere brimming.
      const somewhereToPut = src
        && (stationFor(g, src) !== null || dockFree(g, sourceGood(src)) > 0);
      if (src && src.amt > 0 && src.sproutT <= 0 && somewhereToPut) a.state = 'routeOut';
      else wanderOutside(a, dt);
      break;
    }
    case 'routeOut': {
      const src = sourceById(g, a.routeId);
      if (!src || !activeEdge(g, a.routeId) || season(g).name === 'Winter') {
        a.routeId = null;
        a.state = 'routeBack';
        break;
      }
      if (moveToward(a, src.x, src.y, antSpeed(g, a), dt, 4)) {
        if (src.amt > 0) { a.timer = harvestSeconds(src); a.state = 'harvest'; }
        else a.state = 'routeBack';
      }
      break;
    }
    case 'harvest': {
      const src = sourceById(g, a.routeId);
      if (!src || src.amt <= 0 || season(g).name === 'Winter') { a.state = 'routeBack'; break; }
      a.timer -= dt;
      if (a.timer <= 0) {
        const load = harvestYield(g, src);
        src.amt -= load;
        if (src.amt === 0) noteBarePatch(g, src);
        a.carry = sourceGood(src);
        a.load = load;
        // Pick the drop now and keep it for the whole walk, so a station
        // filling up mid-stride cannot make a forager change its mind.
        const station = stationFor(g, src);
        a.dropId = station ? station.id : null;
        a.state = 'routeBack';
      }
      break;
    }
    case 'routeBack': {
      const drop = dropPoint(g, a);
      if (!moveToward(a, drop.x, drop.y, antSpeed(g, a) * 1.08, dt, 4)) break;
      const work = a.dropId ? workById(g, a.dropId) : null;
      if (a.carry && work) {
        // Short hop to the station; the runner takes it the rest of the way.
        const room = Math.max(0, WAY_CAP - wayTotal(work));
        const drops = Math.min(a.load || 1, room);
        if (drops > 0) {
          work.store[a.carry] += drops;
          a.load -= drops;
          if (a.load === 0) a.carry = null;
        }
        if (a.carry) {
          // Station backed up while we walked: carry on to the dock rather
          // than stand here holding it.
          a.dropId = null;
          break;
        }
      } else if (a.carry && dockFree(g, a.carry) > 0) {
        deliverCarry(g, a);
      }
      if (!a.carry) {
        a.fam = Math.min(FAMILIAR_MAX, (a.fam || 0) + 1);
        const e = activeEdge(g, a.routeId);
        if (e) e.traffic = Math.min(1.4, (e.traffic || 0) + 0.3);
      }
      a.dropId = null;
      if (season(g).name === 'Winter') { a.state = 'goingIn'; break; }
      a.state = a.carry ? 'waitDock' : 'idleOut';
      break;
    }
    case 'goingIn': {
      if (moveToward(a, DOCK_POINT.x, DOCK_POINT.y, antSpeed(g, a) * 1.08, dt, 4)) {
        if (a.carry && dockFree(g, a.carry) > 0) deliverCarry(g, a);
        a.routeId = null;
        a.fam = 0;
        a.dropId = null;
        a.side = 'in';
        a.x = ENTRANCE.c + 0.5;
        a.y = ENTRANCE.r + 0.5;
        goIdleIn(a);
      }
      break;
    }
    case 'waitDock': {
      if (a.carry && dockFree(g, a.carry) > 0) {
        deliverCarry(g, a);
      }
      if (!a.carry) a.state = season(g).name === 'Winter' ? 'goingIn' : 'idleOut';
      else wanderOutside(a, dt);
      break;
    }
    case 'plantGo': {
      if (moveToward(a, a.px, a.py, outsideSpeed(g), dt, 5)) a.state = 'idleOut';
      break;
    }
    default:
      a.state = 'idleOut';
  }
}

function wanderOutside(a, dt) {
  a.wt -= dt;
  if (a.wt <= 0 || Math.hypot(a.wx - a.x, a.wy - a.y) < 4) {
    a.wt = 1.5 + Math.random() * 2;
    a.wx = DOCK_POINT.x - 45 - Math.random() * 65;
    a.wy = DOCK_POINT.y + (Math.random() - 0.5) * 80;
  }
  moveToward(a, a.wx, a.wy, 34, dt, 3);
}

// ---------- burrow ----------
function countKind(g, kind) {
  let n = 0;
  for (const row of g.grid) for (const cell of row) if (cell.kind === kind) n++;
  return n;
}

function insidePace(g) {
  const inside = g.ants.filter(a => a.side === 'in').length;
  const rooms = Math.max(2, countKind(g, 'garden') + countKind(g, 'nursery'));
  const company = clamp(inside / (rooms + 1), 0, 1);
  return 0.72 + company * 0.48 + (season(g).name === 'Winter' ? 0.18 : 0);
}

function adjacent(g, c, r, test) {
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (dc === 0 && dr === 0) continue;
    const nc = c + dc, nr = r + dr;
    if (nc < 0 || nr < 0 || nc >= GRID.cols || nr >= GRID.rows) continue;
    if (test(g.grid[nr][nc], nc, nr)) n++;
  }
  return n;
}

function roomBonus(g, cell, c, r) {
  if (cell.kind === 'larder') return 0;
  const gardens = adjacent(g, c, r, other => other.kind === 'garden');
  if (cell.kind === 'garden') return Math.min(0.3, gardens * 0.1);
  const byHearth = Math.max(Math.abs(c - HEARTH.c), Math.abs(r - HEARTH.r)) <= 1;
  return Math.min(0.5, gardens * 0.18 + (byHearth ? 0.15 : 0));
}

// How well supplied this room's own raw ingredient is, 0..1. Gardens eat
// leaves, nurseries drink nectar — so this is the dial Bloom turns.
function wellStocked(g, kind) {
  const caps = pantryCaps(g);
  const share = kind === 'garden'
    ? g.store.leaves / Math.max(1, caps.leaves)
    : g.store.nectar / Math.max(1, caps.nectar);
  return clamp(share, 0, 1);
}

function roomPace(g, cell, c, r) {
  if (cell.kind === 'larder') return 0;
  const focus = g.focus === cell.kind ? 1.4 : (g.focus === 'pantry' ? 0.82 : 0.72);
  const fed = 1 + WELL_FED * wellStocked(g, cell.kind);
  return insidePace(g) * focus * fed * (1 + roomBonus(g, cell, c, r));
}

function haulLoad(g) { return g.focus === 'pantry' ? 4 : HAUL_LOAD; }
function haulSpeed(g) { return ANT_SPEED_IN * (g.focus === 'pantry' ? 1.45 : 1); }

function incomingToPantry(g, type) {
  let total = 0;
  for (const ant of g.ants) {
    if (ant.carry && typeof ant.carry === 'object') total += ant.carry[type] || 0;
  }
  return total;
}

function pantryFree(g, type) {
  return Math.max(0, pantryCaps(g)[type] - g.store[type] - incomingToPantry(g, type));
}

function canHaul(g) {
  return (g.dock.nectar > 0 && pantryFree(g, 'nectar') > 0)
    || (g.dock.leaves > 0 && pantryFree(g, 'leaves') > 0);
}

// Seeds now buy two different things, so the meadow counts as finished only
// when every patch is rooted and every work is standing.
function meadowWorks(g) { return g.stats.flowersPlanted + g.works.length; }
function meadowDone(g) {
  return g.sources.every(source => source.planted) && g.works.length >= WORKS_CAP;
}
function seedThreshold(g) { return 6 + meadowWorks(g) * 2; }

function addSeedProgress(g) {
  if (meadowDone(g)) return;
  if (g.seedStore + g.ledge >= LEDGE_CAP) return;
  g.seedAcc++;
  const needed = seedThreshold(g);
  if (g.seedAcc < needed) return;
  g.seedAcc = 0;
  g.seedStore++;
  toast(g, 'The gardens shaped one sturdy root-seed for Bloom 🌰', false, 'burrow');
}

function startRoomIfPossible(g, cell) {
  if (cell.active) return;
  const caps = pantryCaps(g);
  if (cell.kind === 'garden' && g.store.leaves >= 1 && g.store.fungus < caps.fungus) {
    g.store.leaves--;
    cell.active = true;
    cell.progress = 0;
  } else if (cell.kind === 'nursery' && g.broodOpen && g.store.nectar >= 2 && g.store.fungus >= 1) {
    g.store.nectar -= 2;
    g.store.fungus--;
    cell.active = true;
    cell.progress = 0;
  }
}

function updateRooms(g, dt) {
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = 0; c < GRID.cols; c++) {
      const cell = g.grid[r][c];
      if (!cell.kind) continue;
      cell.glowT = Math.max(0, cell.glowT - dt);
      startRoomIfPossible(g, cell);
      if (!cell.active) continue;
      cell.progress += dt * roomPace(g, cell, c, r);
      const total = cell.kind === 'garden' ? GARDEN_TIME : NURSERY_TIME;
      if (cell.progress < total) continue;
      if (cell.kind === 'garden' && g.store.fungus >= pantryCaps(g).fungus) {
        cell.progress = total;
        continue;
      }

      cell.active = false;
      cell.progress = 0;
      cell.cycles++;
      cell.glowT = 2.5;

      if (cell.kind === 'garden') {
        g.store.fungus++;
        g.stats.gardenHarvests++;
        g.yearStats.harvests++;
        addSeedProgress(g);
      } else {
        const ant = newAnt('in');
        ant.x = c + 0.5;
        ant.y = r + 0.5;
        g.ants.push(ant);
        g.stats.births++;
        checkMilestone(g);
      }
    }
  }
}

function buildFrontier(g, c, r) {
  if (c < 0 || r < 0 || c >= GRID.cols || r >= GRID.rows) return false;
  if (r < 2) return false;       // keep the entrance corridor open and readable
  if (g.grid[r][c].dug || g.builds.some(b => b.c === c && b.r === r)) return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => passable(g, c + dc, r + dr));
}

function pathBeside(g, a, target) {
  return bfs(g, cellOf(a.x, a.y), (c, r) => Math.abs(c - target.c) + Math.abs(r - target.r) === 1);
}

function updateInsideAnt(g, a, dt) {
  switch (a.state) {
    case 'idleIn': {
      // 1. Build the room Burrow asked for.
      const job = g.builds.find(b => !b.assigned && pathBeside(g, a, b) !== null);
      if (job) {
        job.assigned = true;
        a.build = job;
        a.path = pathBeside(g, a, job) || [];
        a.state = 'buildGo';
        break;
      }

      // 2. Empty the shared dock into the pantry by the hearth.
      if (dockTotal(g) > 0 && canHaul(g)) {
        const path = bfs(g, cellOf(a.x, a.y), (c, r) => c === ENTRANCE.c && r === ENTRANCE.r);
        if (path !== null) { a.path = path; a.state = 'haulGo'; break; }
      }

      // 3. Carry garden seeds up. The walk makes the handoff visible.
      if (g.seedStore > 0 && g.ledge < LEDGE_CAP) {
        const path = bfs(g, cellOf(a.x, a.y), (c, r) => c === ENTRANCE.c && r === ENTRANCE.r);
        if (path !== null) { a.path = path; a.state = 'seedGo'; break; }
      }

      wanderInside(g, a, dt);
      break;
    }
    case 'buildGo': {
      if (!a.build || !g.builds.includes(a.build)) { goIdleIn(a); break; }
      if (followPath(a, dt, ANT_SPEED_IN)) {
        a.timer = BUILD_TIME;
        a.state = 'building';
      }
      break;
    }
    case 'building': {
      if (!a.build || !g.builds.includes(a.build)) { goIdleIn(a); break; }
      a.timer -= dt;
      if (a.timer <= 0) {
        const job = a.build;
        const cell = g.grid[job.r][job.c];
        cell.dug = true;
        cell.kind = job.kind;
        cell.glowT = 2;
        g.builds.splice(g.builds.indexOf(job), 1);
        g.yearStats.rooms++;
        a.build = null;
        goIdleIn(a);
      }
      break;
    }
    case 'haulGo': {
      if (followPath(a, dt, haulSpeed(g))) {
        let n = haulLoad(g);
        a.carry = { nectar: 0, leaves: 0 };
        const wanted = resourceNeed(g);
        for (const type of [wanted, wanted === 'nectar' ? 'leaves' : 'nectar']) {
          const take = Math.min(n, g.dock[type], pantryFree(g, type));
          g.dock[type] -= take;
          a.carry[type] += take;
          n -= take;
        }
        if (a.carry.nectar + a.carry.leaves === 0) { goIdleIn(a); break; }
        const path = bfs(g, cellOf(a.x, a.y), (c, r) => c === HEARTH.c && r === HEARTH.r);
        a.path = path || [];
        a.state = 'haulHome';
      }
      break;
    }
    case 'haulHome': {
      if (followPath(a, dt, haulSpeed(g))) {
        g.store.nectar += a.carry ? a.carry.nectar : 0;
        g.store.leaves += a.carry ? a.carry.leaves : 0;
        goIdleIn(a);
      }
      break;
    }
    case 'seedGo': {
      if (followPath(a, dt, ANT_SPEED_IN)) {
        if (g.seedStore > 0 && g.ledge < LEDGE_CAP) {
          g.seedStore--;
          g.ledge++;
          toast(g, 'Burrow sent up a seed — plant it anywhere in the meadow 🌰', false, 'bloom');
        }
        goIdleIn(a);
      }
      break;
    }
    case 'goingOut': {
      if (followPath(a, dt, ANT_SPEED_IN)) {
        a.side = 'out';
        a.x = DOCK_POINT.x;
        a.y = DOCK_POINT.y;
        a.state = 'idleOut';
      }
      break;
    }
    default:
      goIdleIn(a);
  }
}

function wanderInside(g, a, dt) {
  a.wt -= dt;
  if (a.wt <= 0 || Math.hypot(a.wx - a.x, a.wy - a.y) < 0.08) {
    a.wt = 1 + Math.random() * 2.5;
    const cells = [];
    for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) {
      if (g.grid[r][c].dug) cells.push({ c, r });
    }
    const pick = cells[Math.floor(Math.random() * cells.length)] || HEARTH;
    const path = bfs(g, cellOf(a.x, a.y), (c, r) => c === pick.c && r === pick.r);
    if (path) a.path = path;
  }
  if (a.path.length) followPath(a, dt, 1.25);
}

function rebalance(g) {
  const winter = season(g).name === 'Winter';
  const active = g.edges.length;
  const targetOut = winter || active === 0
    ? 0
    : Math.min(active, Math.max(1, g.ants.length - 2));
  const outsideish = g.ants.filter(a => a.side === 'out' || a.state === 'goingOut').length;
  if (outsideish > targetOut) {
    const ant = g.ants.find(a => a.side === 'out' && (a.state === 'idleOut' || a.state === 'waitDock'))
      || (winter ? g.ants.find(a => a.side === 'out') : null);
    if (ant) { ant.state = 'goingIn'; ant.routeId = null; }
  } else if (outsideish < targetOut) {
    const ant = g.ants.find(a => a.side === 'in' && a.state === 'idleIn');
    if (ant) {
      const path = bfs(g, cellOf(ant.x, ant.y), (c, r) => c === ENTRANCE.c && r === ENTRANCE.r);
      if (path !== null) { ant.path = path; ant.state = 'goingOut'; }
    }
  }
}

function updateAnt(g, a, dt) {
  if (a.side === 'out') updateOutsideAnt(g, a, dt);
  else updateInsideAnt(g, a, dt);
}

// ---------- seasons, milestones, tick ----------
function updateWeather(g) {
  g.raining = season(g).events.some(ev => ev.kind === 'rain'
    && g.seasonT >= ev.t && g.seasonT < ev.t + ev.dur);
}

// A wish is the one moment the nest wants more than the meadow idly produces.
// It grows with the colony, so answering it always means pointing a prepared,
// well-rested meadow at one good for a season — never a formality.
function wishTarget(g, def) {
  const rooms = countKind(g, 'garden') + countKind(g, 'nursery');
  const scale = Math.min(2.6, 1 + rooms * 0.22);
  return {
    nectar: Math.round(def.target.nectar * scale),
    leaves: Math.round(def.target.leaves * scale),
  };
}

function wishAsk(target) {
  if (target.nectar && target.leaves) return `Bring ${target.nectar}🍯 and ${target.leaves}🍃`;
  return target.nectar ? `Bring ${target.nectar} nectar` : `Bring ${target.leaves} leaves`;
}

function wishOffer(g, type) {
  const target = wishTarget(g, WISH_DEFS[type]);
  return { ...WISH_DEFS[type], target, ask: wishAsk(target) };
}

function beginWishChoice(g) {
  if (season(g).name === 'Winter') {
    g.wish.offers = [];
    g.wish.active = null;
    return;
  }
  const pairs = [['brood', 'mulch'], ['brood', 'weave'], ['mulch', 'weave']];
  const pair = pairs[g.wish.round % pairs.length];
  g.wish.round++;
  g.wish.offers = pair.map(type => wishOffer(g, type));
  g.wish.active = null;
  g.wish.clearT = 0;
  g.wish.choiceT = 0;
}

function completeWish(g) {
  const wish = g.wish.active;
  if (!wish || wish.completed) return;
  wish.completed = true;
  g.wish.clearT = 5;
  g.stats.wishesCompleted++;

  if (wish.type === 'brood') {
    for (const row of g.grid) for (const cell of row) {
      if (cell.kind === 'nursery' && cell.active) cell.progress += 18;
    }
  } else if (wish.type === 'mulch') {
    for (const row of g.grid) for (const cell of row) {
      if (cell.kind === 'garden' && cell.active) cell.progress += 10;
    }
    addSeedProgress(g);
    addSeedProgress(g);
  } else {
    for (const row of g.grid) for (const cell of row) {
      if (cell.kind && cell.active) cell.progress += 9;
    }
  }
  toast(g, `${wish.icon} ${wish.title} complete — ${wish.reward.toLowerCase()}!`, false, 'all');
}

function updateWish(g, dt) {
  if (g.wish.offers.length) g.wish.choiceT += dt;
  if (g.wish.clearT <= 0) return;
  g.wish.clearT = Math.max(0, g.wish.clearT - dt);
  if (g.wish.clearT === 0) g.wish.active = null;
}

function applySeasonStart(g) {
  if (g.wish.active && !g.wish.active.completed) {
    toast(g, `${g.wish.active.title} drifted by — another wish will come.`, false, 'all');
  }
  if (season(g).name === 'Spring') {
    const ys = g.yearStats;
    g.postcard = {
      id: CARD_SEQ++,
      year: g.year,
      antsFrom: ys.antsStart,
      antsTo: g.ants.length,
      harvests: ys.harvests,
      planted: ys.planted,
      rooms: ys.rooms,
      score: score(g),
      tier: colonyTier(g.ants.length),
    };
    g.stats.antsByYear.push(g.ants.length);
    g.year++;
    g.yearStats = { antsStart: g.ants.length, harvests: 0, planted: 0, rooms: 0 };
  }
  beginWishChoice(g);
}

function checkMilestone(g) {
  while (g.ants.length >= milestoneThreshold(g.milestone)) {
    g.milestone++;
  }
}

function tick(g, dt) {
  if (g.gameOver) return;

  g.seasonT += dt;
  if (g.seasonT >= season(g).len) {
    g.seasonT -= season(g).len;
    g.seasonIdx = (g.seasonIdx + 1) % SEASONS.length;
    applySeasonStart(g);
  }
  updateWeather(g);
  updateWish(g, dt);
  updateSources(g, dt);
  updateWorks(g, dt);

  for (const e of g.edges) e.traffic = Math.max(0, (e.traffic || 0) - dt * 0.08);

  g.rebalanceT += dt;
  if (g.rebalanceT >= 0.45) {
    g.rebalanceT = 0;
    rebalance(g);
  }

  for (const ant of g.ants) updateAnt(g, ant, dt);
  updateRooms(g, dt);
}

// ---------- player commands ----------
function roomCost(kind) {
  if (kind === 'garden') return { nectar: 0, leaves: 2 };
  if (kind === 'nursery') return { nectar: 2, leaves: 0 };
  return { nectar: 2, leaves: 2 };
}

function command(g, role, cmd) {
  if (g.gameOver || !cmd) return;
  if (g.stats.cmds[role] !== undefined) g.stats.cmds[role]++;

  // Seasonal priorities belong to Burrow. Bloom sees the chosen delivery goal
  // and owns the route response, but cannot select the production reward.
  if (cmd.type === 'wish') {
    if (role !== 'burrow') return;
    const offer = g.wish.offers.find(item => item.type === cmd.wish);
    if (!offer) return;
    g.wish.active = {
      ...offer,
      target: { ...offer.target },
      progress: { nectar: 0, leaves: 0 },
      completed: false,
    };
    g.wish.offers = [];
    g.stats.wishChoices++;
    toast(g, `Burrow chose ${offer.icon} ${offer.title} — ${offer.ask.toLowerCase()}.`, false, 'all');
    return;
  }

  if (role === 'bloom') {
    if (cmd.type === 'route' || cmd.type === 'edge') {
      const id = cmd.type === 'route' ? (cmd.id | 0) : ((cmd.a | 0) === 0 ? (cmd.b | 0) : (cmd.a | 0));
      const src = sourceById(g, id);
      if (!src) return;
      const open = activeEdge(g, id);
      if (open) {
        g.edges.splice(g.edges.indexOf(open), 1);
        rebuildParent(g);
        return;
      }
      if (g.edges.length >= routeCap(g)) {
        toast(g, `All ${routeCap(g)} trails are humming — close one before opening another.`, true, 'bloom');
        return;
      }
      g.edges.push({ id: EDGE_SEQ++, a: 0, b: id, traffic: 0 });
      rebuildParent(g);
      return;
    }

    if (cmd.type === 'erase') {
      const i = g.edges.findIndex(e => e.id === (cmd.id | 0));
      if (i >= 0) { g.edges.splice(i, 1); rebuildParent(g); }
      return;
    }

    // A seed spent on a work changes a whole neighbourhood instead of one
    // patch — the same currency, two very different meadows.
    if (cmd.type === 'work') {
      if (g.ledge <= 0) {
        toast(g, 'No root-seed is waiting yet — Burrow gardens are slowly shaping one.', true, 'bloom');
        return;
      }
      const kind = cmd.kind === 'hedge' ? 'hedge' : 'waystation';
      const x = +cmd.x, y = +cmd.y;
      if (!isFinite(x) || !isFinite(y)) return;
      const problem = placeWorkProblem(g, kind, x, y);
      if (problem) { toast(g, problem, true, 'bloom'); return; }
      g.ledge--;
      const work = addWork(g, kind, x, y);
      const covered = g.sources.filter(src => workCovers(work, src)).length;
      toast(g, kind === 'waystation'
        ? `A waystation stands in the meadow — ${covered} patches now drop off close to home.`
        : `A hedgerow shelters ${covered} patches — they will rest back much faster.`,
      false, 'bloom');
      return;
    }

    if (cmd.type === 'plant') {
      if (g.ledge <= 0) {
        toast(g, 'No root-seed is waiting yet — Burrow gardens are slowly shaping one.', true, 'bloom');
        return;
      }
      const src = sourceById(g, cmd.id | 0);
      if (!src) return;
      if (src.planted) {
        toast(g, 'That patch is already deeply rooted.', false, 'bloom');
        return;
      }
      g.ledge--;
      src.planted = true;
      src.max += ROOT_BONUS;
      src.amt = src.max;
      src.regrowAcc = 0;
      g.stats.flowersPlanted++;
      g.yearStats.planted++;
      const ant = g.ants.find(a => a.side === 'out' && a.state === 'idleOut');
      if (ant) { ant.state = 'plantGo'; ant.px = src.x; ant.py = src.y; }
      toast(g, `${src.type === 'leaf' ? 'Leaf patch' : 'Flower patch'} rooted: fuller, faster, forever.`, false, 'bloom');
    }
    return;
  }

  if (role !== 'burrow') return;

  if (cmd.type === 'focus') {
    const next = ['garden', 'nursery', 'pantry'].includes(cmd.focus) ? cmd.focus : 'garden';
    if (next !== g.focus) {
      g.focus = next;
      g.stats.focusChanges++;
      g.stats.tends = g.stats.focusChanges;
      const name = next === 'garden' ? 'mushroom gardens' : (next === 'nursery' ? 'nurseries' : 'pantry paths');
      toast(g, `The colony's hum settles into the ${name}.`, false, 'burrow');
    }
    return;
  }

  if (cmd.type === 'brood') {
    g.broodOpen = !g.broodOpen;
    g.stats.broodChanges++;
    toast(g, g.broodOpen
      ? 'Nurseries reopened — nectar and fungus may flow into brood.'
      : 'Nurseries will rest after this cycle while the pantry builds reserves.', false, 'burrow');
    return;
  }

  const c = cmd.c | 0, r = cmd.r | 0;

  if (cmd.type === 'room' || cmd.type === 'build') {
    const kind = ['garden', 'nursery', 'larder'].includes(cmd.kind) ? cmd.kind : 'nursery';
    if (c < 0 || r < 0 || c >= GRID.cols || r >= GRID.rows) return;

    // Compatibility: an already-dug empty tunnel can become a room directly.
    const emptyTunnel = r >= 2 && !(c === HEARTH.c && r === HEARTH.r)
      && g.grid[r][c].dug && !g.grid[r][c].kind;
    if (!emptyTunnel && !buildFrontier(g, c, r)) {
      toast(g, 'Grow from the edge of an existing chamber.', true, 'burrow');
      return;
    }
    if (roomCount(g) + g.builds.length >= roomCap(g)) {
      toast(g, `The nest has room for ${roomCap(g)} chambers. Raise more ants to make the circle wider.`, true, 'burrow');
      return;
    }
    const cost = roomCost(kind);
    if (g.store.nectar < cost.nectar || g.store.leaves < cost.leaves) {
      const ask = kind === 'garden' ? 'A garden needs 2🍃 leaves.'
        : (kind === 'nursery' ? 'A nursery needs 2🍯 nectar.' : 'A larder needs 2🍯 nectar and 2🍃 leaves.');
      toast(g, `${ask} Ask Bloom to open the needed trail.`, true, 'burrow');
      return;
    }
    g.store.nectar -= cost.nectar;
    g.store.leaves -= cost.leaves;
    if (emptyTunnel) {
      g.grid[r][c].kind = kind;
      g.grid[r][c].glowT = 2;
      g.yearStats.rooms++;
    } else {
      g.builds.push({ c, r, kind, assigned: false });
    }
  }
}

// ---------- serialization ----------
function publicState(g) {
  const rooms = [];
  const grid = g.grid.map((row, r) => row.map((cell, c) => {
    if (!cell.dug) return '#';
    if (cell.kind === 'garden') {
      rooms.push(roomState(g, cell, c, r));
      return 'G';
    }
    if (cell.kind === 'nursery') {
      rooms.push(roomState(g, cell, c, r));
      return 'N';
    }
    if (cell.kind === 'larder') {
      rooms.push(roomState(g, cell, c, r));
      return 'L';
    }
    return '.';
  }).join(''));

  const need = resourceNeed(g);
  const next = milestoneThreshold(g.milestone);
  const roomUsed = roomCount(g) + g.builds.length;
  return {
    world: WORLD,
    gridDim: GRID,
    dockCap: DOCK_CAP,
    dockLane: DOCK_LANE,
    ledgeCap: LEDGE_CAP,
    seasons: SEASONS.map(s => ({ name: s.name, len: s.len, events: s.events })),
    year: g.year,
    seasonIdx: g.seasonIdx,
    seasonT: Math.round(g.seasonT * 10) / 10,
    seasonLen: season(g).len,
    raining: g.raining,
    winter: season(g).name === 'Winter',

    score: score(g),
    tier: colonyTier(g.ants.length),
    milestone: g.milestone,
    nextMilestone: next,
    growth: { now: g.ants.length, next },
    route: { used: g.edges.length, cap: routeCap(g) },
    room: { used: roomUsed, cap: roomCap(g) },
    need,
    nextSeason: SEASONS[(g.seasonIdx + 1) % SEASONS.length].name,

    store: { ...g.store },
    pantryCap: pantryCaps(g),
    demand: demandForecast(g),
    dock: { ...g.dock },
    seeds: { store: g.seedStore, ledge: g.ledge },
    works: g.works.map(w => ({
      id: w.id, kind: w.kind, x: w.x, y: w.y, r: WORK_RADIUS,
      held: wayTotal(w),
      cap: w.kind === 'waystation' ? WAY_CAP : 0,
      covers: g.sources.filter(src => workCovers(w, src)).map(src => src.id),
    })),
    worksCap: WORKS_CAP,
    workRadius: WORK_RADIUS,
    runners: g.works.filter(w => w.runner).map(w => ({
      x: Math.round(w.runner.x * 10) / 10,
      y: Math.round(w.runner.y * 10) / 10,
      c: (w.runner.carry.nectar ? 1 : 0) | (w.runner.carry.leaves ? 2 : 0),
    })),
    seedProgress: { now: g.seedAcc, next: seedThreshold(g) },
    focus: g.focus,
    workers: g.focus === 'garden'
      ? { pantry: 1, garden: 4, nursery: 1 }
      : (g.focus === 'nursery'
        ? { pantry: 1, garden: 1, nursery: 4 }
        : { pantry: 4, garden: 1, nursery: 1 }),
    larders: countKind(g, 'larder'),
    broodOpen: g.broodOpen,
    wish: {
      offers: g.wish.offers.map(item => ({
        type: item.type, icon: item.icon, title: item.title,
        ask: item.ask, reward: item.reward, target: { ...item.target },
      })),
      active: g.wish.active ? {
        type: g.wish.active.type,
        icon: g.wish.active.icon,
        title: g.wish.active.title,
        ask: g.wish.active.ask,
        reward: g.wish.active.reward,
        target: { ...g.wish.active.target },
        progress: { ...g.wish.active.progress },
        completed: !!g.wish.active.completed,
      } : null,
    },
    insidePace: Math.round(insidePace(g) * 100) / 100,

    queen: { ...g.queen },
    ants: g.ants.map(a => ({
      s: a.side === 'out' ? 1 : 0,
      x: Math.round(a.x * 100) / 100,
      y: Math.round(a.y * 100) / 100,
      c: a.carry
        ? (typeof a.carry === 'string'
          ? (a.carry === 'nectar' ? 1 : 2)
          : ((a.carry.nectar ? 1 : 0) | (a.carry.leaves ? 2 : 0)))
        : (a.state === 'seedGo' ? 4 : 0),
    })),
    sources: g.sources.map(s => ({
      id: s.id,
      x: s.x,
      y: s.y,
      type: s.type,
      amt: s.amt,
      max: s.max,
      pl: s.planted ? 1 : 0,
      trait: s.trait,
      favored: sourceFavored(g, s) ? 1 : 0,
      sprout: s.sproutT > 0 ? Math.ceil(s.sproutT) : 0,
      active: activeEdge(g, s.id) ? 1 : 0,
      tier: patchTier(s),
      yield: harvestYield(g, s),
      hedge: hedged(g, s) ? 1 : 0,
      near: stationFor(g, s) || g.works.some(w => w.kind === 'waystation' && workCovers(w, s)) ? 1 : 0,
      fam: Math.max(0, ...g.ants.filter(a => a.side === 'out' && a.routeId === s.id).map(a => a.fam || 0)),
    })),
    edges: g.edges.map(e => ({
      id: e.id,
      a: 0,
      b: e.b,
      traffic: Math.round((e.traffic || 0) * 100) / 100,
    })),
    parent: g.parent,

    grid,
    rooms,
    builds: g.builds.map(b => ({ c: b.c, r: b.r, kind: b.kind })),
    digs: g.builds.map(b => ({ c: b.c, r: b.r, kind: b.kind })),

    stats: {
      harvests: g.stats.gardenHarvests,
      births: g.stats.births,
      planted: g.stats.flowersPlanted,
      tends: g.stats.tends,
      focusChanges: g.stats.focusChanges,
      wishChoices: g.stats.wishChoices,
      wishesCompleted: g.stats.wishesCompleted,
      broodChanges: g.stats.broodChanges,
      delivered: g.stats.delivered,
    },
    postcard: g.postcard,
    toasts: g.toasts,
    gameOver: false,
    overMsg: '',
  };
}

function roomState(g, cell, c, r) {
  if (cell.kind === 'larder') {
    return {
      c, r, kind: cell.kind, active: 0, progress: 0, cycles: 0,
      pace: 0, bonus: 0, focused: 0, glow: cell.glowT > 0 ? 1 : 0, waiting: null,
    };
  }
  const total = cell.kind === 'garden' ? GARDEN_TIME : NURSERY_TIME;
  let waiting = null;
  if (cell.active && cell.kind === 'garden' && cell.progress >= total
    && g.store.fungus >= pantryCaps(g).fungus) waiting = 'space';
  if (!cell.active) {
    if (cell.kind === 'garden') {
      if (g.store.fungus >= pantryCaps(g).fungus) waiting = 'space';
      else if (g.store.leaves < 1) waiting = 'leaf';
    }
    if (cell.kind === 'nursery') {
      if (!g.broodOpen) waiting = 'reserved';
      else if (g.store.nectar < 2) waiting = 'nectar';
      else if (g.store.fungus < 1) waiting = 'fungus';
    }
  }
  return {
    c, r,
    kind: cell.kind,
    active: cell.active ? 1 : 0,
    progress: Math.round(clamp(cell.progress / total, 0, 1) * 100) / 100,
    cycles: cell.cycles,
    pace: Math.round(roomPace(g, cell, c, r) * 100) / 100,
    bonus: Math.round(roomBonus(g, cell, c, r) * 100),
    focused: g.focus === cell.kind ? 1 : 0,
    glow: cell.glowT > 0 ? 1 : 0,
    waiting,
  };
}

// Old climate exports remain as harmless constants so external diagnostics do
// not crash; climate is deliberately no longer a player-facing system.
function frostRow() { return -1; }
function dampRow() { return GRID.rows + 1; }
function inComfort() { return true; }
function cellT() { return 21; }
function tempFit() { return 1; }
function outsideT() { return 16; }
function earthT() { return 16; }
const BROOD_T = { lo: 0, hi: 99, best: 21 };
const GARDEN_T = { lo: 0, hi: 99, best: 21 };

module.exports = {
  createGame,
  tick,
  command,
  publicState,
  SEASONS,
  GRID,
  storeTotals,
  stockCaps,
  score,
  colonyTier,
  routeCap,
  roomCap,
  roomCount,
  pantryCaps,
  resourceNeed,
  sourceFavored,
  pantryFree,
  dockFree,
  patchTier,
  patchFill,
  placeWorkProblem,
  workRadius,
  worksCap,
  harvestYield,
  buildFrontier,
  frostRow,
  dampRow,
  inComfort,
  cellT,
  tempFit,
  outsideT,
  earthT,
  BROOD_T,
  GARDEN_T,
};
