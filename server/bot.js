// A gentle partner bot for Bloom & Burrow v19.
// It makes the same infrequent, structural decisions as a person: work a patch
// while it is brimming, move the forager on when it thins, root a favourite
// patch, arrange rooms, and shift focus.

'use strict';

const {
  command,
  routeCap,
  roomCap,
  roomCount,
  pantryCaps,
  resourceNeed,
  sourceFavored,
  pantryFree,
  dockFree,
  patchFill,
  harvestYield,
  placeWorkProblem,
  workRadius,
  worksCap,
  GRID,
} = require('./game');

const ROOM_SITES = [
  [4, 3], [3, 2], [5, 2], [2, 3], [6, 3], [4, 4], [3, 4], [5, 4],
  [2, 2], [6, 2], [2, 4], [6, 4], [4, 5], [3, 5], [5, 5],
  [1, 3], [7, 3], [2, 5], [6, 5], [4, 6], [3, 6], [5, 6],
];

function newBotState() {
  return { thinkT: 0, routeT: 0, focusT: 0, broodT: 0 };
}

function hasActiveRoute(g, id) { return g.edges.some(e => e.b === id); }

// A seed can strengthen one patch or build a work that changes a whole
// neighbourhood. The bot builds while good ground is left, then roots.
function bestWorkSpot(g) {
  const spots = [];
  for (let i = 0; i < g.sources.length; i++) {
    for (let j = i + 1; j < g.sources.length; j++) {
      const a = g.sources[i], b = g.sources[j];
      spots.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      for (let k = j + 1; k < g.sources.length; k++) {
        const c = g.sources[k];
        spots.push({ x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 });
      }
    }
  }
  let best = null;
  for (const spot of spots) {
    if (placeWorkProblem(g, 'waystation', spot.x, spot.y)) continue;
    const covered = g.sources.filter(src => Math.hypot(src.x - spot.x, src.y - spot.y) <= workRadius());
    if (covered.length < 2) continue;
    // A waystation is worth most over patches that are a long walk from the
    // dock; a hedgerow over the patches the pantry leans on hardest.
    const walk = covered.reduce((sum, src) => sum + Math.hypot(975 - src.x, 310 - src.y), 0) / covered.length;
    const score = covered.length * 60 + walk;
    if (!best || score > best.score) best = { ...spot, score, covered: covered.length, walk };
  }
  return best;
}

function meadowAct(g, st) {
  if (g.ledge > 0) {
    const spot = bestWorkSpot(g);
    // Build first while the meadow has open ground: works help every patch
    // they cover, where a root only ever helps one.
    if (spot && g.works.length < worksCap()) {
      const kind = spot.walk > 520 ? 'waystation' : 'hedge';
      command(g, 'bloom', { type: 'work', kind, x: Math.round(spot.x), y: Math.round(spot.y) });
      return;
    }
  }

  if (g.ledge > 0) {
    const wanted = resourceNeed(g);
    const patch = g.sources
      .filter(s => !s.planted)
      .sort((a, b) => {
        const av = (sourceGood(a) === wanted ? 20 : 0) + (sourceFavored(g, a) ? 10 : 0) + a.max - a.amt;
        const bv = (sourceGood(b) === wanted ? 20 : 0) + (sourceFavored(g, b) ? 10 : 0) + b.max - b.amt;
        return bv - av;
      })[0];
    if (patch) {
      command(g, 'bloom', { type: 'plant', id: patch.id });
      return;
    }
  }

  if (st.routeT > 0) return;
  const wanted = resourceNeed(g);

  // Nothing reassigns foragers behind Bloom's back any more, so the mix that
  // reaches the pantry is whatever the trails say. A good the nest cannot
  // store is worth almost nothing, however lush the patch looks.
  const goodValue = good => {
    const room = pantryFree(g, good) + dockFree(g, good);
    if (room <= 1) return 0.05;
    return (good === wanted ? 1.7 : 0.7) * Math.min(1, room / 6);
  };

  // What one forager-trip is worth right now: yield the nest can use, minus
  // the walk. Fullness breaks ties toward patches with a long brimming run.
  const worth = src => harvestYield(g, src) * 10 * goodValue(sourceGood(src))
    + patchFill(src) * 3
    + (src.planted ? 2 : 0)
    - Math.hypot(975 - src.x, 310 - src.y) / 90;

  const rested = g.sources
    .filter(s => !hasActiveRoute(g, s.id) && !s.sprout)
    .sort((a, b) => worth(b) - worth(a))[0];
  if (!rested) return;

  if (g.edges.length < routeCap(g)) {
    command(g, 'bloom', { type: 'route', id: rested.id });
    st.routeT = 4;
    return;
  }

  // Rotation: pull the forager off the tiredest trail once a rested patch is
  // clearly worth more, and let the tired one breathe back to brimming.
  const tired = g.edges
    .map(e => g.sources.find(src => src.id === e.b))
    .filter(Boolean)
    .sort((a, b) => worth(a) - worth(b))[0];
  if (tired && worth(rested) > worth(tired) + 10) {
    command(g, 'bloom', { type: 'route', id: tired.id });
    command(g, 'bloom', { type: 'route', id: rested.id });
    st.routeT = 7;
  }
}

function sourceGood(source) { return source.type === 'leaf' ? 'leaves' : 'nectar'; }

