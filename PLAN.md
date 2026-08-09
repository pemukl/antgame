# Bloom & Burrow — Plan for the fun cut (v7)

**Target: Cooperative · Cozy · Colony.**
Bloom is a *smart graph-building* game (Mini Metro energy). Burrow is a
*seed–grow–harvest* game (Stardew/Harvest-Moon energy). The shared payoff is
watching the colony **grow because of what you built together** — more ants,
more traffic, a bigger nest, a cultivated meadow — not surviving one more
punishment year.

This document is (1) a precise analysis of what v6.1 actually plays like,
(2) the redesign, and (3) an iteration plan with measurable acceptance
criteria per phase, verified through the headless harness before any
human playtest.

---

## 1. Where the game is today — precise analysis

### What already works (keep, protect)

- **The iteration infrastructure.** `server/game.js` is a pure, deterministic
  sim; `bot.js` plays both roles; `harness.js` runs 8-year seasons headlessly.
  This is the single most valuable asset in the repo — every phase below ends
  with a harness gate.
- **Information asymmetry.** Bloom sees the forecast, Burrow sees the nest.
  This reliably produces table-talk and is the co-op soul of the game.
- **The dock as the single interface.** One shared touchpoint, visible from
  both sides, that jams visibly. Perfect. (It's currently one-directional —
  fixed in §3.3.)
- **Two typed foods with different sinks.** Sugar = fuel, protein = growth.
  Simple, legible, creates the "what do we need right now?" conversation.
- **Portrait-first, letterboxed, zero-dependency client.** Works on phones.

### Bloom: the graph fantasy is fighting the mechanics

The README promises Mini Metro. What actually happens:

1. **Nothing you build persists.** An untouched trail dies in ~55 s
   (`TRAIL_DECAY 0.018`), rain instantly cuts 35 %, drought triples decay, and
   **winter deletes the entire network and all sources** every year. Mini
   Metro's joy is *refining a persistent network* — remove a line, reroute,
   watch throughput improve. Here the player's dominant verb is *redraw the
   same twig again*, which is a chore, not a decision.
2. **The self-reinforcement loop erases the player.** Busy trails maintain
   themselves (no decision needed), dead trails need redrawing (no decision
   either — just labor). The stigmergy is thematically lovely but it
   automates exactly the part that should be gameplay and leaves the player
   the part that should be automated.
3. **Freehand drawing is the wrong input for a graph game.** Precision
   dragging on a phone, a 40 px pickup radius, a snap-magnet patch on top —
   all symptoms. Graph building wants *node-to-node* connection: tap A, tap
   B, edge exists.
4. **No topology scarcity.** Pheromone budget mostly taxes *redrawing*, not
   *network shape*. Mini Metro's tension comes from scarce lines/tunnels that
   force refactoring ("if I extend here I must abandon there"). TRAIL_MAX=12
   is a ceiling, not a currency.
5. **Bloom has a dead season.** Winter = no sources, no trails, nothing to do
   but press Warn once.
6. **No agency over the world.** Sources spawn by RNG; Bloom reacts. A
   builder wants to *shape demand*, not chase it.

### Burrow: defense verbs, not growing verbs

The README promises seed/harvest/grow. The actual verb list is: dig, sump,
gate, backfill, move queen, toggle brood, tap 🍼. Of those, only the last two
touch growth — everything else is *preventing loss to water and frost*.

1. **The only crop is eggs**, and the loop is thin: protein arrives → workers
   auto-ferry → queen auto-lays → tap twice → ant. The player's growth
   decisions are one toggle and one tap. There is no *plant something, tend
   it through visible stages, harvest the yield* loop anywhere — the fungus
   garden (README stage 6) was never built, and it is exactly the missing
   mechanic.
2. **The cellular water sim is ~150 lines of simulation buying opacity.**
   Percolation shares, depth fades, spread flip-flopping, evaporation curves,
   soak-below-the-table — players can't predict it, they just learn "dig the
   bot's sump shape." The *good* thing it produces is the seasonal queen
   migration (frost pushes down, melt pushes up). That loop can be kept with
   a far simpler, fully readable model (§3.2).
3. **Once the nest works, Burrow is done.** One sump + one bunker + storage =
   solved; after year 2 the player watches. A renewable garden that wants
   seasonal replanting and tending is the recurring loop Burrow lacks.

### Shared / systemic

1. **The failure model is survival-horror, not cozy.** Queen drowns in 8 s,
   frost kills eggs instantly, famine kills a worker every 15 s, queen HP
   death spiral. Cozy games fail *soft*: things stall, wilt, and recover;
   you lose progress, not the session. Right now the score is literally
   "years survived against escalating punishment" (+35 % rain/year), which
   frames the whole game as endurance.
2. **The callout pace-scaling is clever but imperceptible.** A player cannot
   feel "the season is running at 0.55×." It's a hidden global multiplier —
   exactly the kind of meta-rule that adds code and explanation burden
   without a visible in-world effect. The *button* (relaying private info) is
   good; the invisible consequence isn't.
3. **Too many economy valves.** Protein rot, typed-stockpile flipping,
   hauler-per-load matching rules, gate sugar cost + yearly gate cap, dock
   overflow loss. Each was a patch for a jam; together they're plumbing the
   player must reverse-engineer.
4. **Coupling is one-directional.** Food flows in; nothing flows out.
   Burrow can signal Bloom only by *jamming*. A gift that flows outward
   (seeds, §3.3) makes the dock a two-way conversation and gives both
   players a reason to celebrate each other's work.

---

## 2. Design thesis

> **Two interlocking growth engines, one visible living colony.**
> Bloom grows a *network*; Burrow grows a *garden and a brood*; each feeds
> the other through the dock. Seasons set rhythm, not executions. The score
> is how much the colony has *bloomed*, and every year ends with a visible
> celebration of what grew.

Three rules for every mechanic that stays or gets added:

1. **Growth verb over defense verb.** If a mechanic's verb is "prevent loss,"
   it must be demoted to a soft setback or cut.
2. **Persistent, refactorable structure.** What players build stays built;
   pressure comes from *demand shifting*, never from erasure.
3. **Readable at a glance.** No hidden multipliers, no fluid dynamics —
   a player should predict every consequence from what's on screen.

---

## 3. The redesign

### 3.1 Bloom → a real graph game ("living Mini Metro")

**Input model: nodes and edges, not strokes.**

- Sources and the dock are **nodes**. Tap a node, tap another node (or drag
  between them): an **edge** appears as a gentle curve. No freehand paths,
  no pickup radius, no snap magnet — connection is exact by construction.
