# Bloom & Burrow — “many hands”

The design of v22. Everything below is implemented; where the build had to
depart from the first draft of this document, the text says so and why. Rates
are the tuned values in `server/game.js`; the measurements in “How we will
know” come from `node server/feel.js 8 1`.

## Promise

Two people on a sofa, a device each, one colony between them. Each runs half
of a small economy, and each half feeds the other. For about forty minutes
they nudge it, watch it hum, talk about what it needs next, and end the
evening with a postcard of something they grew together — and a colony that
will still be there next week.

The measure of success is not how much the players do. It is how often one of
them says something to the other.

## What the current build taught us

Twenty-one versions have swung between adding systems and pruning them. The
measurements from v21 say the problem was never the number of systems:

- **Supply does not matter.** The pantry is pinned at its cap from the second
  minute of a six-year run to the last. The nest can never use what the meadow
  sends, so nothing Bloom does changes the outcome.
- **The busy role is the irrelevant one.** Bloom taps 4.8 times a minute
  rotating patches whose yield the nest cannot use. Burrow, whose rooms actually
  set the pace, acts 0.7 times a minute and has nothing left to do once the
  fourteenth room is placed in year five.
- **Ants are a score, not an engine.** The colony reaches 166 ants; the last
  unlock arrives at 88, and none of them has a job a player gave it.
- **The economy is a line.** Meadow → nest → ants, and it stops there. Almost
  nothing travels back, so the players are a supplier and a customer rather
  than two halves of a loop.
- **There is no evening.** Years repeat with no arc, no ending, and no moment
  where the two players have to agree on anything.

So the rework changes the shape of the economy rather than the count of its
parts: a loop instead of a line, standing decisions instead of upkeep taps,
ants that are spent instead of counted, and a sitting with a beginning and an
end.

## Five rules

1. **A loop, not a line.** Everything one half makes is something the other
   half needs. Goods go down, compost and hands come back up.
2. **Decisions stand.** A tap changes how the colony runs until someone
   changes it again. Nothing needs re-tapping to keep working. Put the device
   down to pour a glass and the colony is exactly as healthy when you return.
3. **Every ant is a hand.** Population is not a counter; it is the thing both
   players place. Growth means more hands, and more hands means a bigger
   engine.
4. **The pinch crosses the dock.** At any moment exactly one thing is holding
   the colony back, the game says what it is and whose side it is on, and
   fixing it should move it to the other player. That seesaw is the hum.
5. **Nothing is ever lost.** No death, no decay, no upkeep, no timers that
   expire. A shortage makes a room wait and shows what it is waiting for.

## The economy at a glance

```
            MEADOW (Bloom)                         NEST (Burrow)

   flowers ──🍯 nectar──┐                 ┌──▶ Nursery ──▶ 🐜 a new hand ──┐
   leaf piles ─🍃 leaves─┼──▶  DOCK  ──▶ ─┼──▶ Garden ──▶ 🍄 mushroom      │
   pines ───🟠 resin────┘       ▲         └──▶ Honey pot ─▶ 🍯✦ honey      │
                                │                  │                       │
        richer patches ◀── 🟤 compost ◀────────────┘ (from every garden)   │
        new patches                                                        │
                                                                           │
   foragers ◀───────────── THE DOORSTEP ◀──────────────────────────────────┘
   tenders  ◀───────────── (free hands both players can call)

   surplus of everything ──▶ the shared PROJECT ──▶ a landmark and a perk
```

Three raw goods come down, one crafted good goes back up, and new ants arrive
at a doorstep both players can see. The first evening starts with only
nectar, leaves, mushrooms, and compost; resin and honey arrive a third of the
way in.

## One grammar, two boards

Both players have the same two verbs. Only the board differs.

- **Send** — tap a place to call a hand from the doorstep to work there. Tap
  its badge to send it back to the doorstep.
- **Grow** — spend what your partner's half made to build or improve a place.

