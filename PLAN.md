# v20 "Bloom builds too" — completed

## Target feeling

“The meadow is a place I made, and the nest can feel it.”

## Problem

v19 gave Bloom's routing consequences, but the role still had only one verb and
no build. Measuring it turned up something worse underneath.

**The colony was entirely demand-bound.** Injecting three free goods per second
into the meadow changed the final colony by nothing at all — 148 ants either
way, with the pantry at cap 57% of the time and 3.3 brimming patches sitting
idle. Bloom could fall below the demand line by neglecting the rotation, but
could never rise above it. That is a floor, not a ceiling, and it meant *any*
supply-side idea for Bloom — works, guests, weather — would measure 1.00×.

## Changes

1. Give Bloom a build: up to three **meadow works** placed on open ground,
   paid for with the same root-seeds as rooting.
2. **Waystation** — patches in its ring drop off close by, and one shuttle
   carries ten goods at a time down the long walk to the dock.
3. **Hedgerow** — patches in its ring rest back about 40% faster.
4. Show each work's ring, the patches it covers, and a live preview while
   placing, so the choice is judged by eye before the seed is spent.
5. **Familiarity** — a forager keeping one patch walks up to 40% quicker, and
   moving it resets that, so staying has a case against rotating.
6. **Well-fed rooms** — a room works up to 50% faster when the good it eats is
   plentiful, making the pantry level a dial rather than a cap.
7. **Surplus becomes seed progress** — goods arriving at a full pantry fund
   rooting and works instead of evaporating. The one sink that never fills.
8. Retune room times (garden 30→43s, nursery 65→95s) so attentive play lands on
   the same growth curve as before rather than a faster one.
9. Teach the bot to place works over the clusters that most deserve them.

## Result

- Bloom's play now spans 210 ants rotating against 135 set-and-forget, up from
  204/139 — and the gap now shows in the meadow too: a rotating Bloom roots all
  eight patches and builds out its works, a neglectful one builds nothing.
- Growth pacing preserved: 65.7 ants over five years against 66.2 before, first
  birth at 21s, room uptime 100%, 3.5–5 Bloom actions per minute.
- A waystation is worth 1.12–1.22× on deliveries when supply is the binding
  constraint, and placement decides which — 1.17× over the south cluster
  against 1.06× over the west.

## Known limitation

In a *saturated* late colony the works still measure 1.00× on ant count, because
growth there is capped by room count and nursery time, not by supply. Works pay
off in what they let Bloom build and how fast the meadow comes together, the
same way Burrow's adjacency bonuses are modest next to simply having more rooms.
Making late-game supply matter needs a demand-side change — more chambers, or a
progress sink that scales with the colony — which would touch Burrow's balance
and is deliberately left alone here.
