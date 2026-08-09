// Bot partner — fills the other role so you can test solo, and drives the
// headless balance harness. v7 strategies:
//  - Bloom: connects food into a dock-rooted tree (nearest-node attach),
//    prunes husk leaves, plants seeds as junction hubs partway to the wilds,
//    warns before winter and before the melt, recalls ahead of the frost.
//  - Burrow: digs a summer wing (shallow gardens) and a winter wing (deep
//    bunker + nursery + gardens), farms on cooldown, tap-feeds the brood,
//    walks the queen down ahead of the frost and up at the thaw.

'use strict';

const { command, storeTotals, stockCaps, GRID, cellT, tempFit, dampRow, BROOD_T, GARDEN_T } = require('./game');

const DOCK = { x: 975, y: 310 };

// build order: dig-only entries have kind null; rooms get dug then built.
// Summer wing sits at rows 4–5 (below the drought line at 4, above the
// spring damp peak at 7.5). Winter wing sits at rows 9–11 (below the frost
// peak, above the permanent groundwater at 14).
// Since v10 the nest makes its own warmth, so the old two-wing sprawl (a summer
// wing up top, a deep winter bunker at row 10) is exactly the wrong shape: a
// long shaft bleeds heat and the deep rooms sit in the damp. The good nest is
// now COMPACT and clustered around the queen, with fungus beds — which
// smoulder — packed right against the nursery so the brood rides their heat.
const BUILD_PLAN = [
  { c: 5, r: 4, kind: 'garden' },       // first bed, tucked under the quarters
  { c: 3, r: 4, kind: 'stockpile' },
  { c: 2, r: 3, kind: 'nursery' },      // second nursery, still in the warm core
  { c: 6, r: 3, kind: 'garden' },       // beds flanking the brood are heaters
  { c: 2, r: 2, kind: 'stockpile' },
  { c: 6, r: 2, kind: 'stockpile' },
  { c: 4, r: 4, kind: null },           // a short, stubby shaft — no long flue
  { c: 5, r: 5, kind: 'garden' },
  { c: 3, r: 5, kind: 'garden' },
  { c: 4, r: 5, kind: null },
  { c: 2, r: 4, kind: 'stockpile' },
  { c: 6, r: 4, kind: 'garden' },
  { c: 1, r: 3, kind: 'stockpile' },
  { c: 7, r: 3, kind: 'garden' },
  { c: 2, r: 5, kind: 'stockpile' },
  { c: 6, r: 5, kind: 'stockpile' },
  { c: 7, r: 2, kind: 'stockpile' },
  { c: 1, r: 2, kind: 'stockpile' },
  { c: 4, r: 6, kind: null },
  { c: 3, r: 6, kind: 'garden' },
  { c: 5, r: 6, kind: 'garden' },
  { c: 7, r: 4, kind: 'stockpile' },
  { c: 1, r: 4, kind: 'stockpile' },
  { c: 2, r: 6, kind: 'stockpile' },
  { c: 6, r: 6, kind: 'stockpile' },
  { c: 8, r: 3, kind: 'garden' },
  { c: 8, r: 2, kind: 'stockpile' },
  { c: 7, r: 5, kind: 'garden' },
];

function newBotState() {
  return { actT: 0, warnedWinter: 0, warnedMelt: 0, planted: 0 };
}

// weatherworks the bot keeps up for its partner: a channel by the pit to hold
// the spring damp off Burrow's deep wing, then shade out in the meadow so the
// summer drought stops baking the shallow chambers.
const WORK_SITES = [
  { kind: 'channel', x: 760, y: 250 },
  { kind: 'shade', x: 620, y: 430 },
  { kind: 'channel', x: 745, y: 400 },
  { kind: 'shade', x: 430, y: 210 },
];

function isHuskLike(s) {
  if (s.sproutT > 0) return false;
  return s.planted ? s.dead : s.amt <= 0;
}