If the doorstep is empty, Send moves the hand from that player's own
least-productive place instead, so reshuffling is always one tap.

### Bloom — the meadow, in one sentence

*Decide where the foragers go, and turn the nest's compost into a richer
meadow.*

- **Patches** give nectar, leaves, or resin. Each has a richness of one to
  three pips and holds one more forager than its richness. Richness speeds
  gathering (14 s, 9 s, 6 s a load) rather than multiplying the load: an
  early build that tripled the load let a few enriched patches flood the
  pantry and took every decision away from the meadow.
- **Each extra forager on a patch brings a little less.** Gathering is shared:
  two foragers together gather 1.6× as fast as one, three 1.9×. Walking is
  not shared, so crowding hurts near patches more than far ones. The ring
  around a patch is drawn from its crowding and settles by itself. Rotation
  is no longer a job. Spreading out is simply better than piling up, until
  the good you need lives on only one patch.
- **Distance is real.** A far patch takes longer per trip, so near patches are
  worth more per hand and far ones are worth improving.
- **Grow with compost.** Enrich a patch by one leaf, or sow a new patch on one
  of the meadow's open plots, choosing what grows there. Plots are fixed
  places with a visible soil — sunny, damp, sheltered — that says which season
  will favour whatever is sown.
- **Works**, from the second tier: a **waystation** shortens every trip from
  the patches in its ring; a **hedgerow** lets the patches in its ring regrow
  faster and so carry one more forager without thinning. Both keep their
  rings, previews, and overlap from v20.

Bloom's long game is the map: which plots to sow with what, which corner to
make rich, where two rings overlap.

### Burrow — the nest, in one sentence

*Decide which rooms run, and turn the meadow's goods into more hands.*

- **Rooms need a tender.** A room with no hand in it rests. This replaces
  work shifts, focus, and the nursery reserve switch with one visible fact: an
  ant is standing in the room or it is not.
- **A second tender speeds a room by half.** This was not in the first
  draft. Without it the nest ran out of places for hands long before the
  meadow did, so spare hands always ended up foraging, and a more efficient
  meadow freed hands with nothing better to do — measured, it was worth 0%.
  With a second place in every room, a hand in the meadow is always a hand
  not quickening a room, and the split is a real trade.
- **Garden:** 1🍃 → 1🍄, and every harvest also leaves 1🟤 compost. Compost
  never blocks a garden: what nobody carries up returns to the soil.
- **Nursery:** 2🍯 + 1🍄 → one new hand, who naps on the doorstep.
- **Honey pot** (second tier): 3🍯 → 1 honey, slowly. Honey pays for room
  upgrades and projects.
- **The dock crew** has two places, three from the first tier. Its hands
  carry goods down and compost up, one at a time (two from the second tier).
  An understaffed dock is a pinch like any other.
- **Grow with raw goods.** New rooms cost leaves and nectar; from the second
  tier they also cost resin. A room can be deepened once, with honey and
  resin, to run two batches side by side with up to four tenders.
- **Layout still matters.** Gardens help neighbouring rooms, the hearth helps
  nurseries, exactly as today. Adjacency rewards a plan without punishing the
  lack of one.

Burrow's long game is the ratio: how many gardens per nursery, when to stop
raising hands and start making honey, which room deserves the next tender.

### The doorstep

Every new ant walks to the nest entrance and naps in the sun. Both players
see the doorstep at all times, and either may call a hand from it. Nobody can
take a hand off the other player's board, but either can send their own back.

This is the central shared decision of the game and it recurs with every
birth: *does this one go out or stay in?* Sometimes the pinch answers it.
Often it does not, and the players have to talk.

A napping ant costs nothing. It is an invitation, not a problem.

## The pinch

One soft line, identical on both screens, always present:

> 🍃 Leaves are thin — the meadow's move.
> 🍯 The pantry is brimming with nectar — the nest's move.
> 📦 Goods are queueing at the dock — the nest's move.
> 💤 Two hands are napping on the doorstep — anyone's move.

