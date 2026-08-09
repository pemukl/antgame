// A gentle partner bot for Bloom & Burrow v15.
// It makes the same infrequent, structural decisions as a person: commit one
// forager to a trail, root a favourite patch, arrange rooms, and shift focus.

'use strict';

const {
  command,
  routeCap,
  roomCap,
  roomCount,
  resourceNeed,
  GRID,
} = require('./game');

const ROOM_SITES = [
  [4, 3], [3, 2], [5, 2], [2, 3], [6, 3], [4, 4], [3, 4], [5, 4],
  [2, 2], [6, 2], [2, 4], [6, 4], [4, 5], [3, 5], [5, 5],
  [1, 3], [7, 3], [2, 5], [6, 5], [4, 6], [3, 6], [5, 6],
];

function newBotState() {
  return { thinkT: 0, routeT: 0, focusT: 0 };
}

function hasActiveRoute(g, id) { return g.edges.some(e => e.b === id); }

function meadowAct(g, st) {
  if (g.ledge > 0) {
    const wanted = resourceNeed(g);
    const patch = g.sources
      .filter(s => !s.planted)
      .sort((a, b) => {
        const av = (sourceGood(a) === wanted ? 20 : 0) + a.max - a.amt;
        const bv = (sourceGood(b) === wanted ? 20 : 0) + b.max - b.amt;
        return bv - av;
      })[0];
    if (patch) {
      command(g, 'bloom', { type: 'plant', id: patch.id });
      return;
    }
  }

  if (st.routeT > 0) return;
  const wanted = resourceNeed(g);

  if (g.edges.length >= routeCap(g)) {
    const open = g.edges
      .map(e => g.sources.find(src => src.id === e.b))
      .filter(Boolean)
      .sort((a, b) => a.amt - b.amt)[0];
    const alternative = g.sources
      .filter(s => !hasActiveRoute(g, s.id) && s.amt > Math.max(3, s.max * 0.55))
      .sort((a, b) => {
        const av = (sourceGood(a) === wanted ? 20 : 0) + a.amt;
        const bv = (sourceGood(b) === wanted ? 20 : 0) + b.amt;
        return bv - av;
      })[0];
    if (open && alternative && (open.amt === 0 || sourceGood(open) !== wanted)) {
      command(g, 'bloom', { type: 'route', id: open.id });
      command(g, 'bloom', { type: 'route', id: alternative.id });
      st.routeT = 12;
    }
    return;
  }

  const candidate = g.sources
    .filter(s => !hasActiveRoute(g, s.id))
    .sort((a, b) => {
      const av = (sourceGood(a) === wanted ? 20 : 0) + a.amt + (a.planted ? 4 : 0);
      const bv = (sourceGood(b) === wanted ? 20 : 0) + b.amt + (b.planted ? 4 : 0);
      return bv - av;
    })[0];
  if (candidate) {
    command(g, 'bloom', { type: 'route', id: candidate.id });
    st.routeT = 4;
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

  if (st.focusT <= 0) {
    const fungusBuffer = Math.max(2, nurseries * 1.4);
    const desired = g.store.fungus < fungusBuffer || g.store.leaves > g.store.nectar + 3
      ? 'garden'
      : 'nursery';
    if (desired !== g.focus) {
      command(g, 'burrow', { type: 'focus', focus: desired });
      st.focusT = 16;
      return;
    }
  }

  if (roomCount(g) + g.builds.length >= roomCap(g)) return;
  const kind = gardens <= nurseries ? 'garden' : 'nursery';
  const canPay = kind === 'garden' ? g.store.leaves >= 2 : g.store.nectar >= 2;
  if (!canPay) return;

  const site = ROOM_SITES
    .filter(([c, r]) => isFrontier(g, c, r))
    .sort(([ac, ar], [bc, br]) => {
      const aGardens = adjacentGardens(g, ac, ar);
      const bGardens = adjacentGardens(g, bc, br);
      const aHearth = Math.max(Math.abs(ac - 4), Math.abs(ar - 2)) <= 1 ? 1 : 0;
      const bHearth = Math.max(Math.abs(bc - 4), Math.abs(br - 2)) <= 1 ? 1 : 0;
      const aScore = kind === 'garden' ? aGardens : aGardens * 2 + aHearth;
      const bScore = kind === 'garden' ? bGardens : bGardens * 2 + bHearth;
      return bScore - aScore;
    })[0];
  if (site) command(g, 'burrow', { type: 'room', kind, c: site[0], r: site[1] });
}

function act(g, role, st, dt) {
  if (g.gameOver) return;
  st.thinkT += dt;
  st.routeT = Math.max(0, st.routeT - dt);
  st.focusT = Math.max(0, st.focusT - dt);
  if (st.thinkT < 1.5) return;
  st.thinkT = 0;
  if (role === 'bloom') meadowAct(g, st);
  else burrowAct(g, st);
}

module.exports = { newBotState, act };