function isFrontier(g, c, r) {
  if (c < 0 || r < 2 || c >= GRID.cols || r >= GRID.rows) return false;
  if (g.grid[r][c].dug) return !g.grid[r][c].kind && !(c === 4 && r === 2);
  if (g.builds.some(b => b.c === c && b.r === r)) return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => {
    const nc = c + dc, nr = r + dr;
    return nc >= 0 && nr >= 0 && nc < GRID.cols && nr < GRID.rows && g.grid[nr][nc].dug;
  });
}

function adjacentGardens(g, c, r) {
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dc && !dr) continue;
    const row = g.grid[r + dr];
    if (row && row[c + dc] && row[c + dc].kind === 'garden') n++;
  }
  return n;
}

function burrowAct(g, st) {
  const gardens = g.grid.flat().filter(c => c.kind === 'garden').length;
  const nurseries = g.grid.flat().filter(c => c.kind === 'nursery').length;
  const larders = g.grid.flat().filter(c => c.kind === 'larder').length;

  if (g.wish.offers.length && g.wish.choiceT >= 4) {
    const unrooted = g.sources.some(source => !source.planted);
    const scored = g.wish.offers.map(offer => {
      let value = 0;
      if (offer.type === 'brood') value = nurseries * 2 + g.store.fungus * 1.5 - g.store.nectar * 0.15;
      if (offer.type === 'mulch') value = gardens + Math.max(0, nurseries * 2 - g.store.fungus) + (unrooted ? 3 : 0);
      if (offer.type === 'weave') value = 4 + Math.min(g.store.nectar, g.store.leaves) * 0.2;
      return { offer, value };
    }).sort((a, b) => b.value - a.value);
    command(g, 'burrow', { type: 'wish', wish: scored[0].offer.type });
    return;
  }

  if (st.broodT <= 0) {
    const broodWish = g.wish.active && g.wish.active.type === 'brood' && !g.wish.active.completed;
    const buffer = Math.max(2, Math.ceil(nurseries * 0.8));
    const shouldOpen = broodWish
      ? g.store.fungus >= 1 && g.store.nectar >= 2
      : g.store.fungus >= buffer && g.store.nectar >= Math.max(2, nurseries * 2);
    if (shouldOpen !== g.broodOpen) {
      command(g, 'burrow', { type: 'brood' });
      st.broodT = 18;
      return;
    }
  }

  if (st.focusT <= 0) {
    const fungusBuffer = Math.max(2, nurseries * 1.4);
    const caps = pantryCaps(g);
    const pantryHasRoom = g.store.nectar < caps.nectar || g.store.leaves < caps.leaves;
    const dockPressure = g.dock.nectar + g.dock.leaves >= 7;
    const desired = dockPressure && pantryHasRoom
      ? 'pantry'
      : (g.store.fungus < fungusBuffer || g.store.leaves > g.store.nectar + 3
        ? 'garden'
        : 'nursery');
    if (desired !== g.focus) {
      command(g, 'burrow', { type: 'focus', focus: desired });
      st.focusT = 16;
      return;
    }
  }

  if (roomCount(g) + g.builds.length >= roomCap(g)) return;
  const caps = pantryCaps(g);
  // Storage only pays once there is production worth buffering: a burst of
  // deliveries is a reason to hatch and plant more, not to line the walls.
  const pressure = gardens + nurseries >= 4
    && (g.store.nectar >= caps.nectar * 0.9
      || g.store.leaves >= caps.leaves * 0.9
      || g.store.fungus >= caps.fungus * 0.9);
  const desiredLarders = Math.min(3, Math.floor((gardens + nurseries) / 4));
  const kind = (larders < desiredLarders || (pressure && larders < 3))
    ? 'larder'
    // One garden (1🍄 per 30s) keeps roughly two nurseries (1🍄 per 65s) fed.
    // Building them 1:1 just piles up fungus with nowhere to go.
    : (nurseries > gardens * 1.3 ? 'garden' : 'nursery');
  const canPay = kind === 'garden' ? g.store.leaves >= 2
    : (kind === 'nursery' ? g.store.nectar >= 2 : g.store.nectar >= 2 && g.store.leaves >= 2);
  if (!canPay) return;

  const site = ROOM_SITES
    .filter(([c, r]) => isFrontier(g, c, r))
    .sort(([ac, ar], [bc, br]) => {
      const aGardens = adjacentGardens(g, ac, ar);
      const bGardens = adjacentGardens(g, bc, br);
      const aHearth = Math.max(Math.abs(ac - 4), Math.abs(ar - 2)) <= 1 ? 1 : 0;
      const bHearth = Math.max(Math.abs(bc - 4), Math.abs(br - 2)) <= 1 ? 1 : 0;
      const aScore = kind === 'garden' ? aGardens : (kind === 'nursery' ? aGardens * 2 + aHearth : -aHearth);
      const bScore = kind === 'garden' ? bGardens : (kind === 'nursery' ? bGardens * 2 + bHearth : -bHearth);
      return bScore - aScore;
    })[0];
  if (site) command(g, 'burrow', { type: 'room', kind, c: site[0], r: site[1] });
}

function act(g, role, st, dt) {
  if (g.gameOver) return;
  st.thinkT += dt;
  st.routeT = Math.max(0, st.routeT - dt);
  st.focusT = Math.max(0, st.focusT - dt);
  st.broodT = Math.max(0, st.broodT - dt);
  if (st.thinkT < 1.5) return;
  st.thinkT = 0;
  if (role === 'bloom') meadowAct(g, st);
  else burrowAct(g, st);
}

module.exports = { newBotState, act };
