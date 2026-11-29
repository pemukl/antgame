// A gentle partner bot for Bloom & Burrow v22 "many hands".
// It plays like a calm person: reads the pinch, calls hands off the doorstep
// when its half needs them, spends what the other half sends up, and agrees
// with its partner about projects. With a human partner it waits a few
// seconds before taking a napping hand, so the person gets first say.

'use strict';

const G = require('./game');

const ROOM_SITES = [
  [4, 3], [3, 2], [5, 2], [2, 3], [6, 3], [4, 4], [3, 4], [5, 4],
  [2, 2], [6, 2], [2, 4], [6, 4], [4, 5], [3, 5], [5, 5],
  [1, 3], [7, 3], [2, 5], [6, 5], [4, 6], [3, 6], [5, 6],
];
const WORK_SPOTS = [
  { x: 470, y: 420, kind: 'waystation' }, { x: 300, y: 200, kind: 'waystation' },
  { x: 660, y: 260, kind: 'hedge' }, { x: 200, y: 400, kind: 'hedge' },
];

function newBotState(opts) {
  return { thinkT: Math.random(), patience: (opts && opts.patience) || 3, voteT: 0, partnerHuman: !!(opts && opts.partnerHuman) };
}

function napReady(g, st) {
  return G.napping(g).filter(a => a.napT >= st.patience);
}

function wantedRaw(g) {
  const caps = G.pantryCaps(g);
  const pinch = g.pinch.key || '';
  if (pinch.startsWith('short:') && G.RAW.includes(pinch.slice(6))) return pinch.slice(6);
  const goods = G.RAW.filter(good => caps[good] > 0 && (good !== 'resin' || g.sources.some(s => s.type === 'resin')));
  let need = goods.map(good => {
    let ratio = (g.store[good] + g.dock[good]) / caps[good];
    if (g.project && g.project.needs[good] > g.project.got[good]) ratio -= 0.25;
    if (good === 'nectar') ratio -= 0.1;   // the scarce lane
    return [good, ratio];
  }).sort((a, b) => a[1] - b[1]);
  return need[0] ? need[0][0] : 'nectar';
}

function full(g, good) {
  const caps = G.pantryCaps(g);
  return g.store[good] >= caps[good] - 1 && g.dock[good] >= 4;
}

function bestPatchFor(g, good) {
  let best = null, gain = 0;
  for (const src of g.sources) {
    if (G.sourceGood(src) !== good || src.sproutT > 0) continue;
    if (G.foragersOn(g, src.id).length >= G.patchSlots(g, src)) continue;
    const add = G.patchRate(g, src, 1) - G.patchRate(g, src);
    if (add > gain) { gain = add; best = src; }
  }
  return best;
}

function voteAndGift(g, role, st, dt) {
  if (g.gift && g.gift.chooser === role && g.gift.t > (st.partnerHuman ? 4 : 2)) {
    const opts = g.gift.options;
    const prefer = role === 'bloom'
      ? (g.pinch.key === 'dock' ? 'light' : (g.pinch.key && g.pinch.key.startsWith('full') ? 'deep' : 'quick'))
      : (g.compost < 4 ? 'soil' : 'bloom');
    G.command(g, role, { type: 'gift', key: opts.includes(prefer) ? prefer : opts[0] });
    return true;
  }
  if (g.offers.length && !g.votes[role]) {
    st.voteT += dt;
    const other = g.votes[role === 'bloom' ? 'burrow' : 'bloom'];
    if (other) { G.command(g, role, { type: 'vote', key: other }); return true; }
    if (st.voteT > (st.partnerHuman ? 20 : 3)) {
      G.command(g, role, { type: 'vote', key: g.offers[0] });
      st.voteT = 0;
      return true;
    }
  } else if (!g.offers.length) st.voteT = 0;
  return false;
}