It names the single stage that has waited longest over the last twenty
seconds: a room starved of a good, a good with nowhere to go, a queue at the
dock, or idle hands. It never shows two things, never uses alarm colours, and
never counts down. When nothing is waiting it says the colony is humming, and
means it.

The pinch replaces the supply forecast, the need card, and most toasts. Next
to it, every good shows two small numbers — arriving and used per minute — so
a player who likes to read the engine can, and one who does not can simply
follow the sentence.

Tapping any good on the shared strip **asks** for it: the good glows on the
partner's screen for a few seconds. It is the whole communication system, and
it exists mostly as a prompt to say the thing out loud.

## The project

There is always one shared project standing at the dock, and it is the sink
that never fills. Whenever a good is above half of its pantry space, the
spare flows into the project by itself; rooms are always served first. A
supply the nest cannot use is therefore never wasted, which is what makes the
meadow matter at every stage of the game.

When a project completes it leaves a permanent landmark and a colony-wide
perk, and three more are offered. **Starting the next one takes both players
tapping the same card.** A few from the deck:

| Project | Mostly eats | Leaves behind |
|---|---|---|
| The Great Root | leaves, compost | A second lane at the dock |
| The Rain Barrel | nectar, resin | Damp plots are favoured in every season |
| The Sun Terrace | resin, mushrooms | Two more plots open in the meadow |
| The Deep Gallery | resin, honey | Room for four more chambers |
| The Long Table | mushrooms, honey | Napping hands quietly help the dock |
| The Royal Cell | honey, a lot of it | A princess for the winter flight |

A first evening should finish three or four. The Royal Cell can be built more
than once and is what the year is ultimately for.

## An evening is a year

One sitting is one colony year: about thirty-five minutes on the clock at 1×,
closer to forty-five with talking. Either player may still pause, or set the
pace from half to triple speed.

| Season | Length | The economy leans | The shared beat |
|---|---|---|---|
| Spring | 10 min | Flowers flush; sunny plots favoured | Bloom chooses a gift for the nest |
| Summer | 10 min | Long days, quicker trips | Burrow chooses a gift for the meadow |
| Autumn | 10 min | Leaf fall and resin; sheltered plots favoured | Bloom chooses a gift for the nest |
| Winter | 4 min | The meadow sleeps | Both keep the nest; the flight; the postcard |

**A season is a soft turn.** Each one changes which patches are worth a hand,
so both players have a reason to look up and rearrange a few things, then sit
back for several minutes while it runs.

**Season gifts.** At each turn one player is shown two small boons *for the
other player's half* and picks one — quicker tenders or a deeper pantry for
the nest; faster regrowth or lighter feet for the meadow. You cannot choose
well without asking your partner what they need. The card does not pause the
game and picks itself kindly if ignored.

**Winter is for sitting together.** The foragers come home and both screens
show the nest. Bloom's hands keep the rooms company, which speeds them, and
both players pour the stores into whatever the project still needs. Then
every finished princess takes flight, and the year closes on a postcard:
hands raised, patches sown, rooms dug, landmarks built, princesses flown, and
a small map of the meadow and nest as the two of them left it.

There is no failing a year. A colony with no princess “wintered well”. One,
two, or three flights are the gentle version of a score.

**The colony is kept.** The next sitting opens on the following Spring with
everything in place, a few new plots and chambers within reach, and a
slightly hungrier deck of projects. The postcards collect on a shelf in the
lobby. The thing a couple comes back to is not a high score. It is theirs.

## Growth

The colony opens with eight hands: three foraging, three in the nest (garden,
nursery, dock), and **two napping on the doorstep** — so each player's first
tap is the central decision of the game. As in v21 the starter rooms begin
one beat before their payoff, so the first mushroom and the first birth
arrive within seconds.

Population opens the game up in tiers:

| Hands | Opens |
|---|---|
| 8 | Nectar, leaves, mushrooms, compost; four patches of nine plots; the first project |
| 14 | Resin pines; honey pots; a third dock place |
| 22 | Meadow works; deepening rooms |
| 30 | The Royal Cell joins the project deck |

A first year should end at roughly forty hands, few enough that each is still
an ant you placed. Brood grows hungrier by two nectar and half again slower
per tier, which keeps growth gently accelerating rather than compounding and
keeps nectar honest as the scarce lane. Chambers open 4, 6, 8, 10 by tier
(+3 with the Deep Gallery). The bots, which place every hand promptly, end
the year at about 53; two people talking should land nearer forty.

Starting rates, chosen so that one forager feeds between one and two rooms and
no ratio is obvious in advance:

| | Rate |
|---|---|
| One forager, plain near patch | about 3 goods a minute |
| Garden | 1🍃 every 30 s |
| Nursery | one hand every 180 s, +50% per tier |
| Honey pot | 1 honey every 60 s |
| One dock hand | about 7 goods a minute, either direction |
| Second tender in a room | +50% pace |
| Enrich a patch / sow a plot / a work | 3 / 4 / 8 compost |

## Learning the game

**Tap anything to see what it does.** There are no tool modes for the core
verbs. Tapping a patch, an empty plot, a room, a dashed dig square or the
dock opens a card beside it: what it is, its recipe (“🍯🍯 + 🍄 → a new ant”),
how long a batch takes with one or two tenders, what it is waiting for and
whose move that is, and big **− / +** buttons for its ants. Enrich, sow, dig
and deepen live on those cards too. A disabled button always says why
(“needs 3🟤, you have 1”). With a mouse, hovering shows the same card in
compact form. The board never changes meaning under a finger: an early
build where tapping a full patch quietly sent an ant home, and tapping with
nobody napping quietly stole one from elsewhere, was the main reason Bloom
felt unpredictable.

**Guidance points at places, not at the player.** When the pinch line says
it is your move, the spots on your board that would fix it glow softly: an
untended room, the dock, patches of the scarce good, plots to sow. Lessons
sit beside the thing they explain, with a pulsing ring and a 👇 on it, and
shrink to a one-line reminder while a card is open. Pop-ups are limited to
problems with your own action and a few shared moments (a tier opens, a
project finishes, a princess flies, your partner pauses or picks your gift).
Births ring a chime and pulse the napping counter instead of interrupting.

A new player starts with a bare screen: the board, the season, the colony's
size, pause, help and seats. Every other piece of interface belongs to a
lesson and appears when that lesson introduces it, at the moment it first
matters. Each lesson asks for one action and finishes when the player does
it.

| | Bloom | Burrow |
|---|---|---|
| 1 | Tap the glowing patch, press + | Tap the nursery, press + |
| 2 | The shared stores | the same |
| 3 | What to do next (the pinch, and the glow) | the same |
| 4 | Compost arrives: tap a patch, press Enrich | The dock crew (when goods queue) |
| 5 | Tap an empty plot and sow | Tap a dashed square and dig |
| 6 | The shared project | the same |
| 7 | The partner window, asking, pause and seats | the same |

The rest wait for their moment: the first season gift, the first finished
project and the vote, each new tier, the Royal Cell, and the first winter.
In a new colony the first gift waits four minutes. What a player has
learned is remembered per seat; **?** recaps it and can replay the tutorial
or reveal everything.

## What each player sees

- **Their own board**, full screen, drawn as today.
- **The shared strip** along the top, identical for both: the season dial, the
  doorstep, the pinch, each good with its two flow numbers, and the project.
- **A window onto the other half**: a small live view of the partner's board
  in a corner. It is read-only and it is there so that “look what I just
  built” has something to point at.

Sound carries the state too. Each working room and each loaded forager adds a
quiet voice, so a colony that is running well is audibly fuller than one that
is waiting. The hum should be literal.

## Deliberately absent

- **Upkeep taps.** No rotating patches by hand, no collecting finished work,
  no re-opening anything.