- The network stays a **tree rooted at the dock** (keeps routing semantics
  trivial, keeps "prune a trunk = lose the subtree" as a real decision, and
  keeps the existing reinforce/traffic code largely reusable). Any node
  already in the tree is a valid attach point, so through-routes (one edge
  chain passing both a flower and a carcass — the double-paw play) survive
  and get *easier* to build deliberately.

**Scarcity: segments, not evaporation.**

- Trails **never evaporate**. Bloom owns a pool of **trail segments**
  (start: 8). Each edge costs segments proportional to length (≈1 per 150 px).
  Erasing an edge refunds its segments after a short delay. Milestones
  (§3.4) grant more segments. This is Mini Metro's line economy: to reach the
  rich far feast you must *decide what to abandon*, not grind pheromone.
- The pheromone budget, decay, rain-slash, drought-decay, and the
  winter trail wipe are **all cut**.

**Pressure: demand shifts, weather modulates.**

- Wild sources still spawn and **deplete** → the refactor pressure. Depleted
  node with no other purpose = dead weight on the tree, reclaim it.
- Rain doesn't destroy edges; it **muddies** them (traffic at half speed on
  muddied edges for the rain's duration, shown as darkened edge). Drought
  makes distant sources richer (flowers concentrate nectar). Weather becomes
  *modulation you route around*, not erasure.
- **Winter keeps Bloom in the game:** foraging stops, but the network stays
  visible under snow, and winter is **planning season** — Bloom places
  **seed markers** (from banked seeds, §3.3) where spring flowers should
  sprout, and prunes/reshapes the tree at zero cost. Spring starts with
  *your* flowers exactly where *your* network wants them.
- Traffic still thickens edges visually (pure cosmetics now — the beloved
  "living network" look without the erasure treadmill). Ants still fill
  both paws along through-routes; ant *count* is still Burrow's allocation
  slider — that shared lever ("west line is rich, send me more foragers")
  is a deliberate coupling conversation.

**What Bloom optimizes (the "smarts"):** total carry-rate per segment spent —
tree depth vs breadth, through-routes vs spokes, when to abandon a depleted
limb, where to plant next year's sources so one trunk serves them all.

### 3.2 Burrow → seed, grow, harvest

**The fungus garden — Burrow's crop loop (new, the centerpiece).**

- New room: **Garden** 🍄. Build in a dug cell in the **damp band** (see
  climate model below). Seed it with 1 protein + 1 sugar ("compost").
- The garden grows through **4 visible stages** (~half a season total).
  A ripe garden is harvested by tap (Harvest-Moon hand-verb, like 🍼) and
  yields **3–4 protein directly into the stores**, then needs reseeding.
  Renewable protein — but it costs planning, tending, and the right depth.
- **Tending:** a garden in the wrong climate band doesn't die — it **stalls**
  and shows why (❄ too cold / ☀ too dry / 💧 too wet). Gardens want the mid
  band; that band *moves with the seasons*, so a serious farmer maintains
  gardens at two depths and shifts effort seasonally — the same up/down
  seasonal breath as the queen.

**Climate bands replace the cellular water sim.**

Delete the fluid grid (percolation, spread, soak, evaporation — all of it).
The nest cross-section has three depth bands, all drawn on screen at all
times, moving with season + weather:

- **Frost/dry band** (from the top): deepens through winter (rows 0→~7, the
  existing `frostDepth` curve), also grows slightly in drought. Brood stalls,
  gardens stall, queen slowly *chills* (weakens, recovers — never dies fast).
- **Comfort band** (middle): everything works. Nursery wants the top of it,
  gardens the bottom of it.
- **Damp band** (from the bottom): rises with the spring melt and during
  heavy autumn rain (the existing `waterTable` curve + a temporary rain
  surge). Rooms inside it **soak**: stockpiles leak 1 piece per 10 s (slow
  drip, not instant spill), gardens stall, eggs stall, the queen slowly
  weakens. Nothing drowns in seconds.

This keeps 100 % of the strategic content the water sim actually delivered —
"the queen and the gardens migrate up and down with the year, dig your nest
to give them somewhere to go" — with zero opacity, ~120 fewer lines, and no
instant deaths. Gates, sumps, and the entrance flood special-casing are cut.
(Digging deep is now purely about reaching winter shelter and damp-band
gardens; every dig is still a real decision on the coarse 12×18 grid.)

**Brood stays, slightly enriched, still cozy.**

- Keep: protein-to-queen ferrying, adjacent nursery, tap-feed 🍼, brood
  toggle, queen carried between chambers. This is already a decent
  tend-the-crop loop.
- Change: eggs in the frost band **stall** instead of dying; the queen in the
  wrong band **weakens slowly** (visible 👑 meter, recovers fully in comfort).
  Game over only at queen 0 % — reachable only through sustained neglect,
  not one missed rainstorm.

**Storage simplification.**