// ---------- Bloom ----------
function meadowAct(g, st) {
  if (G.SEASONS[g.seasonIdx].name === 'Winter') return;
  const want = wantedRaw(g);

  // Spend compost: sow what is short, otherwise enrich the busiest patch.
  const openPlots = g.plots.filter(p => !p.taken);
  const haveOf = good => g.sources.filter(s => G.sourceGood(s) === good).length;
  if (g.compost >= G.SOW_COST && openPlots.length && (haveOf(want) < 3 || g.compost >= G.COMPOST_CAP - 1)) {
    const soilNow = { Spring: 'sunny', Summer: 'damp', Autumn: 'sheltered' }[G.SEASONS[g.seasonIdx].name];
    const plot = openPlots.sort((a, b) =>
      (G.span(a, G.DOCK_POINT) - (a.soil === soilNow ? 120 : 0)) - (G.span(b, G.DOCK_POINT) - (b.soil === soilNow ? 120 : 0)))[0];
    const type = want === 'leaves' ? 'leaf' : want;
    G.command(g, 'bloom', { type: 'sow', plot: plot.i, good: type });
    return;
  }
  if (g.compost >= G.ENRICH_COST) {
    const target = g.sources.filter(s => s.rich < 3 && !s.sproutT)
      .sort((a, b) => score(b) - score(a))[0];
    function score(s) {
      return G.foragersOn(g, s.id).length * 2 + (G.sourceGood(s) === want ? 3 : 0) - G.span(s, G.DOCK_POINT) / 300;
    }
    if (target && (g.compost >= G.ENRICH_COST + (openPlots.length ? G.SOW_COST : 0) || !openPlots.length || haveOf(want) >= 3)) {
      G.command(g, 'bloom', { type: 'enrich', id: target.id });
      return;
    }
  }
  if (g.tier >= 2 && g.works.length < 3 && g.compost >= G.WORK_COST) {
    for (const spot of WORK_SPOTS) {
      if (!G.placeWorkProblem(g, spot.kind, spot.x, spot.y)) {
        G.command(g, 'bloom', { type: 'work', kind: spot.kind, x: spot.x, y: spot.y });
        return;
      }
    }
  }

  // Hands. The nest gets first call on napping hands when a room is empty or
  // the dock is queueing; otherwise the meadow puts them to work on whatever
  // the pantry is shortest of.
  const ready = napReady(g, st);
  const caps = G.pantryCaps(g);
  const roomy = good => caps[good] > 0 && (g.store[good] + g.dock[good]) < caps[good] * 0.85;
  if (ready.length && (!nestWants(g) || ready.length > 1) && roomy(want)) {
    const src = bestPatchFor(g, want);
    if (src) { G.command(g, 'bloom', { type: 'send', target: { kind: 'patch', id: src.id } }); return; }
  }
  // Move a forager off a good the nest cannot use, onto one it can.
  st.moveT = (st.moveT || 0) + 1.5;
  const thin = good => (g.store[good] + g.dock[good]) < caps[good] * 0.5;
  for (const good of G.RAW) {
    if (st.moveT < 30 || good === want || !full(g, good) || !thin(want)) continue;
    st.moveT = 0;
    const from = g.sources.filter(s => G.sourceGood(s) === good && G.foragersOn(g, s.id).length)
      .sort((a, b) => G.foragersOn(g, b.id).length - G.foragersOn(g, a.id).length)[0];
    const dest = bestPatchFor(g, want);
    if (from && dest) {
      G.command(g, 'bloom', { type: 'recall', target: { kind: 'patch', id: from.id } });
      st.pendingSend = dest.id;
      st.pendingT = 0;
      return;
    }
  }
  if (st.pendingSend) {
    const src = g.sources.find(s => s.id === st.pendingSend);
    const back = G.napping(g)[0];
    if (src && back) { G.command(g, 'bloom', { type: 'send', target: { kind: 'patch', id: src.id } }); st.pendingSend = null; }
    else if (!src || (st.pendingT = (st.pendingT || 0) + 1.5) > 40) st.pendingSend = null;
  }
}

// The nest leaves a napper to the meadow while a raw good is running short.
function wantsMeadow(g) {
  const caps = G.pantryCaps(g);
  return G.RAW.some(good => caps[good] > 0 && g.sources.some(s => G.sourceGood(s) === good)
    && (g.store[good] + g.dock[good]) < caps[good] * 0.35);
}

function nestWants(g) {
  const untended = G.roomCells(g).some(({ c, r }) => G.tendersOf(g, c, r).length === 0);
  const dockBusy = G.dockHands(g).length < G.dockCap(g) && (g.dock.nectar + g.dock.leaves + g.dock.resin) >= 5;
  return untended || dockBusy;
}

// ---------- Burrow ----------
function isFrontier(g, c, r) { return G.buildFrontier(g, c, r); }

function adjacentKind(g, c, r, kind) {
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dc && !dr) continue;
    const row = g.grid[r + dr];
    if (row && row[c + dc] && row[c + dc].kind === kind) n++;
  }
  return n;
}