function act(g, role, st, dt) {
  if (g.gameOver) return;
  st.actT += dt;
  if (st.actT < 1) return;   // think once a second, like a (fast) human
  st.actT = 0;
  const sn = ['Spring', 'Summer', 'Autumn', 'Winter'][g.seasonIdx];
  const totals = storeTotals(g);

  if (role === 'bloom') {
    // callouts — a warned colony works faster all season
    if (sn === 'Autumn' && st.warnedWinter !== g.year && g.seasonT > 20) {
      command(g, 'bloom', { type: 'warn' });
      st.warnedWinter = g.year;
    }
    if (sn === 'Winter' && st.warnedMelt !== g.year && g.seasonT > 4) {
      command(g, 'bloom', { type: 'warn' });
      st.warnedMelt = g.year;
    }
    // recall ahead of the frost so nobody freezes outside — the far routes
    // take a while to walk home
    const wantRecall = (sn === 'Autumn' && g.seasonT > 36) || sn === 'Winter';
    if (wantRecall !== g.recall) command(g, 'bloom', { type: 'recall' });

    // grow the tree: hook every living source in — but not blindly to the
    // NEAREST node any more. Since v12 trails crowd, so a deep attach point
    // pays a toll: everything it carries funnels through the whole chain above
    // it. Charge each hop of depth ~a third of a segment when choosing where
    // to attach, and the tree radiates instead of daisy-chaining.
    const inTree = (id) => id in g.parent;
    const nodePos = (id) => id === 0 ? DOCK : g.sources.find(s => s.id === id);
    const depthOf = (id) => {
      let d = 0, cur = id, guard = 0;
      while (g.parent[cur] !== null && g.parent[cur] !== undefined && guard++ < 60) { cur = g.parent[cur]; d++; }
      return d;
    };
    const segFree = () => {
      let used = 0;
      for (const e of g.edges) used += e.cost;
      for (const r of g.refunds) used += r.amt;
      return (8 + 3 * g.milestone) - used;   // SEG_PER_MILESTONE is 3 since v9
    };
    for (const src of g.sources) {
      if (isHuskLike(src)) continue;
      if (src.amt <= 0 && !src.planted && src.sproutT <= 0) continue;
      if (inTree(src.id)) continue;
      // protein backing up on the dock = Burrow can't take more — stop
      // trailing carcasses until the jam clears (the dock IS the signal)
      if (src.type === 'carcass' && g.dock.protein >= 5) continue;
      // best attach point = closest AFTER the depth toll (dock included)
      let best = null, bestScore = Infinity, bestD = 0;
      for (const id of Object.keys(g.parent)) {
        const p = nodePos(+id);
        if (!p) continue;
        const d = Math.hypot(p.x - src.x, p.y - src.y);
        if (d > 600) continue;
        const score = d + 60 * depthOf(+id);
        if (score < bestScore) { bestScore = score; best = +id; bestD = d; }
      }
      if (best === null) continue;
      const cost = Math.ceil(bestD / 150);
      if (cost <= segFree()) {
        command(g, 'bloom', { type: 'edge', a: best, b: src.id });
      }
    }
    // prune: husk LEAVES pay segments for dead geography — cut them loose
    for (const src of g.sources) {
      if (!isHuskLike(src)) continue;
      const touching = g.edges.filter(e => e.a === src.id || e.b === src.id);
      if (touching.length === 1 && !touching[0].orphan) {
        command(g, 'bloom', { type: 'erase', id: touching[0].id });
      }
    }
    // weatherworks: year 1 belongs to the meadow — after that, spend the odd
    // spare seed on shelter for the nest below (they are permanent now)
    if (g.year >= 2 && g.ledge > 1 && g.works.length < 3) {
      const site = WORK_SITES.find(st =>
        !g.works.some(w => Math.hypot(w.x - st.x, w.y - st.y) < 90));
      if (site) command(g, 'bloom', { type: 'work', kind: site.kind, x: site.x, y: site.y });
    }

    // plant seeds partway toward the food — a hub the tree can trunk through
    if (g.ledge > 0) {
      const alive = g.sources.filter(s => s.amt > 0 && !s.planted);
      let ang = Math.random() * Math.PI * 2;
      if (alive.length) {
        const cx = alive.reduce((n, s) => n + s.x, 0) / alive.length;
        const cy = alive.reduce((n, s) => n + s.y, 0) / alive.length;
        ang = Math.atan2(cy - DOCK.y, cx - DOCK.x);
      }
      for (let tries = 0; tries < 12; tries++) {
        const d = 280 + Math.random() * 170;
        const a2 = ang + (Math.random() - 0.5) * 1.2;
        const x = DOCK.x + Math.cos(a2) * d;
        const y = DOCK.y + Math.sin(a2) * d;
        if (x < 60 || x > 920 || y < 60 || y > 560) continue;
        if (g.sources.some(s => Math.hypot(s.x - x, s.y - y) < 90)) continue;
        command(g, 'bloom', { type: 'plant', x: Math.round(x), y: Math.round(y) });
        st.planted++;
        break;
      }
    }
    return;
  }

  // ---- burrow ----
  // tend the nursery: tap-feed hungry eggs so they keep growing
  const fedCells = new Set();
  for (const e of g.eggs) {
    const key = e.c + ',' + e.r;
    if (e.fedT <= 0 && !fedCells.has(key)) {
      fedCells.add(key);
      command(g, 'burrow', { type: 'feed', c: e.c, r: e.r });
    }
  }
  // labor split: most ants out in the warm seasons, hoard push in autumn
  const outShare = sn === 'Autumn' ? 0.7 : 0.55;
  const wantOut = Math.max(3, Math.ceil(g.ants.length * outShare));
  if (wantOut !== g.desiredOutside) command(g, 'burrow', { type: 'alloc', n: wantOut });

  // work the build plan: one dig at a time, rooms as soon as cells are dug
  const gardenCap = 1 + g.milestone;
  const gardenCount = () => {
    let n = 0;
    for (const row of g.grid) for (const cell of row) if (cell.kind === 'garden') n++;
    return n;
  };
  for (const step of BUILD_PLAN) {
    const cell = g.grid[step.r][step.c];
    // expand the pantry WITH the colony, not ahead of it — skipped steps get
    // picked up on a later pass once the hoard actually needs the room
    if (step.kind === 'stockpile' && !cell.kind
        && stockCaps(g) >= 24 + g.ants.length * 2) continue;
    if (!cell.dug) {
      // only order a dig we can actually reach — skipped steps (a stockpile the
      // pantry didn't need yet) can leave a later cell with no dug neighbour,
      // and re-asking every second would just spam the queue forever
      let reachable = false;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = step.c + dc, nr = step.r + dr;
        if (nc < 0 || nr < 0 || nc >= GRID.cols || nr >= GRID.rows) continue;
        if (g.grid[nr][nc].dug) { reachable = true; break; }
      }
      if (!reachable) continue;   // come back to it once the nest reaches there
      if (g.digs.length === 0) command(g, 'burrow', { type: 'dig', c: step.c, r: step.r });
      break;   // wait for the diggers before planning further
    }
    if (step.kind && !cell.kind) {
      if (step.kind === 'garden' && gardenCount() >= gardenCap) continue;   // locked — skip ahead
      command(g, 'burrow', { type: 'build', kind: step.kind, c: step.c, r: step.r });
      break;
    }
  }

  // farm: harvest ripe gardens, reseed empty ones — but let the gardens rest
  // while protein is glutting the pantry (a ripe garden never spoils)
  const proteinGlut = totals.protein > 28;
  for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) {
    const cell = g.grid[r][c];
    if (cell.kind !== 'garden') continue;
    if (cell.gs >= 4 && !proteinGlut) command(g, 'burrow', { type: 'harvest', c, r });
    else if (cell.gs === 0 && cell.gp === 0 && !proteinGlut
        && totals.sugar >= 3 && totals.protein >= 2
        // don't sow into a bed that has gone properly cold — it would only sit
        // there; a merely cool bed is still worth starting, it just takes longer
        && tempFit(cellT(g, c, r), GARDEN_T) > 0.05) {
      command(g, 'burrow', { type: 'seedGarden', c, r });
    }
  }

  // The queen follows the warmth. She sits beside a nursery so she can lay, and
  // among the rooms that qualify she takes the snuggest one that is out of the
  // damp — which is a different chamber in different years, because warmth is
  // made by whoever happens to be home.
  st.queenSettle = (st.queenSettle || 0) - dt;
  if (!g.queen.path.length && st.queenSettle <= 0) {
    const wet = dampRow(g);
    let best = null, bestScore = -Infinity;
    for (let r = 0; r < GRID.rows; r++) {
      for (let c = 0; c < GRID.cols; c++) {
        const cell = g.grid[r][c];
        if (!cell.dug || cell.kind === 'garden' || cell.kind === 'stockpile') continue;
        if (r >= wet) continue;
        // must be able to lay from here
        let nursery = false;
        for (let dr = -1; dr <= 1 && !nursery; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nc < 0 || nr >= GRID.rows || nc >= GRID.cols) continue;
            const n = g.grid[nr][nc];
            if (n.dug && n.kind === 'nursery') { nursery = true; break; }
          }
        }
        if (!nursery) continue;
        // prefer a chamber whose brood would thrive; the queen's own warmth
        // travels with her, so judge the room on what it already has
        const s = tempFit(cellT(g, c, r), BROOD_T) - 0.02 * Math.abs(r - g.queenCell.r);
        if (s > bestScore) { bestScore = s; best = { c, r }; }
      }
    }
    if (best && (best.c !== g.queenCell.c || best.r !== g.queenCell.r)) {
      const hereFit = tempFit(cellT(g, g.queenCell.c, g.queenCell.r), BROOD_T);
      const wetNow = g.queenCell.r >= wet;
      // She is not a thermometer chasing a needle: carrying the queen costs
      // laying time, so only uproot her when her own room has actually gone
      // poor AND somewhere clearly better exists — or the damp is at her feet.
      if (wetNow || (hereFit < 0.4 && bestScore > hereFit + 0.3)) {
        command(g, 'burrow', { type: 'moveQueen', c: best.c, r: best.r });
        st.queenSettle = 25;   // let her sit and lay a while before reconsidering
      }
    }
  }

  // brood pacing: always chase the next milestone (+2 buffer), never outrun
  // the pantry, and pause through the autumn hoard push
  const pop = g.ants.length + g.eggs.length;
  const nextThreshold = g.milestone < 4 ? [10, 14, 18, 24][g.milestone] : 24 + 8 * (g.milestone - 3);
  const wantBrood = pop < nextThreshold + 2 && totals.sugar >= 12 && sn !== 'Autumn';
  if (wantBrood !== g.broodOn) command(g, 'burrow', { type: 'brood' });
}

module.exports = { newBotState, act };