- Stockpile cells hold **both foods** (single cap of 10, mixed freely, drawn
  as mixed dots). Typed cells, the flip gesture, the "hauler needs a matching
  typed dry cell" rule, and protein rot are all cut. The dock signal becomes
  simply *the dock is full* — same conversation ("stop sending, build more
  storage"), half the rules.

### 3.3 The seed loop — coupling that flows both ways (new)

The single most important addition for "growing the colony **together**":

- Harvesting a **ripe garden** sometimes yields a **seed** 🌰 (and every
  N-th nectar delivery banks seed progress — tunable; start: each garden
  harvest yields 1 seed).
- Seeds are goods: workers carry them **out** across the dock — the first
  outbound cargo. They appear on the dock's meadow side for everyone to see.
- Bloom **plants** them (tap a seed, tap a meadow spot; in winter, place
  markers that sprout at thaw). A planted flower grows in ~20 s into a
  **renewable nectar source**: regenerates each spring, never fully depletes,
  slightly less instantaneous yield than a wild feast.
- Endgame shape this creates: early years chase RNG wild sources; by year 3
  the meadow is a **planted farm laid out to fit the trail tree**, wild
  spawns are gravy, and both players literally see their joint work bloom.
  Burrow's gardens feed Bloom's meadow; Bloom's meadow feeds Burrow's
  gardens. That's the fantasy in the title.

### 3.4 Cozy progression: milestones, celebration, soft failure

- **Score reframed as Colony Bloom**, not years endured: population + gardens
  harvested + flowers planted + stores at year's end. Escalating rain
  (+35 %/yr) is cut; later years instead spawn wild sources *farther out*
  (Bloom needs reach) and deepen winter frost slightly (Burrow needs depth) —
  growth-shaped difficulty, gentle slope.
- **Milestones unlock capacity, announced as celebrations** ("The colony
  thrives! +2 trail segments · gardens grow 20 % faster"): at 10/14/18/24
  ants grant Bloom trail segments and Burrow build options. Growth begets
  tools — the engine-building payoff both players share.
- **Year-end postcard:** at each spring, a 6-second overlay both players see:
  "Year 3 — we grew from 11 → 16 ants, harvested 7 gardens, planted 4
  flowers." One shared beat of *look what we did*. (Replaces the score toast.)
- **Soft failure everywhere:** stall/wilt/weaken instead of die. Worker loss
  only from true famine (kept, but slowed) and from being caught outside in
  winter (kept — Recall matters and it's Bloom's responsibility, a good
  co-op stake). Queen death remains the only game over.
- **Warn button stays, consequence simplified:** cut the season pace-scaling
  entirely. The callout is Burrow's *only* forecast (already true) — that is
  its own reward. Optional cozy bonus, cheap to add: a warned colony
  "prepares" (workers walk 15 % faster until the season turns). Visible,
  positive, no hidden clocks.

### 3.5 Explicit cut list (with what replaces each)

| Cut | Why | Replaced by |
|---|---|---|
| Trail evaporation, decay, rain-slash, winter wipe | redraw treadmill | permanent edges + segment economy |
| Pheromone budget | taxes labor, not decisions | segment pool with refunds |
| Freehand stroke input | fiddly, anti-graph | node-tap/drag edges |
| Cellular water sim, gates, sumps, entrance flood | opaque, defense-verb | 3 climate bands, always visible |
| Queen 8-s drowning, instant egg death, spill-all | horror, not cozy | stall / slow-weaken / slow-leak |
| Typed stockpiles + flip + rot + matching-haul rule | plumbing | mixed stockpiles, dock-full signal |
| Callout pace-scaling (LATE_PACE) | imperceptible meta | Warn stays as info (+ small visible prep bonus) |
| +35 %/yr rain escalation | endurance framing | distance/frost growth-shaped difficulty |
| Score = years survived | endurance framing | Colony Bloom score + milestones + postcard |

### 3.6 Deliberately unchanged

Server-authoritative architecture, SSE protocol shape, role lobby, bot
takeover, pause-when-alone, portrait rotation, dock buffer + allocation
slider, two foods, seasons/clock, queen carrying, tap-feed 🍼, toast diet,
audio blips. The client's Burrow grid renderer and Bloom world renderer are
adapted, not rewritten.

---

## 4. Iteration plan

Each phase is independently shippable, ends with **bots updated + harness
gate green + DESIGN.md updated**, and only then moves on. Playtest questions
listed per phase are for the humans (you two) between phases.

### Phase 0 — Measure fun proxies in the harness (½ day)

The harness currently measures survival only. Add per-role counters to
`tick`/harness output:

- **actions/min per role** (commands issued by bots ≈ available decisions)
- **idle seasons** (seasons where a role issued < 3 commands)
- **redraw ratio** (Bloom edges rebuilt over identical routes — should → 0)
- **near-death events/yr** (queen danger seconds — should → rare)
- **growth curve** (ants + gardens + planted flowers by year)

*Gate:* baseline numbers for v6.1 recorded in DESIGN.md so every later phase
shows a before/after.

### Phase 1 — Bloom graph rework (1–2 days)

Node/edge model, segment economy, no decay, muddy-rain, winter planning mode
(pruning free; seed markers stubbed until Phase 3). Rewrite the Bloom bot to
build/refactor a tree over nodes; client input becomes tap-tap / drag with
edge preview + segment cost.

*Gate:* harness — segment-constrained bot outperforms spoke bot on carry rate;
redraw ratio ≈ 0; Bloom actions/min ≥ v6.1 baseline (decisions replaced
labor, not vanished); 8-year survival unchanged.
*Playtest Q:* does refactoring the tree feel like Mini Metro? Is erase-refund
timing right?

### Phase 2 — Climate bands + soft failure (1 day)

Delete water grid/gates/sumps; implement three bands driven by existing
`frostDepth`/`waterTable` curves + rain surge; stall/weaken/leak rules;
starter nest & Burrow bot adjusted (no more SUMP_PLAN — bunker + depth plans
stay).

*Gate:* harness — do-nothing Burrow still loses (slowly, by neglect);
attentive bot never sees queen < 60 %; near-death events/yr ≈ 0 for
competent play. Sim LOC shrinks.
*Playtest Q:* is the damp/frost movement readable at a glance? Does losing
the sump game remove anything you miss?

### Phase 3 — Gardens + seed loop (1–2 days)

Garden room, 4 growth stages, harvest tap, reseed cost; seed goods crossing
the dock outbound; Bloom planting + winter markers; renewable planted
flowers. Burrow bot farms 2 gardens; Bloom bot plants seeds near its trunk.

*Gate:* harness — a farming colony out-grows a non-farming one by year 4
(ants + score); planted flowers ≥ 40 % of Bloom deliveries by year 5; Burrow
idle seasons = 0; the outbound dock lane works under jam conditions.
*Playtest Q:* is the garden tend-rhythm pleasant or a chore? Seed rate right?

### Phase 4 — Progression, celebration, score (½–1 day)

Colony Bloom score, milestones with capacity unlocks, year-end postcard
overlay, Warn prep-bonus, distance/frost difficulty slope replacing rain
escalation.

*Gate:* harness — milestone cadence ≈ 1 per 1–2 years through year 6; growth
curve rises monotonically for competent bots; no-warn runs merely grow slower.
*Playtest Q:* do milestones land as shared celebration? Is endless play
appealing after year 6?

### Phase 5 — Balance + polish sweep (1 day, then loop)

Tune every constant in §5 via harness sweeps (survival isn't the metric
anymore — growth-curve shape is). Toast diet re-audit, client affordances
(segment pips, band edges, garden stage art, postcard), mobile pass.
Then: human playtest, feed notes back into a v7.1 list, repeat.

**Sequencing note:** Phases 1 and 2 touch disjoint halves of `game.js` and
could go in either order; gardens (3) depend on bands (2), planting (3)
depends on the node model (1). Nothing depends on 4.

---

## 5. Initial tuning values (all subject to Phase-5 sweeps)

Superseded in detail by §7 (the full spec) — headline numbers, kept in sync:

- Segments: start 8, +2 per milestone, cost ceil(len/150 px), refund after 5 s.
- Muddy edges: 0.5× ant speed during rain, +5 s after.
- Garden: seed cost 1🥩+1🍯, 4 stages × 12 s in comfort, harvest 3🥩; every
  2nd harvest per garden also yields a 🌰 seed; stalls outside the band.
  Garden count capped at 1 + milestones reached.
- Bands: frost row 2→7.5 over winter; damp row 14→7.5 at mid-spring peak
  (the curves overlap — there is deliberately NO permanently safe row);
  damp +2 rows for the duration of each autumn rain burst; summer drought
  pushes a dry band down to row 4 for its duration.
- Queen: −2 HP/s in frost or damp band, +3 HP/s in comfort; famine −3.5 HP/s;
  worker famine death every 25 s (was 15).
- Soak leak: 1 piece / 10 s per soaked stockpile.
- Planted flower: sprouts 20 s, holds 6 nectar, regrows 1 per 8 s in
  spring/summer, dormant (visible) in autumn/winter, dies of old age after
  2 full years (replant need); min 250 px from the dock (barren ring),
  min 80 px between flowers; banked seeds cap at 3 (excess harvests yield
  +1🥩 instead).
- Colony Bloom score: ants×2 + gardensHarvested×3 + flowersPlanted×4 +
  floor(stores/5), milestones at 10/14/18/24 ants.

## 6. Open questions (decide during playtests, defaults chosen)

1. **Tree vs free graph for trails** — default *tree* (simpler routing,
   subtree stakes). Revisit only if playtesters fight the constraint.
2. **How much water charm to keep visually** — bands are the sim; we can
   still render rain trickling at the entrance as pure cosmetics. Default:
   yes, cosmetics only.
3. **Winter length/activity** — with planning mode + melt Warn, is 25 s
   right? Default: keep, revisit in Phase 5.
4. **Endless vs arc** — default endless with postcards; consider an optional
   "8-year album" ending later.
5. **Bigs/aphids/repletes (README stages 3–5)** — stay cut until the v7 core
   proves fun; aphids are the natural next crop after fungus.

---

## 7. Detailed mechanics spec — how it all actually works

This section closes every loop from §3 at the level of "what happens on this
tick / this tap." Where it refines a §3 number, this section wins. It ends
with the economy math and the degenerate-strategy audit that shaped these
choices.

### 7.1 The one-page economy (read this first)

Every unit in the game and its full life:

```
SUGAR    wild flower / planted flower 🌼 ──forager──▶ dock ──hauler──▶ stores
         stores ──▶ eaten (0.01/s per mouth, ×2.5 winter)
                ──▶ tap-feed 🍼 (1 per hungry egg)
                ──▶ garden compost (1 per seeding)

PROTEIN  wild carcass ──forager──▶ dock ──hauler──▶ stores
         ripe garden 🍄 ──tap──▶ pieces in cell ──hauler──▶ stores
         stores ──worker ferry──▶ queen (4 = 1 egg)
                ──▶ garden compost (1 per seeding)

SEED     every 2nd garden harvest ──worker──▶ dock ledge (outbound, cap 3)
         ledge ──Bloom taps seed+spot──▶ ant walks out, plants ──▶ 🌼
         🌼 = renewable sugar node AND a permanent graph waypoint

ANTS     egg (4🥩 + ~2🍯 taps + warmth) ──▶ worker ──▶ more of everything
```

Three closed feedback loops, one per player plus one shared:

- **Bloom's loop:** better tree → more sugar/protein per trip → colony grows.
- **Burrow's loop:** gardens → protein + seeds → eggs → workers → more
  digging/hauling capacity → more gardens.
- **The shared loop (the game):** gardens make seeds → seeds make flowers →
  flowers make the meadow farmable *and* give the tree its hub nodes → more
  throughput feeds more gardens. Neither player can run their loop without
  the other's output. This is "growing the colony together" as literal
  systems coupling, not flavor.

Rates that make it balance (derivations in §7.8): a colony of N ants+queen
burns ~0.01·N sugar/s; one planted flower supplies ~13 sugar/year; one
garden cycle nets +2🥩 per 48 s. So ~1 flower per 4 mouths and ~1 garden per
2 eggs/year — the farm scales linearly with the colony, and milestones
(which gate garden count and segments) keep the two players' capacity
growing in lockstep. Neither side can race ahead of the other by more than
one milestone's worth.

### 7.2 Bloom — exact graph rules

**Nodes.** The dock, every wild source, every planted flower, and every
*husk* (see below) are nodes. There are no abstract waypoints: **planted
flowers are the waypoints**. If Bloom wants a trunk junction in empty
meadow, the way to get one is to plant a flower there — seeds are topology
pieces, not just food. (This is deliberate and load-bearing: it gives seeds
lasting value even after the sugar economy is saturated, and it makes the
meadow's *shape* a joint project — Burrow grows the seeds, Bloom decides
where the network's skeleton goes.)

**Edges.** Tap node A, tap node B (or drag A→B): a curved edge appears.
Constraint: one endpoint must already be connected to the dock's tree
(the dock itself counts), so the network is always a single tree rooted at
the dock. Cost: `ceil(len/150px)` segments from the segment pool. The edge
preview shows the cost and turns red if unaffordable — same affordance as
the current stroke preview. No edge may exceed 600 px (forces multi-hop
trunks through nodes — i.e., through flowers — rather than one mega-edge).

**Segments.** Pool starts at 8, +2 per milestone. Erasing an edge refunds
its full cost after 5 s (the delay stops erase-redraw twitching from being
free mid-rain). Erasing an edge orphans its subtree: orphaned edges gray
out and auto-refund after 10 s unless reconnected — softer than v6's
instant subtree deletion, and it makes *re-parenting* a real move: cut a
twig, immediately draw a cheaper edge from a nearer node, subtree survives.

**Husks.** A wild source that depletes while connected stays as a **husk
node**: it holds no food but still functions as a junction. A husk with no
edges fades in 10 s. Husks are the refactor pressure made visible — a tree
threaded through three husks is *paying segments for dead geography*, and
the fix (erase, re-parent onto a planted flower) is exactly the Mini Metro
"redraw the map around the new station" moment.

**Ant behavior on the tree.** An idle forager at the dock picks a leaf that
currently offers food it has a free paw for (weighted by total food along
the root-to-leaf path), walks the unique root→leaf path, harvesting at every
node it passes (1.5 s per pickup, one paw per food type — unchanged), turns
around at the leaf or when both paws are full, and unloads at the dock.
All the existing paw/through-route logic survives; `srcS` scanning is
replaced by "the nodes on the path," which is simpler and exact.

**Weather on the graph.** Rain muddies all edges (0.5× ant speed, edges
drawn dark) for its duration +5 s. Drought doubles the *regrow* rate pause
of planted flowers (they go dormant during the event) and makes newly
spawned wild sources 25 % richer (concentrated nectar) — drought is a push
toward the far wilds, rain a push to consolidate. Neither ever deletes
anything.

**Winter.** Foraging stops (foragers auto-return; Recall stays as a manual
override for stragglers — a worker caught outside when snow falls still
freezes after 6 s, the one hard co-op stake Bloom owns). The network stays,
drawn under snow. Winter verbs: erase/re-parent at zero cost (planning
season — refunds are instant), and place **seed markers** from banked seeds;
markers auto-plant at the thaw. Plus the melt Warn. Bloom's winter is
short, thoughtful, and busy — no dead season.

**Planting rules.** A seed on the dock ledge + a tap on a legal spot
(≥250 px from the dock — a visible barren ring of trampled earth around the
pit — and ≥80 px from any flower) sends the nearest idle outside ant walking
to plant it; the sprout takes 20 s. Planted flowers hold 6 nectar, regrow
1 per 8 s in spring/summer, go visibly dormant in autumn/winter, and die of
old age after 2 full years (a gentle replant rhythm so seeds never stop
mattering). The barren ring is the anti-degenerate rule: without it,
flowers next to the dock would delete the routing game.

### 7.3 Burrow — exact garden & band rules

**The two boundary rows.** All climate is two numbers, both drawn as soft
horizontal gradient lines with icons, both moving slowly and visibly:

- `frostRow(t)`: baseline 2 (rows 0–1 are always too exposed — this is why
  the entrance corridor was never living space). Winter: 2 → 7.5 across the
  season. Summer drought events: temporarily 4 (a dry band, ☀ icon).
- `dampRow(t)`: baseline 14 (rows 14–17 are permanent groundwater — the
  nest's floor). Spring: sinks 14 → 7.5 at mid-season → back (existing sine).
  Autumn: +2 rows upward for each rain burst's duration, relaxing back after.

**Comfort = strictly between the lines.** The peak curves *overlap* at 7.5
on purpose: at winter's deepest and spring's highest there is **no row that
is always safe** — so the nest must have a **summer wing** (rows ~3–6) and a
**winter wing** (rows ~9–12), and the queen, the active nursery, and the
gardens all breathe up and down the shaft once a year. This keeps 100 % of
the migration gameplay the water sim used to force, with two readable lines
instead of a fluid grid.

**Effects of being outside comfort — everything stalls, nothing dies:**

| Thing | in frost/dry band | in damp band |
|---|---|---|
| Egg | stalls (❄ shown) | stalls (💧 shown) |
| Garden | stalls | stalls |
| Stockpile | fine | leaks 1 piece / 10 s (drip animation) |
| Queen | −2 HP/s | −2 HP/s |
| Worker | fine (they're ants) | fine, walks through |

Queen regenerates +3 HP/s in comfort; she dies only at 0 — which takes 50 s
of continuous neglect *against* a visible meter and a visible line, and is
the game's only game-over.

**Garden lifecycle.** Build (Garden tool on a dug empty cell) → **seed it**
(tap; pays 1🥩+1🍯 from stores instantly — Burrow's hands do farming, like
tap-feed) → 4 visible stages, 12 s each while in comfort → ripe (glows,
gentle chime) → **harvest** (tap; 3🥩 pieces drop *in the cell*, plus a 🌰
on every 2nd harvest of that garden) → haulers carry the pieces to
stockpiles → reseed. If the stores are full, pieces wait in the garden cell
and it can't be reseeded — the same visible "build more storage" jam signal
as the dock, no rot rule needed. A ripe garden never spoils; harvesting is
never urgent, only wanted. Garden count is capped at 1 + milestones reached
(the progression lever that keeps carcass-trailing relevant early).

**Brood (unchanged mechanics, softened consequences).** Protein ferry →
queen lays into adjacent nursery → 🍼 tap-feeds from stores → hatch. Eggs
stall in bad bands instead of dying; hatch bonus in shallow rows is replaced
by "hatch 25 % faster in comfort *above* row 6" so the summer nursery still
wants to be high.

**Worker job priority (inside), replacing the v6 list:** 1 dig/fill jobs →
2 protein-to-queen ferry → 3 seed-to-dock ferry (when a 🌰 is in stores and
the ledge has room) → 4 haul dock goods to stores → 5 haul garden pieces to
stores → 6 wander near queen. One new job type (seed ferry); gate/bail jobs
are gone, so the list is *shorter* than v6's.

### 7.4 The dock — now a two-way membrane

- **Inbound pile** (cap 15, unchanged): foragers drop, haulers collect.
  Full pile = foragers wait visibly = "stop sending / build storage."
- **Outbound ledge** (cap 3, new, drawn on the meadow side): seed-ferry
  workers place 🌰 here; Bloom sees them appear — a little gift arriving
  from below, the reciprocal of food going down. The ledge is separate from
  the pile so an inbound jam can never block seeds (and vice versa).
- Both sides render on both screens (the dock is the one shared pixel-space)
  — Bloom watching their sugar vanish downward and seeds pop up is the
  heartbeat of the co-op.

### 7.5 Asymmetric information, restated for v7

- Bloom alone sees: weather forecast (rain/drought timers, season countdown),
  the meadow, wild spawns.
- Burrow alone sees: band positions and drift, stores, queen meter, garden
  stages, brood state.
- Warn stays exactly two buttons deep (autumn→winter, winter→melt), is
  Burrow's only forecast, and grants the visible "prepared" bonus (+15 %
  worker walk speed until the season turns). No hidden pace multipliers.
- New natural table-talk the seed loop adds, for free: "seed's on the ledge
  — where do you want your next hub?" / "plant me something west, the wilds
  there are rich but my trunk can't reach." This is the conversation the
  game is *for*, and it now has a concrete object.

### 7.6 One year in the life (moment-to-moment, year ~3)

**Spring (55 s).** Postcard fades. Damp line starts climbing toward the
winter wing. Burrow: harvest the two deep gardens *before the damp swallows
them* (they'd only stall, but that's a season of lost yield), carry the
queen up to the summer wing, reseed the shallow gardens. Bloom: markers
sprout into flowers, thaw reveals the tree; re-parent the two edges that
orphaned when autumn's wilds depleted; first wild feasts spawn far out.
Eggs from winter's ferrying hatch — hatch chime, +2 ants at the slider.

**Summer (55 s).** Peak flow. Both droughts push Bloom to spend her new
milestone segments on a long trunk to a rich far feast, chained through the
flower she planted last winter exactly for this. Burrow digs the winter
wing one cell deeper (frost crept to 7.5 last year; the postcard said so),
builds a third stockpile, taps 🍼 twice, seeds gardens on cooldown. The
seed ledge fills; Bloom banks one for winter planning.

**Autumn (45 s).** Rain bursts muddy the network — throughput halves in
waves, damp line jumps 2 rows with each burst, previewing spring. Burrow
slides the alloc slider up for the hoard push, pauses brood, reseeds the
*deep* gardens (they'll ripen in the winter comfort window), harvests
anything ripe up top. Bloom prunes the two spent wild limbs (segments
refund), keeps sugar lines hot, hits **📢 Warn** with 20 s to spare —
workers speed up — then Recall as the last burst ends.

**Winter (25 s).** Frost creeps down; Burrow carries the queen to the
winter wing, ferries protein there, tap-feeds under the frost line, and
harvests the deep gardens mid-season. Bloom, under snow: erases the whole
east limb for free, sketches next year's tree, places two seed markers at
its future junctions, warns the melt. Postcard: "Year 3 — 11 → 16 ants ·
7 gardens harvested · 4 flowers planted." Both players see it. That's the
loop.

### 7.7 Degenerate-strategy & failure-mode audit

Checked deliberately; each has a specific counter already in the rules:

1. **Plant flowers at the dock, trivialize routing** → barren ring (250 px)
   + wild richness still scales with distance, so the wilds always out-pay
   the farm per trip and pull the tree outward.
2. **Seed flood makes seeds meaningless** → every-2nd-harvest rate, ledge
   cap 3, banked cap 3 (excess → +1🥩), and flowers dying at age 2 create a
   permanent gentle demand. Seeds also never stop being *waypoints*.
3. **Garden spam makes Bloom's protein irrelevant** → garden cap = 1 +
   milestones; compost costs protein, so gardens can't bootstrap from
   nothing — the first eggs and first gardens need Bloom's carcasses.
4. **One deep row safe from both frost and damp** → curves overlap at 7.5;
   verified no integer row is inside comfort at both extremes.
5. **Turtle (never grow, never risk)** → score and unlocks are growth-based;
   a static colony's postcard literally flatlines. No death spiral though —
   turtling is *boring*, not punished. Cozy.
6. **Runaway growth outracing sugar** → eating scales with N but flower
   count is seed-gated and storage is dig-gated; the colony's own hunger is
   the natural soft cap. Famine still only kills 1 worker / 25 s with loud
   warnings — a bad year shrinks the colony back one milestone, it doesn't
   end the game.
7. **Bloom griefs/idles** → Burrow's carcass+garden loop keeps a slow game
   alive (queen fed from garden protein, stores from dock scraps), but
   without sugar inflow famine arrives in ~2 seasons — mutual dependence
   intact, just on a forgiving clock.
8. **Erase-abuse during rain** (erase muddy edge, redraw after) → 5 s refund
   delay makes it strictly worse than waiting out the mud.

### 7.8 The math (so Phase 5 sweeps start from a solved baseline)

- **Eating:** `0.01 sugar/s per mouth`; 13 mouths ≈ 0.13/s; a 180 s year
  with winter ×2.5 ≈ **28 sugar/year**, +~6 tap-feeds +~4 compost ≈ **38**.
- **Foraging:** round trip to a 500 px source ≈ 9 s walk + 3 s harvest =
  12 s for 2 pieces → **0.17 pieces/s per forager**. 5–6 foragers saturate a
  13-mouth colony's needs with headroom — abundance in season, scarcity only
  where it's cozy (the winter hoard).
- **Flowers:** 1/8 s regen over ~110 s of spring+summer ≈ **13 sugar/yr
  each** → 3–4 flowers ≈ the whole sugar budget at 13 mouths; ~1 more flower
  per 4 additional mouths.
- **Gardens:** cycle = 48 s + handling ≈ 60 s → net **+2🥩/cycle**; 2 gardens
  ≈ 1 egg (4🥩) per ~60 s of comfort time ≈ **2–3 ants/year** — which walks
  the milestone ladder (10/14/18/24) at ≈ 1 milestone per 1–2 years. Matches
  the Phase 4 gate.
- **Winter hoard target:** 25 s × mouths × 0.025 ≈ **8 sugar at 12 ants**
  plus spring ramp ≈ 2 stockpile cells — small, achievable, and exactly the
  size of ask that makes autumn feel like harvest-festival prep instead of
  doomsday prepping.

### 7.9 What this changes in the phase plan

Nothing structural; three refinements: Phase 1 gains husks, orphan-refund,
and the 600 px edge cap; Phase 3 gains the outbound ledge, seed-ferry job,
flower old-age, and the garden cap; Phase 4's milestone unlocks now also
raise the garden cap. The §5 headline numbers have been updated to match
this section.

---

## 8. v8 — playtest-driven tuning + the next cooperative levers (2026-07)

A fresh headless playtest of the shipped v7 (harness, 20× 8-year runs, plus a
live browser session at Year 3) found the colony **stable and pretty but flat
and clogged**: 20/20 survival with the queen pinned at 100 HP and danger-time
**0.0s** (no arc), sugar **glutting past 100** with the docks reading ⚠ JAM (no
scaling sink), and **Bloom idle ~⅓ of seasons** (10.6 idle seasons, 9.2 cmds/min
vs Burrow's 15) staring at a meadow full of nectar it can't reach once the
segment budget is spent. The four fun/cozy/coop/humming pillars each have a
lever; ① shipped, ②–③ are specced here.

### ① Sugar breathes; winter is a preparable drawdown — **DONE (v8)**
Sugar had almost no sink: `(ants+1)/100` per second, with the queen and brood
eating none of it, so it gluts. Fix (server/game.js): `ANT_RATION 100 → 82` and
`WINTER_EAT_MULT 2.5 → 2.9`, so the whole colony drinks its hoard proportionally
and winter multiplies the burn. Measured effect (40-run batches): sugar stops
glutting and now **swings 13–76 across the year**; danger-time rises **0 → ~3s**
(a real, gentle seasonal tide); survival holds **≈97.5%** with the bot partner
— a careless winter is a *scare*, not a death, and `📢 Warn`/hoarding finally
buy a visible margin. Soft-fail structure (protein-diet fallback, only fully
empty stores hurt the queen, healing +3/s) is unchanged. *Also this pass:
Burrow's worker slider is now "Inside workers" (inverted from Outside), and no
longer snaps back to the server value on every state tick — it only re-syncs
when the allocation or headcount genuinely changes, so tapping an egg to feed
it never stomps your setting.*

### ② Milestones should unlock **new verbs**, not just bigger numbers — *next*
Today a milestone grants only `+2 segments / +1 garden cap`; growth *inflates*
instead of *unfolding*, which is why late game feels samey. Lowest-risk, most
on-theme unlock is **aphid dairy for Bloom** (already in DESIGN, unbuilt): at a
mid milestone, Bloom can found one renewable nectar **herd** on a flower; it
out-yields a plain flower but **empties**, so you *walk the herd to a fresh
stem* — a continuous, tactile Bloom verb (the idle-killer) and a fragile thing
to shepherd (gentle stakes). Slice 1: a single herd, no winter-storage rule.
Later slices add the caste ladder (bigs → repletes) as further milestone verbs.

### ③ Give Bloom weather work that **protects Burrow** — the coop heart — **DONE (v9)**
Bloom and Burrow ran parallel loops joined only by the seed conveyor. **Weather-
works** now put Bloom's hands on the nest's climate, so both players share one
board:

- 💧 **Channel** — must be dug within 360 px of the pit ("it only drains what it
  can reach"). Each healthy channel holds the damp line **down** by 0.55 rows,
  clamped at the permanent groundwater (row 14): Bloom *eases* Burrow's melt,
  never cancels it. Measured: spring damp peak 7.50 → 8.05 with one channel.
- 🌿 **Shade** — eases the drought bake by 1.4 rows (measured: drought frost
  floor 4.00 → 2.60 with one shade) *and* lets planted flowers keep regrowing
  through a drought, which used to stop them dead.
- **Cost: a 🌰 seed** — the same seed a flower wants. That's the decision every
  seed now asks: *food this year, or a calmer nest below?* Burrow's gardens fund
  both, so Burrow can deliberately push seeds up to buy shelter.
- **Cap** `2 + floor(milestone/2)` — growth hands Bloom another way to shape the
  weather, which is the ② idea (milestones grant verbs, not just numbers) in
  miniature.
- **Upkeep**: works lose 0.30 condition a year (channels silt faster in rain);
  a worn one labels itself `silting — tap` / `thinning — tap` and one tap
  re-packs it. Nothing ever collapses — neglect just stops the help.
- **Legibility for Burrow** (the point): Burrow sees a ghost line at the depth
  the damp *would* have reached, labelled "💧 held back by 🌸 Bloom's channels",
  and the drought label becomes "🌸 Bloom's shade is holding it off".

Measured over 30-run batches, works are a real but non-dominant good: with them
30/30 survive, 60.1 ants, ⭐385, danger **0.6s**; the same bot with works
disabled gets 57.9 ants, ⭐374, danger **1.3s**. So the cooperative act halves
the queen's danger time and pays ~2 ants — while costing flowers (25.2 vs 25.9
planted). Worth doing, not a no-brainer.

Also this pass: `SEG_PER_MILESTONE 2 → 3`. The live playtest showed Bloom pinned
at **0 free segments** with rich far sources visible but unreachable — *blocked*,
not merely idle. Bloom's cmds/min rose 9.0 → ~10, growth 53 → 60 avg ants.

---

## 9. v10 — "the warm nest": warmth replaces the frost line (2026-07)

**The complaint:** "the frost and damp lines etc are not so interesting."

**Measured diagnosis** (new `server/feel.js`, 8 runs × 8 years on v9):

| | v9 baseline |
|---|---|
| queen's time in her top-2 rows ("ritual index") | **90.6%** |
| queen rows ever occupied | 9 of 18 |
| cells ever dug | **40.8 of 216** (81% of the nest never exists) |
| `moveQueen` share of Burrow's commands | **3.7%** |

So the comfort band was a *solved constraint*: two addresses (row 2 in the warm
seasons, row 10 in winter — the bot hardcoded exactly that), ~2 moves a year,
telegraphed 18s ahead. It was **1-D** (no rule ever read a column), **imposed**
(a ruler moves, you comply), **binary** (in-band or out), and it was
**avoidance** — "don't be in the bad place" — which is the opposite of the cozy
pleasure of *making a good place*. It was also 3.7% of the actions and 100% of
the fail states: maximum stakes, minimum engagement.

### The mechanic: warmth the colony produces
The frost line is **deleted**. Every cell now has a temperature, and heat is
generated by the colony itself:

- Sources: each indoor worker `+2.6°/s` into its own cell, the queen `+5.0°/s`
  (she is the hearth), a growing fungus bed `+2.6°/s` (compost).
- Losses: open neighbours exchange at `1.35`, packed earth pulls each cell
  toward its native soil at `0.32`, and a dug cell at row 0 trades with the sky
  at `3.4` — the mouth of the nest is a hole the winter pours in through.
- Native soil runs from the season's air at the surface to a steady `DEEP_T=14°`
  by row 12, so depth still means stability — it just is not the whole game.
- Consumers are all *soft*: brood speed `0.25 + 1.25·fit` (never stalls, only
  dawdles), fungus `0.3 + 1.2·fit`, and the queen only loses HP below `2°` or in
  the damp, with a plain-language chill warning at `8°`.

**Why this fixes the four failures:** heat diffuses in 2-D so **columns and
shape matter** (compact insulates, sprawl bleeds); the climate is **produced,
not imposed**; it is a **gradient**, every room readable as better or worse; and
the verb is **creation** — you build a warm home rather than dodge a ruler. The
damp line stays as the one honest ruler, so v9's weatherworks coop hook is
untouched, and Bloom's shade now also cools the roof in summer.

**Legibility:** the floor of every room is painted by its temperature (slate
blue → earth brown → ember amber, with a glow above 26°), undug earth carries a
faint version of the same gradient, and the HUD shows the queen's room in °C.
You can see the warm heart of the nest and the cold coming in the door.

### Measured result (15 runs × 8 years, vs v9 baseline)

| | v9 | v10 |
|---|---|---|
| survival | 20/20 | **15/15** |
| ants (year 8) | 60 | **66** |
| score | ⭐400 | **⭐456** |
| garden harvests | 51 | **70** |
| queen-danger time | 0.6–1.1s | **8.7s** (scares that resolve; no deaths) |
| **warmth the colony makes** | — | **+16.1°** above bare earth |
| `moveQueen` share | 3.7% | **0.4%** |

The last row is the whole point: the two-address ritual is gone, replaced by
keeping a home worth living in. The bot's build plan was rewritten to match the
new optimum — **compact, clustered, fungus beds packed against the nursery as
heaters** — instead of the old summer-wing/deep-bunker sprawl, and that change
alone was worth +5 ants and +33 score, which is a good sign that the mechanic
rewards genuine spatial thought.

### Honest open questions for the owner
- The queen now almost never moves (0.4%). That is the intended replacement of a
  chore, but it does mean *one* verb got quieter — worth a human playtest to
  feel whether the slider + layout decisions fill the space.
- The old "ritual index" metric is now measuring an obsolete idea (a queen who
  stays home is correct). `warmth made` is the meaningful number going forward.
- Warmth is currently set-up-once-and-stays-good; the ongoing pressure is that
  growth forces expansion which cools the nest. If that proves too gentle, the
  lever is a stronger surface drain or a per-ant heat falloff with colony size.

### ② The aphid dairy — **DONE (v11)**
Shipped: see §10 below.

### ④ Still open — the flow/score tweaks
Score still rewards hoarding (`floor(storeTotal/5)`) rather than throughput, and
the dock JAM is still just a red word rather than a shared flow meter both
players play into. Both remain open.

---

## 10. v11 — "the dairy": aphids give Bloom something to keep doing (2026-07)

The third lever from §8. A milestone now grants a **verb**, not a number.

### The loop
- **Settle** (`herd`): from milestone 2 (18 ants), Bloom drops a herd of 2 aphids
  on any living flower. Cap `1 + floor((milestone-2)/3)`, so growth hands you
  more dairies over time.
- **Milk**: a settled herd adds `HERD_YIELD 0.24 /s per aphid` of nectar to that
  flower and can push it past its natural cap — measured, a herded flower
  yielded **26 nectar in 90s against 12 unherded**, better than double. The herd
  fattens toward `HERD_MAX 6` while the stem is fresh.
- **Wear**: crucially, honeydew only accrues *as the nectar is actually taken*,
  so a stem tires in proportion to what you harvest from it. At
  `STEM_LIFE 9` it is milked dry and production stops.
- **Walk** — the point of the whole feature: tap the herd to pick it up, tap a
  flower to walk them there (they amble at 90 px/s, producing nothing en route).
  A tired stem freshens up on its own in `STEM_RECOVER 45s`, so the meadow
  becomes a small rotation you tend rather than a set of static taps.
- **Fragility**, per DESIGN's "renewable, efficient but fragile": an unshaded
  drought costs `0.055 aphids/s` — 🌿 shade from v9 is what saves them — and no
  aphid survives a winter outdoors.

### The cooperative beat (the best part)
At winter the herds come down the dock as **eggs** and overwinter in the nest.
How many wake in spring is **entirely Burrow's doing**: survival scales from 25%
at `4°` to 100% at `20°`, read off the queen's chamber — the v10 warmth field.
So Burrow keeping a snug nest now visibly protects *Bloom's* livelihood, which
is the mirror of v9 (where Bloom's channels protected Burrow's). Each half now
holds something the other cares about.

### Measured (12-run batches, vs v10)
| | v10 | v11 |
|---|---|---|
| survival | 15/15 | **12/12** (every batch) |
| ants (year 8) | 66 | **~68** |
| score | ⭐456 | **~⭐477** |
| garden harvests | 70 | **~82** |
| queen-danger | 8.7s | **~2.6s** |

Note the tuning history, because it is the honest part: the dairy at its first
setting (`HERD_YIELD 0.55`, `STEM_LIFE 16`) was a runaway — 78 ants, ⭐501 and
**danger 0.0s**, i.e. it deleted the seasonal tide v8 built. Nerfing the yield
alone did not fix it (0.24 still gave 80 ants and 0.3s danger) because *any*
food source compounds into a bigger, safer colony. The fix was to accept that
the colony is legitimately richer now and ask more of winter:
`WINTER_EAT_MULT 2.9 → 3.2`. Tension restored at ~2.6s danger with full survival.

### Honest open question
Bloom's idle-season count barely moved (10.0 → ~9.5) and cmds/min only 10.0 →
~11. One herd move per season is a *moment*, not an occupation. If Bloom still
feels idle in a human playtest, the next lever is either more herds earlier
(lower the cap curve) or a shorter `STEM_LIFE`, both one-line changes — but be
careful, since both also raise the power level that had to be tuned back down.

Supporting tweaks noted for a later pass: score rewards **throughput** (deliveries,
hatches, comfortable seasons) rather than `floor(storeTotal/5)` which pays you to
hoard; and lean the dock JAM into a shared **flow meter** with a small colony-wide
hum when kept clear — a "we're playing the same song" beat.

---

## 11. v12 — "the pruning & the living trails": fewer systems, each deeper (2026-08)

The owner's brief: *"reduce the mechanisms and focus on what is really relevant
and enjoyable."* Judged against our own shipped data, honestly — including
against features shipped in this very document.

### What was cut, and the evidence for cutting it
- **The aphid dairy (v11), entirely.** Its own PR conceded it bought "a moment,
  not an occupation" (Bloom idle 10.0 → 9.5), and it was the single biggest
  bundle of player-facing rules on Bloom's side: settle, milk, stem wear, walk,
  drought withering, winter eggs, wake %, caps. It also inflated the economy
  enough that winter had to be hardened to compensate — `WINTER_EAT_MULT`
  3.2 → 2.9 reverted with it.
- **Weatherworks wear/condition/re-packing (v9).** The silt, the rain wear, the
  "tap to re-pack" nudge, the works cap. A maintenance chore wearing the costume
  of a mechanic — and a violation of the game's own stated principle, *"nothing
  you build is ever erased."* Works now cost a seed, build once, and simply are.
  Their two effects are unchanged and each fits in one sentence.

Net **−331 lines**, and the pitch of each remaining system fits in a breath.

### What was deepened: the living trails
The one system that IS Bloom — the trail tree — was degenerate. Measured at
year 8: **one artery leaving the pit, all 22 nodes on it, max depth 11.**
Because segments only bought *reach*, the cheapest tree was a chain, and a
chain was correct. One degree of freedom, one right answer, nothing to think
about — which is where Bloom's idle third actually came from. v9 and v11 tried
to fix that idle by adding *more construction to a game that was already all
construction*; the fix was to give the existing construction an operating
pressure instead.

Now trails have **throughput**: an edge carries `CROWD_PER_SEG 2.0` ants per
paid segment at full stride; past that everyone on it slows, floored at
`CROWD_FLOOR 0.55` — soft, eased over ~0.4s, never blocked. The trail blushes
amber and its marching dots bunch and crawl, so the jam is legible at a glance
and so is the relief when a second artery takes the weight. Segments now buy
reach *and* flow, which is a real dilemma every time, played with the same two
verbs (draw, erase) Bloom always had. Zero new buttons, zero new objects.

The bot's attach heuristic learned the same lesson (nearest-node → nearest
after a 60 px/hop depth toll), and a stale seg-budget formula from v9 was fixed
(`8+2/milestone` → `8+3/milestone` — the bot had been under-using its budget).

### Measured (20-run batches; live browser verified, zero console errors)
| | v11 | v12 |
|---|---|---|
| survival | 12/12 | **19/20** |
| ants (year 8) | ~70 | **~82** |
| Bloom idle seasons | ~9.5 | **8.1** (best of any version) |
| Bloom cmds/min | ~11 | **12.6** (best of any version) |
| arteries leaving the pit | 1 | **2–3** |
| max tree depth | 11 | **~5** |
| queen danger | ~2.6s | 1.9s |

The proof the pressure is real: the same game played by the old chain-building
bot ends at **42–49 ants**; the radial bot ends at **83–90**. Network shape is
now roughly a 2× outcome. And an emergent property worth loving: loosening
capacity doesn't clean the network — the colony just grows until it saturates
it again. The pressure never resolves; the network is never finished.

### Still open (unchanged)
Score still rewards hoarding (`floor(storeTotal/5)`); the dock JAM could be a
shared flow meter. Both remain the next candidates — as *changes to existing
systems*, per the v12 lesson, not additions.