function burrowAct(g, st) {
  const ready = napReady(g, st);
  const rooms = G.roomCells(g);

  // 1. Every room (every batch of a deep room) deserves a tender.
  const untended = rooms.filter(({ c, r, cell }) => G.tendersOf(g, c, r).length < cell.batches.length);
  if (ready.length && untended.length) {
    const pick = untended.sort((a, b) => (a.cell.kind === 'nursery' ? -1 : 0) - (b.cell.kind === 'nursery' ? -1 : 0))[0];
    G.command(g, 'burrow', { type: 'send', target: { kind: 'room', c: pick.c, r: pick.r } });
    return;
  }
  // 2. A queue at the dock wants another hand.
  const queue = g.dock.nectar + g.dock.leaves + g.dock.resin;
  if (ready.length && queue >= 5 && G.dockHands(g).length < G.dockCap(g)) {
    G.command(g, 'burrow', { type: 'send', target: { kind: 'dock' } });
    return;
  }

  // 3. Grow: a room only when someone could tend it soon.
  const used = G.roomCount(g) + g.builds.length;
  const spareHands = G.napping(g).length - untended.length;
  if (used < G.roomCap(g) && (spareHands > 0 || g.builds.length === 0 && untended.length === 0 && G.napping(g).length)) {
    const gardens = G.countKind(g, 'garden') + g.builds.filter(b => b.kind === 'garden').length;
    const nurseries = G.countKind(g, 'nursery') + g.builds.filter(b => b.kind === 'nursery').length;
    const pots = G.countKind(g, 'honey') + g.builds.filter(b => b.kind === 'honey').length;
    const wantsHoney = g.tier >= 1 && pots < (g.tier >= 3 ? 2 : 1)
      && (g.project && g.project.needs.honey || g.offers.some(k => G.PROJECTS[k].needs.honey) || pots === 0);
    let kind = nurseries > gardens * 1.5 ? 'garden' : 'nursery';
    if (g.store.fungus >= G.pantryCaps(g).fungus - 1) kind = 'nursery';
    if (wantsHoney) kind = 'honey';
    const cost = G.roomCost(g, kind);
    if (G.canPay(g, cost)) {
      const site = ROOM_SITES.filter(([c, r]) => isFrontier(g, c, r))
        .sort(([ac, ar], [bc, br]) => siteScore(g, kind, bc, br) - siteScore(g, kind, ac, ar))[0];
      if (site) { G.command(g, 'burrow', { type: 'room', kind, c: site[0], r: site[1] }); return; }
    }
  }

  // 4. Deepen a nursery once the nest is out of chambers.
  if (g.tier >= 2 && used >= G.roomCap(g) && G.canPay(g, G.DEEPEN_COST) && g.store.honey >= 4) {
    const n = rooms.find(({ cell }) => cell.kind === 'nursery' && !cell.deep);
    if (n) { G.command(g, 'burrow', { type: 'deepen', c: n.c, r: n.r }); return; }
  }

  // 5. A second tender quickens a room: nurseries first, then the rest.
  if (ready.length && !(st.partnerHuman && ready.length < 2)) {
    const busy = rooms.filter(({ c, r, cell }) => G.tendersOf(g, c, r).length < cell.batches.length * 2)
      .sort((a, b) => (b.cell.kind === 'nursery') - (a.cell.kind === 'nursery'));
    const blocked = ({ c, r, cell }) => cell.batches.every((bt, i) => !bt.active && G.roomBlock(g, cell, i) && G.roomBlock(g, cell, i) !== 'tender');
    const pick = busy.find(x => !blocked(x));
    if (pick && !wantsMeadow(g)) { G.command(g, 'burrow', { type: 'send', target: { kind: 'room', c: pick.c, r: pick.r } }); return; }
  }

  // 6. Nap still unclaimed after a while: the dock is always useful.
  const longNap = G.napping(g).filter(a => a.napT > st.patience + 12);
  if (longNap.length && G.dockHands(g).length < G.dockCap(g)) {
    G.command(g, 'burrow', { type: 'send', target: { kind: 'dock' } });
  }
}

function siteScore(g, kind, c, r) {
  const gardens = adjacentKind(g, c, r, 'garden');
  const hearth = Math.max(Math.abs(c - 4), Math.abs(r - 2)) <= 1 ? 1 : 0;
  if (kind === 'garden') return gardens + adjacentKind(g, c, r, 'nursery');
  if (kind === 'nursery') return gardens * 2 + hearth;
  return adjacentKind(g, c, r, 'nursery') - hearth;
}

function act(g, role, st, dt) {
  if (g.gameOver) return;
  st.thinkT += dt;
  if (st.thinkT < 1.5) return;
  const step = st.thinkT;
  st.thinkT = 0;
  if (voteAndGift(g, role, st, step)) return;
  if (role === 'bloom') meadowAct(g, st);
  else burrowAct(g, st);
}

module.exports = { newBotState, act };
