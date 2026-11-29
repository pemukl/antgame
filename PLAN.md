# v24 "Tap to see" — completed

## Target feeling

“I can point at anything and it tells me what it does.”

## Problem

- Bloom's taps were unpredictable. Tapping a full patch sent an ant home.
  With nobody napping, a tap quietly pulled a forager off another patch. The
  − badge was about 8px across. An ant just called back couldn't be reused
  until it reached the doorstep.
- Burrow had no way to read what a room processes into what.
- Toasts and banners interrupted constantly; guidance lived in a corner card.

## Changes

1. Tap-to-inspect cards for patches, plots, rooms, dig spots and the dock:
   recipe, timing with one or two tenders, status and whose move it is,
   − / + buttons, and Enrich, Sow, Dig and Deepen in context. Hover shows the
   compact card.
2. The mode tools are gone: Send, Enrich, Sow, Garden, Nursery, Honey pot,
   Deepen. Only Bloom's Build (works) remains a placement mode.
3. Ants walking back to the doorstep are free hands, so − then + moves an
   ant straight across.
4. Dig spots are always faintly visible; the hovered or chosen one lights up.
5. The pinch line says whose move it is, and on your move the fixing spots
   glow on your board.
6. Lessons anchor beside their target and shrink while a card is open; their
   tasks are now "tap the glowing thing, then press +".
7. Toasts only for your own problems and a few important shared moments;
   births chime instead of bannering.

## Result

- Headless runs on desktop and phone: Bloom tap → card → + adds a forager;
  − then + keeps the crew; hovering a room shows its recipe and batch time;
  a dash square → Garden digs a room. No toasts fired during the onboarding
  and there were no page errors.
- Simulation checks unchanged within noise.

---

# v23 "One thing at a time" — archived

## Target feeling

“I never had to read anything, and I always knew what to do next.”

## Changes

1. A lesson engine in the client. Every interface element carries a
   `data-learn` key and stays hidden until its lesson introduces it.
2. Eight basic lessons per seat, in order, each with one concrete action that
   completes it and a pulsing ring on the board or control.
3. Just-in-time lessons for gifts, the first project vote, each tier, the
   Royal Cell, and winter.
4. The first season gift in a new colony waits four minutes; later gifts
   arrive 20 seconds into their season.
5. Less clutter: one Sow tool with a crop picker and one Build tool with a
   works picker; stores show their net flow instead of in and out; the
   empty shared strip stays hidden; on phones the pace button lives in the
   pause menu.
6. **?** opens a recap of everything learned, with replay and reveal-all.

## Result

- A fresh player sees only the board, the season, the colony's size,
  pause, help, and seats.
- Headless walkthroughs of both seats complete the basics with no page
  errors, on desktop and phone.
- Simulation checks are unchanged within noise. Re-measuring showed that
  the meadow supply check swings between −3% and +9% across batches; it is
  borderline, not passing as v22 reported.

---

# v22 "Many hands" — archived

## Target feeling

“We kept saying things to each other.”

## Changes

1. Rebuild the economy around **hands**: every ant is placed by a player,
   new ants nap on a shared doorstep, and both players use one verb (send /
   send back).
2. **Foragers stay put**; crowding shares a patch, so rotation upkeep is gone.
   Richness speeds gathering and adds a forager slot.
3. **Rooms need tenders**; a second tender speeds a room by half. The dock
   is a crew the nest staffs.
4. **Compost flows back up** from every garden; Bloom spends it to enrich
   patches, sow fixed plots (soil sets the favoured season), and build works.
5. **The project** is the never-full sink for spare goods, chosen together
   by matching votes; finished projects leave landmarks and perks. The Royal
   Cell makes a princess for the winter flight.
6. **The pinch** line names the bottleneck and whose move it is; goods show
   per-minute flows; tapping a good asks the partner for it.
7. **An evening is a year**: 10/10/10/4-minute seasons, season gifts chosen
   for the other half, winter in the nest, a postcard, and a colony saved to
   disk between evenings with a postcard shelf in the lobby.
8. **Tiers** at 14/22/30 hands open resin and honey, works and deepening, and
   the Royal Cell.
9. **Seats**: heartbeats instead of open connections decide who holds a seat;
   taking the bot's seat moves the bot across; any seat can be swapped in
   game; pages rejoin their seat after reloads and server restarts.
10. A live **window onto the partner's half**, a nest view that zooms to what
    is dug, and a hum that gets fuller as more of the colony works.

## Result (bots on both seats, `feel.js 8 1`)

- Year: 34 minutes of clock; ends at ~53 hands, ~6 projects, ~1.5 flights.
- Supply matters: meadow +20% → +9% hands, nest +20% → +31%.
- Pinch: meadow 43%, nest 42%, humming 15%; 0.38 side changes a minute
  (target 0.5 — not yet met).
- Actions: Bloom 2.2/min, Burrow 1.4/min (v21: 4.8 and 0.7).
- Three hands-off minutes lose nothing.

---

# v21 "One-tap rhythm" — archived

## Target feeling

“I tapped once, something delightful happened, and I immediately understood
what to do next.”

## Changes

1. Remove the added Colony Chorus and its extra meter, boost, guide, and
   celebration layer.
2. Hide the demo's secondary systems: wishes, supply forecasting, work shifts,
   nursery reserve, larders, waystations, and hedgerows.
3. Make meadow rotation one tap: choosing a fresh patch automatically rests the
   most depleted active patch when every forager is busy.
4. Keep only the readable core verbs: Bloom routes and roots; Burrow places
   Gardens and Nurseries.
5. Start at nine ants with nearly completed starter rooms and shorten digging,
   bringing the first room to ~1.5s and the first birth to ~6s.
6. Give Burrow two immediate room slots; the first birth opens a third, so both
   roles make several meaningful taps in the opening ten seconds.
7. Give automatic room crews a balanced natural rhythm and enough pantry space
   that the demo loop does not demand storage management.
8. Keep the compact mobile Bloom toolbar and rewrite the coach around the two
   core actions.

## Result

- First trail: ~1.5 seconds with the solo bot (immediate for a human tap).
- First room: ~1.5 seconds.
- First birth: ~6.1 seconds, immediately unlocking the next chamber slot.
- First meadow delivery and root-seed: ~7 seconds.
- Meadow and rooms move together for roughly 87% of play.
- No extra objective, activation, storage, or staffing systems appear in play.

---

# v20 "Bloom builds too" — archived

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
