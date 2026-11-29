// A gentle partner bot for Bloom & Burrow v21's simple demo loop.
// It makes the same infrequent, structural decisions as a person: work a patch
// while it is brimming, move the forager on when it thins, root a favourite
// patch, and alternate between gardens and nurseries.

'use strict';

const {
  command,
  routeCap,
  roomCap,
  roomCount,
  resourceNeed,
  sourceFavored,
  pantryFree,
  dockFree,
  patchFill,
  harvestYield,
  GRID,
} = require('./game');

const ROOM_SITES = [
  [4, 3], [3, 2], [5, 2], [2, 3], [6, 3], [4, 4], [3, 4], [5, 4],
  [2, 2], [6, 2], [2, 4], [6, 4], [4, 5], [3, 5], [5, 5],
  [1, 3], [7, 3], [2, 5], [6, 5], [4, 6], [3, 6], [5, 6],
];

function newBotState() {
  return { thinkT: 0, routeT: 0 };
}

function hasActiveRoute(g, id) { return g.edges.some(e => e.b === id); }

function meadowAct(g, st) {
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
    // The same one-tap rotation a person uses: choosing the fresh patch moves
    // the forager off the meadow's most depleted active patch automatically.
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

  if (roomCount(g) + g.builds.length >= roomCap(g)) return;
  // One garden cycles about twice as often as a nursery, so a roughly even
  // layout keeps the simple leaf → fungus → ant chain moving.
  const kind = nurseries > gardens * 1.3 ? 'garden' : 'nursery';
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
  if (st.thinkT < 1.5) return;
  st.thinkT = 0;
  if (role === 'bloom') meadowAct(g, st);
  else burrowAct(g, st);
}

module.exports = { newBotState, act };
