// Bloom & Burrow — authoritative simulation, v15 "the little hum".
//
// The whole game is one friendly loop shared by two people:
//
//   BLOOM opens scent trails -> ants bring nectar and leaves home
//   BURROW grows gardens -> fungus and seeds
//   BURROW grows nurseries -> more ants
//   seeds return to BLOOM -> permanent flowers -> a larger colony
//
// There are no survival traps, upkeep chores, worker sliders, room climates,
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

const DOCK_CAP = 20;
const LEDGE_CAP = 2;
const ANT_SPEED_OUT = 125;
const ANT_SPEED_IN = 3.0;
const HARVEST_TIME = 0.9;
const BUILD_TIME = 2.8;
const HAUL_LOAD = 2;

const GARDEN_TIME = 30;
const NURSERY_TIME = 65;
const ROOT_BONUS = 6;

const SEASONS = [
  { name: 'Spring', len: 52, events: [{ t: 14, dur: 6, kind: 'rain' }] },
  { name: 'Summer', len: 52, events: [] },
  { name: 'Autumn', len: 46, events: [{ t: 20, dur: 7, kind: 'rain' }] },
  { name: 'Winter', len: 24, events: [] },
];

let TOAST_SEQ = 1;
let SOURCE_SEQ = 1;
let EDGE_SEQ = 1;
let CARD_SEQ = 1;