- **Sliders and shifts.** Hands are placed one visible ant at a time. This
  brings back per-ant placement, which earlier versions cut, on purpose: what
  was cut was an abstract ratio to manage, and what returns is an ant standing
  in a room.
- **Timed objectives.** Seasonal wishes are replaced by a project that waits
  forever and gifts that cannot be missed.
- **Storage buildings.** The pantry grows with the colony; the project absorbs
  the rest.
- **Extra meters.** No chorus, focus glow, familiarity, forecast strip, or
  score formula. The pinch, the flows, and the postcard cover all of it.
- **Anything that can go wrong.** No death, decay, starvation, frost, queen
  health, or destructive weather, and no way to harm the other half.

## From v21 to here

| Today | Becomes |
|---|---|
| Trails with one forager each, capped at five | Any free hand, on any patch with room |
| Fullness tiers and manual rotation | The same fullness, settling by itself; diminishing returns per extra forager |
| Root-seeds, slow and rare | Compost, steady, from every garden harvest |
| Eight fixed patches | Four to start, the rest sown on fixed plots |
| Waystation and hedgerow | Kept, as second-tier works bought with compost |
| Automatic room crews, focus, reserve | One or two tenders per room |
| Surplus → seed progress | Surplus → the project |
| Colony wishes | Projects and season gifts |
| Larders, supply forecast, need card | Removed; the pinch and flow numbers |
| Milestones for trails and room slots | Tiers that open goods and buildings |
| 174-second years, endless | A 34-minute year that ends, in a colony that persists |

It was built in an order that proves the riskiest claim first:

1. **Hands and the pinch.** Doorstep, Send on both boards, standing foragers
   with diminishing returns, tenders, the pinch line. No new goods. If the
   pinch does not cross the dock, nothing after this matters.
2. **The loop.** Compost up, enriching and sowing, the project as the
   surplus sink.
3. **The evening.** Long seasons, gifts, winter in the nest, the postcard,
   the kept colony.
4. **The second tier.** Resin, honey, deepened rooms, works, the Royal Cell
   and the flight.

## How we will know

Each of these is checked by the bot harness (`node server/feel.js`) or by
watching two people play. The bracketed result is v22 with bots on both
seats, eight runs of one year.

- **Supply matters.** Giving either half 20% more capacity raises the year's
  final hands by at least 5%. [Nest +18–31% passes. The meadow is borderline:
  between −3% and +9% across batches of eight runs. The nest still binds
  more often than the meadow.]
- **The seesaw.** Neither side holds the pinch for more than 60% of a year,
  and it changes sides at least once every two minutes on average.
  [Meadow 43%, nest 42%, humming 15% — passes. Sides change 0.38 times a
  minute, short of 0.5.]
- **The glass of wine.** Three minutes with no input from either player
  loses nothing and leaves both halves still running. [Passes: goods and
  hands only rise; births and harvests continue.]
- **Even hands.** Each player makes between one and three decisions a minute,
  and the two are within a factor of two of each other. [Bloom 2.2, Burrow
  1.4 — passes. v21 was 4.8 and 0.7.]
- **No upkeep.** Zero actions in a year are needed merely to keep something
  running as it was.
- **One sentence.** A new player can say what their role is after the first
  minute, without the coach.
- **The talk test.** At least one decision each season cannot be made well
  without asking the other person.
- **The ending.** A year at 1× finishes inside fifty minutes, on a postcard
  both players want to look at. [34 minutes of clock.]

No upkeep, one sentence, and the talk test need two people on a sofa.

## Open questions

- **Past forty hands.** In later years single-ant placement will stop
  scaling. Deepened rooms holding small crews is the likely answer, but it
  should be designed against a real second-year save, not guessed.
- **One device.** A shared-screen mode for one tablet between two people would
  suit the setting well and is not designed here.
- **Solo with the bot.** The bot can place hands, but a partner who never
  talks removes the point of the doorstep. Solo may want the bot to state its
  wants through the Ask glow.