// ---------- construction ----------
function blankCell() {
  return {
    dug: false,
    kind: null,                 // garden | nursery | null (plain tunnel)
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
    parent: { 0: null },        // retained as a useful public/debug shape
    builds: [],
    toasts: [],

    store: { nectar: 7, leaves: 7, fungus: 1 },
    dock: { nectar: 0, leaves: 0 },
    seedStore: 0,
    ledge: 1,
    seedAcc: 0,
    focus: 'garden',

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
  g.grid[3][3].progress = 14;
  g.grid[3][5].active = true;
  g.grid[3][5].progress = 32;
  g.store.leaves--;
  g.store.nectar -= 2;
  g.store.fungus--;

  for (let i = 0; i < 8; i++) g.ants.push(newAnt(i < 3 ? 'out' : 'in'));

  // Starter geography is intentionally composed, not random: both resources
  // are obvious and in reach, and farther patches invite later rerouting.
  const starters = [
    ['nectar', 790, 185, 8],
    ['leaf', 750, 445, 8],
    ['nectar', 560, 330, 10],
    ['leaf', 430, 145, 11],
    ['nectar', 285, 455, 12],
    ['leaf', 135, 285, 13],
    ['nectar', 215, 100, 10],
    ['leaf', 590, 520, 10],
  ];
  for (const [type, x, y, max] of starters) addPatch(g, type, x, y, max, false);

  return g;
}

function newAnt(side) {
  if (side === 'out') {
    return {
      side, state: 'idleOut',
      x: DOCK_POINT.x - 35 - Math.random() * 35,
      y: DOCK_POINT.y + (Math.random() - 0.5) * 55,
      path: [], carry: null, routeId: null, timer: 0,
      wx: 0, wy: 0, wt: 0, build: null,
    };
  }
  return {
    side, state: 'idleIn',
    x: 3.4 + Math.random() * 1.2,
    y: 1.8 + Math.random() * 1.2,
    path: [], carry: null, routeId: null, timer: 0,
    wx: 0, wy: 0, wt: 0, build: null,
  };
}

// ---------- small helpers ----------
function season(g) { return SEASONS[g.seasonIdx]; }

function milestoneThreshold(n) {
  return n < 4 ? [10, 14, 20, 28][n] : 28 + (n - 3) * 10;
}

function routeCap(g) { return Math.min(8, 3 + Math.ceil(g.milestone / 2)); }
function roomCap(g) { return Math.min(18, 3 + g.milestone); }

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

function stockCaps() { return 999; }

function score(g) {
  return g.ants.length * 10
    + g.stats.gardenHarvests * 3
    + g.stats.flowersPlanted * 6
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

function rebuildParent(g) {
  g.parent = { 0: null };
  for (const e of g.edges) g.parent[e.b] = 0;
}

// ---------- meadow ----------
function addPatch(g, type, x, y, max, planted) {
  const src = {
    id: SOURCE_SEQ++,
    type,
    x: Math.round(x),
    y: Math.round(y),
    amt: max,
    max,
    planted: !!planted,
    sproutT: 0,
    regrowAcc: 0,
  };
  g.sources.push(src);
  return src;
}

function sourceRegrowSeconds(g, src) {
  const sn = season(g).name;
  if (sn === 'Winter') return Infinity;
  if (src.planted) return sn === 'Spring' ? 5.5 : (sn === 'Summer' ? 7 : 11);
  if (src.type === 'nectar') return sn === 'Spring' ? 8 : (sn === 'Summer' ? 11 : 17);
  return sn === 'Autumn' ? 7 : (sn === 'Summer' ? 12 : 15);
}

function updateSources(g, dt) {
  for (const src of g.sources) {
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
  const gardens = Math.max(1, countKind(g, 'garden'));
  const nurseries = Math.max(1, countKind(g, 'nursery'));
  const nectarOnWay = g.store.nectar + g.dock.nectar;
  const leavesOnWay = g.store.leaves + g.dock.leaves;
  const nectarPressure = nurseries * 5 - nectarOnWay;
  const leafPressure = gardens * 4 - leavesOnWay;
  return nectarPressure >= leafPressure ? 'nectar' : 'leaves';
}

function pickSource(g) {
  const live = g.edges
    .map(e => sourceById(g, e.b))
    .filter(s => s && s.amt > 0 && s.sproutT <= 0);
  if (!live.length || dockTotal(g) >= DOCK_CAP) return null;
  const wanted = resourceNeed(g);
  const assigned = new Map();
  for (const ant of g.ants) {
    if (ant.side !== 'out' || !ant.routeId) continue;
    if (!['routeOut', 'harvest', 'routeBack'].includes(ant.state)) continue;
    assigned.set(ant.routeId, (assigned.get(ant.routeId) || 0) + 1);
  }
  live.sort((a, b) => {
    const aScore = (assigned.get(a.id) || 0) * 100
      - (sourceGood(a) === wanted ? 8 : 0) - a.amt / Math.max(1, a.max);
    const bScore = (assigned.get(b.id) || 0) * 100
      - (sourceGood(b) === wanted ? 8 : 0) - b.amt / Math.max(1, b.max);
    return aScore - bScore;
  });
  return live[0];
}

function outsideSpeed(g) {
  const sn = season(g).name;
  const seasonal = sn === 'Summer' ? 1.12 : (sn === 'Autumn' ? 0.92 : 1);
  return ANT_SPEED_OUT * seasonal * (g.raining ? 0.86 : 1);
}

function updateOutsideAnt(g, a, dt) {
  switch (a.state) {
    case 'idleOut': {
      if (season(g).name === 'Winter') { a.state = 'goingIn'; break; }
      const src = pickSource(g);
      if (src) {
        a.routeId = src.id;
        a.state = 'routeOut';
      } else {
        wanderOutside(a, dt);
      }
      break;
    }
    case 'routeOut': {
      const src = sourceById(g, a.routeId);
      if (!src || season(g).name === 'Winter') { a.state = 'routeBack'; break; }
      if (moveToward(a, src.x, src.y, outsideSpeed(g), dt, 4)) {
        if (src.amt > 0) { a.timer = HARVEST_TIME; a.state = 'harvest'; }
        else a.state = 'routeBack';
      }
      break;
    }
    case 'harvest': {
      const src = sourceById(g, a.routeId);
      if (!src || src.amt <= 0 || season(g).name === 'Winter') { a.state = 'routeBack'; break; }
      a.timer -= dt;
      if (a.timer <= 0) {
        src.amt--;
        a.carry = sourceGood(src);
        a.state = 'routeBack';
      }
      break;
    }
    case 'routeBack':
    case 'goingIn': {
      if (moveToward(a, DOCK_POINT.x, DOCK_POINT.y, outsideSpeed(g) * 1.08, dt, 4)) {
        if (a.carry && dockTotal(g) < DOCK_CAP) {
          g.dock[a.carry]++;
          g.stats.delivered++;
          const e = activeEdge(g, a.routeId);
          if (e) e.traffic = Math.min(1.4, (e.traffic || 0) + 0.3);
          a.carry = null;
        }
        a.routeId = null;
        if (a.state === 'goingIn' || season(g).name === 'Winter') {
          a.side = 'in';
          a.x = ENTRANCE.c + 0.5;
          a.y = ENTRANCE.r + 0.5;
          goIdleIn(a);
        } else if (dockTotal(g) >= DOCK_CAP) {
          a.state = 'waitDock';
        } else {
          a.state = 'idleOut';
        }
      }
      break;
    }
    case 'waitDock': {
      if (a.carry && dockTotal(g) < DOCK_CAP) {
        g.dock[a.carry]++;
        g.stats.delivered++;
        a.carry = null;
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
  const rooms = Math.max(2, roomCount(g));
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
  const gardens = adjacent(g, c, r, other => other.kind === 'garden');
  if (cell.kind === 'garden') return Math.min(0.3, gardens * 0.1);
  const byHearth = Math.max(Math.abs(c - HEARTH.c), Math.abs(r - HEARTH.r)) <= 1;
  return Math.min(0.5, gardens * 0.18 + (byHearth ? 0.15 : 0));
}

function roomPace(g, cell, c, r) {
  const focus = g.focus === cell.kind ? 1.4 : 0.72;
  return insidePace(g) * focus * (1 + roomBonus(g, cell, c, r));
}

function seedThreshold(g) { return 6 + g.stats.flowersPlanted * 2; }

function addSeedProgress(g) {
  if (g.sources.every(source => source.planted)) return;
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
  if (cell.kind === 'garden' && g.store.leaves >= 1) {
    g.store.leaves--;
    cell.active = true;
    cell.progress = 0;
  } else if (cell.kind === 'nursery' && g.store.nectar >= 2 && g.store.fungus >= 1) {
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
      if (dockTotal(g) > 0) {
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
      if (followPath(a, dt, ANT_SPEED_IN)) {
        let n = HAUL_LOAD;
        a.carry = { nectar: 0, leaves: 0 };
        const wanted = resourceNeed(g);
        for (const type of [wanted, wanted === 'nectar' ? 'leaves' : 'nectar']) {
          const take = Math.min(n, g.dock[type]);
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
      if (followPath(a, dt, ANT_SPEED_IN)) {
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

function applySeasonStart(g) {
  if (season(g).name !== 'Spring') return;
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
  updateSources(g, dt);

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
  return kind === 'garden'
    ? { type: 'leaves', amount: 2 }
    : { type: 'nectar', amount: 2 };
}

function command(g, role, cmd) {
  if (g.gameOver || !cmd) return;
  if (g.stats.cmds[role] !== undefined) g.stats.cmds[role]++;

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
    const next = cmd.focus === 'nursery' ? 'nursery' : 'garden';
    if (next !== g.focus) {
      g.focus = next;
      g.stats.focusChanges++;
      g.stats.tends = g.stats.focusChanges;
      toast(g, `The colony's hum settles into the ${next === 'garden' ? 'mushroom gardens' : 'nurseries'}.`, false, 'burrow');
    }
    return;
  }

  const c = cmd.c | 0, r = cmd.r | 0;

  if (cmd.type === 'room' || cmd.type === 'build') {
    const kind = cmd.kind === 'garden' ? 'garden' : 'nursery';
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
    if (g.store[cost.type] < cost.amount) {
      toast(g, `${kind === 'garden' ? 'A garden needs 2🍃 leaves.' : 'A nursery needs 2🍯 nectar.'} Ask Bloom to open that trail.`, true, 'burrow');
      return;
    }
    g.store[cost.type] -= cost.amount;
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
    return '.';
  }).join(''));

  const need = resourceNeed(g);
  const next = milestoneThreshold(g.milestone);
  const roomUsed = roomCount(g) + g.builds.length;
  return {
    world: WORLD,
    gridDim: GRID,
    dockCap: DOCK_CAP,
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

    store: { ...g.store },
    dock: { ...g.dock },
    seeds: { store: g.seedStore, ledge: g.ledge },
    seedProgress: { now: g.seedAcc, next: seedThreshold(g) },
    focus: g.focus,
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
      sprout: s.sproutT > 0 ? Math.ceil(s.sproutT) : 0,
      active: activeEdge(g, s.id) ? 1 : 0,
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
      delivered: g.stats.delivered,
    },
    postcard: g.postcard,
    toasts: g.toasts,
    gameOver: false,
    overMsg: '',
  };
}

function roomState(g, cell, c, r) {
  const total = cell.kind === 'garden' ? GARDEN_TIME : NURSERY_TIME;
  let waiting = null;
  if (!cell.active) {
    if (cell.kind === 'garden' && g.store.leaves < 1) waiting = 'leaf';
    if (cell.kind === 'nursery') {
      if (g.store.nectar < 2) waiting = 'nectar';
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
  resourceNeed,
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
