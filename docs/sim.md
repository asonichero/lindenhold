# The headless sim: what it runs, and what it found

The sim is the game without its 3D: the house as a plan, the guests on the timetable, location bracelets, the Night Steward, the bench, the
two queues and the Reckoning, stepped in game seconds. It runs the same in Node (the tools and the tests) and in the
browser (`debug.html`). The design it follows is [`design.md`](design.md).

## Running it

```bash
npm run calibrate              # times each band on the correction engine and sets the clock (tools/calibrate.js)
```

```bash
npm run sim -- 28 3 all        # 28 days × 3 seeds for every bot policy (tools/simulate.js)
```

```bash
npm run sim -- 14 3 all amber --tempt=2.5    # the same with every temptation multiplied
```

```bash
npm test
```

```bash
npm run serve                  # then open http://localhost:8126/debug.html
```

`debug.html` takes `?seed=`, `?auto=<policy>` (a bot plays you), `?speed=` and `?at=<hours after 07:00>` (jumps
there first), and `?adult` (skips the 18+ notice). `node tools/shot.js "<page>" out.png` screenshots it.

## What's in it

| File | What it does |
|---|---|
| `js/content.js` | All the numbers: the day, the breaches and their bands, traits, the two streams, waiting, the passing smack |
| `js/guests.js` | Guests made procedurally: stream, trait, stats, habits, pain, Accord, look (Subbi's), friendships. All 18 or over |
| `js/engine.js` | Subbi's correction engine (`vendor/subbi/`) set to Birchwood's fairness scale: too harsh at 1.5 |
| `js/play.js` | A correction played headless by a typical player: used to time the bands and for every correction nobody plays live |
| `js/house.js` | The plan: rooms, doors, routes, who can see whom, the bench |
| `js/sim.js` | The simulation: temptation, breaches, catching, markers, your commands, the bracelets, the Night Steward, the bench, lunch, 18:00, 19:00, the Reckoning, lights out, evidence and confession by morning, leaving and moving on |
| `js/bot.js` | A Warden played by a bot: balanced, sender, dealer, smacker, lax |
| `play.html`, `js/ui/game.js`, `css/play.css` | The game: the room you're in at Subbi's scale (`js/ui/art.js`; the view 16 m wide and as tall as your study, a bigger room scrolling, a smaller one in black; outdoors one view, the house and barn under their roofs); your tablet (pages, bracelets, the bench, today, the rota, guests' files, standing), which pauses the clock; conversations at the correction speed; Subbi's scene in the room's setting; asleep or away, the clock jumps and the tablet has the summary. `?seed=`, `?off=skip\|roam`, `?adult` |
| `js/ui/art.js` | The house drawn as Subbi draws its flat: a 3/4 view, 3 cm a pixel across and upright, 5 cm into the room; the back wall upright with its doors and windows, and what hangs on it; the side and front walls a trim; furniture at its real size, built from Subbi's pixel materials, a top and a front each, sorted by depth with the figures (chairs side on but in the refectory; the WCs in the dorm bathrooms and boot room in stalls, one ajar; curtained showers; a basin counter); windows and pictures in the back wall's free stretches (never behind a wardrobe or a door); the stairs two flights turning at a half-landing in the stairwell's north-west corner, drawn as a height field, walked up into the well on the landing; outdoors, the walls, the garden gate, trees and buildings standing up (a building you're behind is seen through) |
| `map.html` | The same view with nobody in it, no clock and no tablet: the house and grounds to walk round (click or WASD, doorways' signs, the stairs) |
| `debug.html`, `js/ui/debug.js` | The top-down view, with Subbi's room sprites and, for your own corrections, Subbi's correction scene |

`vendor/subbi/` is copied unchanged from [subbi](https://github.com/asonichero/subbi) at `9e6cba8` (its engine,
pixel drawing, sprites, correction scene and stylesheet), as a stand-in until the 3D figures exist.

## Calibration (tools/calibrate.js, 600 guests)

| Band | Real play (mean / median) | Game minutes |
|---|---|---|
| Minimal | 7 s / 6.5 s | 1.1 |
| Light | 23 s / 22 s | 3.7 |
| Moderate | 39 s / 37 s | 6.3 |
| Firm | 67 s / 58 s | 10.8 |
| Severe | 170 s / 146 s | 27.5 |

Every run landed in the band it aimed for; nobody's word was called. **Clock: 10 game seconds per real second**,
so the day is about 90 real minutes.

## What the bots found (56 days × 3 seeds, per day)

| | balanced | sender | dealer | smacker | lax |
|---|---|---|---|---|---|
| Breaches | 8.4 | 8.4 | 8.1 | 53.9 | 10.6 |
| Dealt with on the spot | 1.8 | 0 | 4.9 | 0 | 0 |
| Sent to the Steward | 2.4 | 4.3 | 0 | 0 | 0 |
| Deferred at 18:00 | 0.02 | 0.1 | 0 | 0 | 0 |
| Reckoning queue | 0.03 | 0.4 | 0 | 5.2 | 4.0 |
| Undisciplined at 22:00 | 0.05 | 0.07 | 0.04 | 0.38 | 0.11 |
| Unwarranted smacks | 0 | 0 | 0 | 26 | 0 |
| Median bench wait (min) | 57 | 51 | — | 25 | 16 |
| Standing, first week → last | 38 → 81 | 39 → 77 | 40 → 82 | 22 → 23 | 32 → 77 |
| Guests who left | 0 | 0 | 0 | 120 | 0 |
| Guests who moved on | 0 | 0 | 0 | 0 | 0 |

- **W (the median wait) is 64 minutes** with balanced play over two weeks (57 over a whole season, as the house
  settles). `content.js` uses 64.
- **Smacking anyone in reach is ruinous**, as designed: resentment empties the house over and over.
- **Time doesn't bite yet.** With eight guests, the Steward's queue never overflows, almost nobody is deferred at
  18:00, and the Reckoning is nearly empty. Dealing with everything on the spot (the dealer) does best, and writing
  everything up for the evening (lax) is only a little worse. Even with every temptation multiplied by 2.5 the
  queues stay short, because habits and fear damp the misbehaviour quickly. The trade-off the design rests on (your
  time against the bench) needs more pressure: see the open questions.
- **Nobody moves on in a season**: the threshold (every habit ≥ 0.8, trust ≥ 0.7) is out of reach. Habits average
  about 0.71 by week 8.
- **The Reckoning order makes no difference yet**, for the same reason: there's rarely more than one person waiting.

## Open questions for tuning

1. **Pressure.** Which lever: more misbehaviour early in the season (above all from referred guests), slower habit
   growth, a slower Steward, or each guest owing more often at once?
2. **Moving on.** Lower the bar (every habit ≥ 0.7?), or make habits grow faster once trust is high?
3. **Immediacy.** An answer on the spot builds 1.25× the habit of one at the Reckoning. Should the gap be bigger, so
   that writing everything up costs more?

## Round 2: more pressure (TUNING in js/content.js)

What changed:

- **Referred guests come in hot.** Every new arrival's temptation (cheek included) is multiplied by
  1 + k·e^(−days/6): k = 1.5 for referred guests (×2.5 on arrival, ×1.9 by day 3, ×1.3 by day 10), and 0.3 for
  elective guests.
- **Habits grow at 0.6× the old rate**, from every source.
- **The Steward is slower:** 2.0–2.6× the Warden's time (was 1.5–2.0×). They also misjudge the band 30% of the time
  (was 20%).
- **When the answer comes matters more:** on the spot 1.6× (was 1.25×), in a suite by day 1×, at the Reckoning 0.65×
  (was 1×). (Round 12: a passing smack no longer answers anything; it works on mood only.)

28 days × 3 seeds, per day:

| | 8 guests: balanced / sender / dealer / lax | 10 guests | 12 guests |
|---|---|---|---|
| Breaches | 18.5 / 21.2 / 17.4 / 26.7 | 23.7 / 25.6 / 21.4 / 36.7 | 28.7 / 29.7 / 26.4 / 46.7 |
| Sent to the Steward (sender) | 9.9 | 11.9 | 13.9 |
| Deferred at 18:00 (sender) | 0.23 | 0.24 | 0.37 |
| Reckoning: queue → undisciplined (lax) | 7.0 → 0.5 | 8.9 → 1.4 | 10.8 → 2.5 |
| Reds on the bench (balanced) | 1.1 | 1.8 | 2.9 |
| Median wait, balanced (min) | 67 | 77 | 87 |
| Standing, week 1 → week 4 (balanced / lax) | 33 → 65 / 25 → 57 | 32 → 67 / 23 → 55 | 32 → 66 / 22 → 53 |

- **Before:** 13.6 breaches a day. Writing everything up for the evening was nearly as good as balanced play
  (67 against 71).
- **Now:** the gap is wider (57 against 65 at 8 guests, 53 against 66 at 12). Waiting for the evening costs more as
  the house grows, because the Reckoning can't fit everyone.
- **The Steward still never overflows by 18:00.** Even the bot that sends everyone gets about 0.2–0.4 deferred a day,
  because at these rates nobody sends the Steward more than about 14 a day. The 18:00 deferral rule hardly comes
  into play yet.
- **Dealing with everything on the spot is still best.** Its only cost is the time each scene takes, and the time
  isn't scarce enough to hurt it.

## How many guests

The sim costs nothing worth counting: a step takes 26 µs with 8 guests, 34 µs with 12, 39 µs with 16, and 51 µs
with 24. That's about 0.2–0.3 ms of a frame at 1× speed, so the guest count is limited by rendering and by the
player's attention, not by the sim.

## Round 3: the house grows from 8 to 12

- One arrival on each of days 8, 10, 12 and 15, alternating referred and elective, each with a friend or two among
  those already there (`INTAKE` in `js/content.js`).
- The median wait grows with the house: W = 66 min + 5 min for each guest past 8. That makes 66, 76 and 86 minutes
  at 8, 10 and 12 guests, near what balanced play measured (67, 77, 87). Patience follows it: a typical guest turns
  resentful after about 1 h 55 min at 8 guests and 2 h 30 min at 12.
- `npm run sim` grows the house by default. Pass `--fixed` for a house of 8 that never grows, or `--guests=N` for a
  fixed house of N.

Week by week, 3 seeds (breaches a day / evening queue / undisciplined / resentful on the bench / Standing):

| Week | Balanced | Writes everything up for the evening |
|---|---|---|
| 1 (8 guests) | 40.6 / 0.1 / 0.4 / 1.9 / 31 | 52.1 / 7.9 / 2.0 / 0 / 25 |
| 2 (9–10) | 31.5 / 0.0 / 0.2 / 2.0 / 43 | 42.2 / 9.6 / 1.2 / 0 / 33 |
| 3 (11–12) | 23.2 / 0.0 / 0.1 / 2.0 / 55 | 37.4 / 10.5 / 1.8 / 0 / 42 |
| 4 | 14.3 / 0.0 / 0.1 / 0.5 / 64 | 23.9 / 9.0 / 0.3 / 0 / 53 |
| 8 | 6.6 / 0.0 / 0.0 / 0.2 / 74 | 11.4 / 6.0 / 0.0 / 0 / 65 |

- **Week 1 is still the busiest.** The new arrivals keep weeks 2 and 3 busy, so the decline is gentler, but habits
  and fear settle the first eight faster than the newcomers add to it. For weeks 2–3 to peak instead, arrivals
  would have to come in hotter, or come in pairs.
- **Writing everything up for the evening** is where the 22:00 cutoff bites: an evening queue of 8–10 people
  through week 4, and up to 2 a night going to bed unanswered in the first three weeks.
- **Over a season**, growing against a fixed 8: balanced play ends at 74 against 76 on Standing, and the
  evening-only bot at 65 against 68. Breaches a day run about 50% higher.

## Round 4: a thinner start, hotter arrivals in pairs

- **6 guests at the start**, then a pair (one referred, one elective, arriving as friends, each also befriending one
  guest already there) on each of days 7, 11 and 15, making 12 by the start of week 3.
- **Arrivals after the first cohort come in hot:** temptation ×(1 + k·e^(−days/7)), with k = 5 for referred guests
  (×6 on arrival, ×3.4 by day 4, ×1.7 by day 14) and k = 1.5 for elective guests. The first cohort keeps its milder
  settling (k = 1.5 and 0.3).

Week by week, 4 seeds (breaches a day / moderate or worse / evening queue / undisciplined / resentful on the bench /
Standing):

| Week | Guests | Balanced | Writes everything up for the evening |
|---|---|---|---|
| 1 | 6–8 | 32.5 / 6.6 / 0.1 / 0.3 / 0.6 / 31 | 40.3 / 7.2 / 6.1 / 0.6 / 0.1 / 25 |
| 2 | 8–10 | 31.4 / 7.3 / 0.0 / 0.4 / 1.6 / 41 | 49.3 / 8.1 / 8.8 / 2.2 / 0 / 28 |
| 3 | 12 | **33.8 / 8.3** / 0.1 / 0.3 / 2.1 / 48 | **50.9 / 9.9 / 10.8 / 2.9** / 0 / 35 |
| 4 | 12 | 15.8 / 4.0 / 0.1 / 0.1 / 0.6 / 63 | 26.0 / 5.3 / 9.5 / 0.6 / 0 / 52 |
| 8 | 12 | 5.9 / 1.7 / 0.0 / 0.0 / 0.2 / 76 | 10.1 / 2.5 / 5.7 / 0.1 / 0 / 67 |

- **Week 3 is now the busiest** for both bots, most of all in moderate breaches. The evening-only bot peaks there
  with an evening queue of about 11 and about 3 people a night going to bed unanswered.
- Two other versions were tried: pairs on days 6, 10 and 14, at k = 3 / 1 and at k = 5 / 1.5. Both peak in week 2
  instead. Arriving a day later is what moves the peak to week 3.
- **After week 3 the house settles quickly** under balanced play: Standing goes from 48 to 63 in a week.

## Round 5: no day Steward; bracelets and a Night Steward; go and wait, or see me tonight

- **Random streams.** The starting 6 always have at least 2 of each stream; the rest, each arriving pair and each
  replacement are coin tosses.
- **No day Steward.** Every correction is yours. Three ways to answer something owed: **correct here**, **go and
  wait** (your bench, now), or **see me tonight** (the bench at 19:00, whenever they were told).
- **The evening.** At 18:00 anyone still waiting is deferred. Those owed a correction get one hour of dinner, then
  the deferred and everyone told "see me tonight" go to the bench at 19:00 and wait. Nobody is seen until the
  Reckoning at 20:00, so they come in having waited an hour, close to their best moment.
- **The Night Steward** (22:00–07:00): you sleep. They hear half of those up after lights out, answer every bracelet
  ping, and note what they find for the morning. Guests' fear of being caught at night never drops below 30%.
- **Location bracelets.** Still for 3 minutes somewhere the timetable doesn't put them (after the first 6 minutes
  of a block) pings your tablet, once until they're back. Whatever they get away with while pinged turns up the next
  morning. The pings include late arrivals: anyone still elsewhere about 9 minutes into a block.

56 days × 4 seeds, per day:

| | balanced | sender | dealer | lax |
|---|---|---|---|---|
| Breaches | 15.4 | 15.1 | 14.3 | 25.8 |
| Corrected on the spot | 2.0 | 0 | 9.3 | 0 |
| Go and wait | 6.4 | 10.1 | 0 | 0 |
| See me tonight | 0.4 | 1.0 | 4.6 | 8.0 |
| Pings (answered in time) | 4.8 (0.5) | 4.7 (0.4) | 4.5 (0.4) | 9.3 (0.3) |
| Night Steward found | 2.8 | 2.5 | 2.3 | 3.6 |
| Deferred at 18:00 | 0.32 | 0.33 | 0 | 0 |
| Reckoning queue | 0.4 | 1.1 | 0 | 8.0 |
| Undisciplined | 0.18 | 0.13 | 0.15 | 0.78 |
| Median wait (min) | 64 | 60 | 22 | 92 |
| Standing, last week | 76 | 75 | 81 | 69 |

Week by week, balanced: about 30, 25 and 28 breaches a day in weeks 1–3, then 13 in week 4 and 5 in week 8. Week 3
is still a peak, but no longer clearly the top one, because the stream mix now varies from run to run.

- **Even with nobody else correcting, time hardly bites.** The bot that sends everyone to wait still gets only 0.3
  deferred a day. At 10 game minutes per real minute, the day has room for everything.
- **Leaving it all for tonight is still the one way to fall behind:** 6–11 on the evening bench through week 4, and
  about 2–3 a night unanswered in weeks 2–3.
- **Pings are mostly late arrivals or short trips.** Only about 1 in 10 is still going on when the bot gets there.
  The rest come back in the morning through the bracelet's log.

## Round 6: a faster clock and the new layout

- **The clock:** one game minute every two real seconds (`CLOCK.rate` 30, was 10). The day is 30 real minutes, and
  a fair Severe takes about 85 game minutes instead of 27.5. Bracelet timings are set in real seconds (18 s grace,
  36 s at the start of a block), so they don't shrink with the clock.
- **The layout:** the discipline corridor and the old suites are gone. Your study is at the back of the house,
  opening off the stairwell, with two benches of two either side of its door. The library runs the full depth. The
  stairs rise along the back wall to a landing upstairs, which now has your bedroom, the Night Steward's room, a
  passage and two dorms. You sleep in your bedroom.

56 days × 4 seeds, per day (rate 10 → 30):

| | balanced | sender | dealer | lax |
|---|---|---|---|---|
| Breaches | 15.4 → 18.1 | 15.1 → 18.8 | 14.3 → 16.6 | 25.8 → 52.5 |
| Deferred at 18:00 | 0.32 → 0.43 | 0.33 → 0.56 | 0 | 0 |
| Reckoning: queue → seen | 0.4 → 0.6 | 1.1 → 1.5 | 0 | 8.0 → 9.9, of whom 4.5 seen |
| Undisciplined | 0.18 → 0.29 | 0.13 → 0.38 | 0.15 → 0.17 | 0.78 → 5.4 |
| Resentful on the bench | 0.22 → 1.1 | 0.21 → 1.2 | 0 | 0.25 → 0.08 |
| Left the Hold (season) | 0 | 0 | 0 | 0.25 → 6 |
| Pings | 4.8 → 0.5 | 4.7 → 0.6 | 4.5 → 0.5 | 9.3 → 2.4 |
| Standing, last week | 76 → 76 | 75 → 73 | 81 → 80 | 69 → 56 |

Balanced, week by week: 31.5, 33.8 and 34.9 breaches a day in weeks 1–3 (week 3 is the peak again), 16.4 in week 4
and 4.8 in week 8. About 3 a day turn resentful on the bench in weeks 2–3.

- **Time bites now.** Leaving everything for tonight fails outright: the Reckoning sees fewer than half its queue,
  over 5 a night go to bed unanswered, and 6 guests left over the season. Balanced play still copes, but people now
  turn resentful waiting.
- **Pings fell away.** Breaches last a set number of game minutes (a kitchen raid 10, out of bounds 30), but walking
  now takes three times the game time, so many breaches are over before anyone has stood still for the grace
  period. If pings should stay common, breach lengths (or the grace) want setting in real seconds too.
- **What still counts in game minutes:** breach lengths, lateness, report deadlines (plus walking time) and
  patience. The patience scale *W* wasn't re-measured: balanced play's median wait is 71 minutes against the 86 that
  *W* gives for 12 guests.

## Round 7: door-tracked bracelets, slow scenes, the Night Steward's night, bathrooms and furniture

- **The clock slows in a correction** to 10 game minutes per real minute (`CLOCK.scene`), so a fair Severe is back to
  about 27.5 game minutes (plus hearing and aftercare) while the rest of the day runs at 30.
- **The correction scene** shades the fair band on the distress bar and names it (`aim` on Subbi's `Spank.open`; a
  small change to the vendored scene, noted in `vendor/subbi/VENDOR.md`).
- **Bracelets track doors.** The app shows each guest's room, or "outside" (the barn is tracked; the other grounds
  aren't). Due = the block's start plus the walk. 15–25 minutes past due is late, logged to the minute; past 25 at a
  duty they're absent for the block. Out of place indoors after the 15-minute window pings, once. `check(id)` reads
  a guest's log: whatever's in it is owed, and lies about it never work. The bot checks logs a few minutes after
  something lands in them.
- **The Night Steward** moves about the house: locking up, looking in on anyone corrected that evening, four rounds,
  answering pings (following the bracelet), waking the house. How well they hear depends on where they are.
- **The house:** a boot room with two WCs downstairs; upstairs, a passage across the house with two dorms, a
  bathroom for each dorm, and en-suites for you and the Night Steward. Furniture in every room (drawn only; nobody
  walks round it yet).

56 days × 4 seeds, per day (round 6 → now):

| | balanced | sender | dealer | lax |
|---|---|---|---|---|
| Breaches | 18.1 → 13.0 | 18.8 → 13.5 | 16.6 → 12.7 | 52.5 → 22.9 |
| Pings | 0.5 → 5.2 | 0.6 → 3.4 | 0.5 → 3.4 | 2.4 → 9.0 |
| Night Steward found | 1.8 → 1.0 | 1.6 → 1.1 | 1.5 → 0.9 | 5.0 → 1.6 |
| Deferred at 18:00 | 0.43 → 0.32 | 0.56 → 0.32 | 0 | 0 |
| Reckoning: queue → seen | 0.6 → 0.4 | 1.5 → 1.0 | 0 | 9.9 / 4.5 → 8.2 / 6.8 |
| Undisciplined | 0.29 → 0.04 | 0.38 → 0.04 | 0.17 → 0.04 | 5.4 → 1.4 |
| Resentful on the bench | 1.1 → 0.09 | 1.2 → 0.10 | 0 | 0.08 → 0.16 |
| Left (season) | 0 | 0 | 0 | 6 → 1.25 |
| Standing, last week | 76 → 74 | 73 → 71 | 80 → 78 | 56 → 63 |

- **Slowing the clock in scenes takes most of the time pressure away again.** Each correction now costs a third of
  the game time it did. Leaving everything for tonight still fails, but less badly.
- **Pings are back,** and they now mean something: almost all are a guest indoors where they shouldn't be after
  the late window, mostly kitchen raids and wandering off a duty.
- **Fewer breaches.** The Night Steward's rounds deter, and absence now lasts the whole block, so a guest who's
  absent doesn't commit three breaches in it.

## Round 8: setting off in time

Guests plan the walk to each timed block (muster, meals, duties) about 45 minutes ahead and set off to arrive one to
three minutes early, or later by however late they mean to be. Lateness is now counted from the block's start. Past
the absent mark at a duty, they don't set off at all. While on their way to the next block, and once there early,
the bracelet doesn't count them out of place for the block that's ending.

56 days × 4 seeds, per day: balanced 12.3 breaches (2.7 found from bracelet logs, 3.4 pings), 0.05 undisciplined,
Standing 75.5 in the last week; leaving everything for tonight: 23.9 breaches, 1.0 undisciplined, 63.9.

## Round 9: planning the day, lighter punishments, aftercare, a bench of six, solid furniture

- **06:00:** you rise for the Night Steward's report in the study; the book is owed from then. The balanced bot is
  there for it every morning (reported: 1.0) and plans from it: **lines** for the smallest things, an
  **appointment** at the next slot with room (10:30, or 16:00–17:20, two to a slot), **extra chores** for a
  Moderate if the slots are full, tonight for the rest. In the moment it gives a **firm word** for a Minimal and
  **corner time** in the hall for a Light, and keeps the bench for Moderates.
- **The bench seats six** (two benches of three), by day and at the Reckoning; nobody queues standing.
- **Aftercare** follows every spanking. The bot gives corner time (outside the study) and a kind word, a firm one
  for the defiant, and holds them after a Moderate or more if their Accord allows it.
- **Furniture is solid** (a 0.5 m walking grid, A* pulled tight, about 0.6 ms a route) and used (seats, beds,
  workbenches, the garden's beds). Corrections happen at the room's place for one (`House.STATIONS`).

56 days × 4 seeds, per day (round 8 → now):

| | balanced | sender | dealer | lax |
|---|---|---|---|---|
| Breaches | 12.3 → 14.5 | 14.6 → 14.4 | 12.9 → 13.7 | 23.9 → 22.5 |
| Sent to wait | 7.7 → 2.6 | 11.9 → 9.8 | 0 | 0 |
| Punishments set (balanced) | – → 4.4 (0.01 dodged) | | | |
| Appointments (balanced) | – → 1.5 | | | |
| Deferred at 18:00 | 0.36 → 0.38 | 0.39 → 0.38 | 0 | 0 → 0.07 |
| Reckoning: queue / seen | 0.46 → 0.42 / 0.39 | 0.86 → 0.96 / 0.96 | 0 | 8.4 → 5.9 / 5.7 |
| Undisciplined | 0.05 → 0.06 | 0.04 → 0.08 | 0.04 → 0.08 | 1.0 → 2.6 |
| Standing, last week | 75.5 → 72.6 | 71.7 → 69.6 | 79 → 76.5 | 63.9 → 61.3 |

- **The bench is no longer the default.** The balanced bot sends a third as many to wait, answering most small things
  with lines, a word or corner time, and spreading the rest across the day's slots. Nothing piles up at the muster.
- **A little less habit** (standing 72.6, from 75.5): punishments build 0.8 of a spanking's habit, and slower walks
  round the furniture leave the grounds watched a little less. Worth watching as a lever (`TUNING.answer.sanction`).
- **Six at the Reckoning bites the lax:** with at most six seen, more go to bed unanswered (2.6 a night).

## Round 10: staff, the week, duty teams and appointment conversations

What changed: the house moved for the scullery and side yard; you work Monday to Thursday and Sunday from 16:00, with
the Deputy Warden (a band out 30% of the time) on Friday, Saturday and Sunday daytime; a cook and relief cook who send
anyone they catch to the next slot; sleep-in Night Stewards; a quieter Sunday; weekly duty teams at 4½ hours a day;
twelve extra chores; and appointments that open with a conversation and a decision.

56 days × 4 seeds, balanced, per day (round 9 → now):

| | balanced |
|---|---|
| Breaches | 14.5 → 14.4 |
| Sent by the cook | – → 2.4 |
| Seen by the Deputy | – → 0.95 |
| Appointments / conversations | 1.5 → 2.6 / 2.1 |
| Punishments set | 4.4 → 5.1 |
| Undisciplined | 0.06 → 0.08 |
| Fair / under / over | 8.1 / 0.17 / 0.14 |
| Standing, last week | 72.6 → 69.4 |
| Trust at the end | 0.97 |

- **Two days off cost about three points of standing.** The Deputy is less exact and the house is thinner on watch
  at the weekend; trust holds. A lever if it bites: `STAFF.deputySlip`.
- **The cook is a second pair of eyes** in the kitchen, scullery and refectory, and fills the afternoon slots.
- **Appointments mostly end in something other than a spanking** for a Light, and in a spanking for a Moderate from
  anyone defiant, which is the usual the bot plays.

## Round 11: a standing in the mid-70s

What changed: a punishment set counts as much as answering on the day (`TUNING.answer.sanction` 0.8 → 1.0); the Deputy
is a band out a tenth of the time, not three tenths (`STAFF.deputySlip` 0.3 → 0.1); the balanced Warden gives a spanking
for any Moderate (it gave a chore to the trusting and compliant); habit builds a little faster (`TUNING.habit` 0.6 → 0.65).

56 days × 4 seeds, per day (before → now, the house re-laid at 70% in between):

| | balanced | sender | dealer | smacker | lax |
|---|---|---|---|---|---|
| Breaches | 15.2 → 14.0 | 13.9 | 13.1 | 135 | 57 |
| Undisciplined | 0.08 → 0.05 | 0.16 | 0.08 | 6.3 | 5.1 |
| Fair | 8.1 → 7.7 | 9.6 | 9.1 | 6.3 | 1.0 |
| Standing, last week | 71.9 → 76 | 70.2 | 76.5 | 22.3 | 24 |
| Trust at the end | 0.98 → 0.99 | 0.96 | 0.95 | 0.29 | 0.34 |

- **Balanced play lands at 76**, the "75ish" asked for. A hundred isn't reachable: some breaches are never seen, and
  standing counts the day's breaches as well as habit; near-perfect play tops out in the high 80s.
- **Smacking everything, or letting things slide, sinks the house**: breaches climb past fifty a day and trust goes.

## Round 12: believable discipline

What changed:
- **Caught means back to work.** Whoever catches a breach sends the guest back (to their duty, out of the kitchen,
  inside the bounds). Most go at once, some drag their feet, and now and then one refuses: an order defied.
- **Correcting here:** you choose the room's chair, its table or desk, or your study. You both walk there (a reluctant
  guest lags), and the scene opens when you're both there. Onlookers stop and watch.
- **The work, seen:** guests at work are drawn at it and move along the room; idlers stand with arms folded. Rooms
  get messier through the day (`MESS`) and clear as they work. Looked over after a duty block (within four hours), a
  room shows who did their share and turns up idling, lateness or absence nobody saw (`foundOut`).
- **Tells:** before skipping, the kitchen, or going out of bounds, a guest looks about for a minute or two. Seen
  then, they think better of it (`balked`). When you walk in, those with something in mind straighten up, with a "!".
- **The hearing:** the guest gives an account (owning up, an excuse, making less of it, or a denial), true or not.
  You accept it, press them once, or check the bracelet log. This replaces the hidden lie roll.
- **A passing smack answers nothing.** It's upkeep on mood: warranted, it lowers defiance and firms the habit a
  little; unwarranted, it costs trust. What they owe stays owed. (It used to settle a minor breach, or a Minimal owed
  one, so it could quietly cancel an appointment.)

56 days × 4 seeds, per day (round 11 → now):

| | balanced | sender | dealer | smacker | lax |
|---|---|---|---|---|---|
| Breaches | 14.0 → 12.4 | 13.9 → 13.9 | 13.1 → 13.5 | 135 → 135 | 57 → 66 |
| Undisciplined | 0.05 → 0.05 | 0.16 → 0.10 | 0.08 → 0.05 | 6.3 → 7.2 | 5.1 → 4.9 |
| Fair | 7.7 → 8.2 | 9.6 → 9.8 | 9.1 → 9.4 | 6.3 → 6.3 | 1.0 → 1.0 |
| Standing, last week | 76 → 76.4 | 70.2 → 70.7 | 76.5 → 77.9 | 22.3 → 22.9 | 24 → 22.1 |
| Trust at the end | 0.99 → 0.99 | 0.96 → 0.87 | 0.95 → 0.91 | 0.29 → 0.31 | 0.34 → 0.36 |

Per day, balanced: sent back 3.4, defied 0.04, tells 3.2 (0.18 thought better of it), rooms looked over 10.3, found
out on looking over 0.5, lies caught 0.25, lies believed 0.02, fair excuses 0.44.

- **Balanced play still lands in the mid-70s**, with fewer breaches: tells and sending guests back stop a breach
  from running on.
- **Sender and dealer lose some trust.** Their bots press every account that isn't a confession, and doubting the
  truthful costs a little trust (`doubted` 2.8 and 1.4 a day).
- **Smacking alone now settles nothing**, so what's owed piles up to 22:00 (undisciplined 7.2 a day). Trust collapses
  and guests walk out.

## Round 13: talk, terms and the season

Runs now start on **day zero** (Sunday evening: six intakes at the Reckoning) and go 56 days. What changed:

- **Terms replace moving on.** Every guest is here for 4, 6 or 8 weeks (an elective 4 or 6), reviewed two weeks before
  the end (extended a fortnight, to 12 at most), and seen off on their last Sunday. Beds open only as terms end or
  someone walks out, and are filled on Sundays (9 from the first, 12 from the second; at most 4 a Sunday after). So the
  house keeps turning over, and newcomers keep the habits average down: a newcomer's habits count for less until
  they've had a fortnight, and their first week's breaches half.
- **Intake and the induction.** The bots' balanced way picks what they need (Light, Moderate or Firm by defiance), and
  every one is fair; the others mostly pick Moderate (smacker Firm, lax none).
- **Conversations cost time.** Talks, approaches (owning up, thanks, asking, telling, testing) and staff reports take
  the Warden's time at the scene rate. The bots answer by policy (`Bot.talkPick`).
- **The season's verdict** at day 56: 40% the season's mean standing, 60% its last fortnight. 64 renews, 50 renews
  with conditions, below that it's revoked.

56 days × 4 seeds, per day (round 12 → now):

| | balanced | sender | dealer | smacker | lax |
|---|---|---|---|---|---|
| Breaches | 12.4 → 14.8 | 13.9 → 17.0 | 13.5 → 16.4 | 135 → 26.2 | 66 → 86 |
| Undisciplined | 0.05 → 0.06 | 0.10 → 0.13 | 0.05 → 0.08 | 7.2 → 0.53 | 4.9 → 5.0 |
| Standing, last week | 76.4 → 66.4 | 70.7 → 64.1 | 77.9 → 64.8 | 22.9 → 28.2 | 22.1 → 19.2 |
| Trust at the end | 0.99 → 0.83 | 0.87 → 0.80 | 0.91 → 0.79 | 0.31 → 0.38 | 0.36 → 0.44 |
| Talks / approaches | — → 3.5 / 5.2 | — → 5.2 / 7.4 | — → 4.8 / 7.5 | — → 1.7 / 1.5 | — → 3.4 / 5.1 |
| Terms finished (settled), a run | — → 8.8 (7.8) | — → 9 (3) | — → 11.3 (10.3) | — → 0 | — → 11 (0) |
| Walked out, a run | 0 → 0 | 0 → 0 | 0 → 0 | 33 → 33.8 | 0.3 → 0.5 |
| Verdict (renewed/conditions/revoked of 4) | | 0/4/0 | 3/1/0 | 0/0/4 | 0/0/4 |

Balanced: verdict 3/1/0, mean score 65.

- **Standing sits in the mid-60s now, not the mid-70s,** because the house never settles into one cohort: a third of
  it is new every month. The licence thresholds are set to that (64 to renew), so balanced and dealer play mostly
  renew, sender play is renewed with conditions, and smacking or letting it all go loses the licence.
- **Sender play finishes terms unsettled** (3 of 9 settled): sending everything to the bench gets compliance without
  the trust.
- **The smacker's guests still walk out**, but now the empty beds wait for Sunday, so the house runs at 4 or so by the
  end and a smacker's standing counts the few left (28, up from 23).

## Round 14: the study in order, aftercare by case, the clock stopped

- **Changes.** Every study visit runs one sequence (design §8, *In the study, step by step*): you sit first, they come
  in, a hearing in the intake's conversation format, then the decision plays out. The daytime bench gets a hearing
  too; the bots keep their old habit there (a spanking, but for the lax). A spanking is over the knee or over the
  desk, with staging for each. Aftercare varies after an induction and after Red (an apology, then the guest's
  need: nothing, rest, or to be held). Holding is a short animation that the guest ends. A correction's time is
  fixed by the level aimed for (3/5/15/30/30 minutes). Only the talk before a correction, the scene and the
  aftercare stop the clock. Day zero's Reckoning runs late until every intake is done.
- **A bug fixed: arrivals are capped at the free beds.** A leaver still in the study at 16:00 keeps their bed, and
  Sunday's arrivals would otherwise look for one that isn't there (a crash seen in a sender run).

8 weeks × 4 seeds:

| | balanced | sender | dealer | smacker | lax |
|---|---|---|---|---|---|
| Trust at the end | 0.81 | 0.74 | 0.78 | 0.39 | 0.42 |
| Terms finished (settled), a run | 8.8 (8.3) | 7.3 (1.3) | 11.5 (9) | 0 | 11.8 (0) |
| Walked out, a run | 0 | 0 | 0 | 33.8 | 1 |
| Verdict score | 64.5 | 60.5 | 64 | 31.5 | 20.5 |
| Verdict (renewed/conditions/revoked of 4) | 3/1/0 | 0/4/0 | 3/1/0 | 0/0/4 | 0/0/4 |

- **The sender settles fewer guests** (1.3 of 7.3, down from 3 of 9). It sends everything to the bench, and every
  visit there is now a hearing. Neither the correction lengths, the hearing's time, checking the log, nor pressing
  only denials explains the drop on its own (each run 59–60), so it is spread across the new flow. Balanced and
  dealer play are about where they were.

## Round 15: the scene in landscape, and a night you end

- **Changes.** The correction scene lays out in landscape: the picture on the left, the controls beside it, in two
  columns if one would need a scroll. Played, lights out no longer puts you to bed: you're off the clock, and you end
  the day by clicking your bed. The alarm wakes you at 06:00. The Night Steward waits in the study until their shift
  ends, reports in person (or wherever you meet them), then goes to their room. The Now tab has your timetable, and each
  block pings as it starts. Guests in bed lie along it, heads on the pillow: over the covers by day, under them at night.
- **Balance.** The bot's night is unchanged, apart from the Night Steward leaving the study after the report.
  Balanced play over 56 days × 4 seeds: verdict score 65.3, verdicts 4/0/0 (was 64.5, 3/1/0).


## Round 16: appointments spaced, a daytime answer that fades, dealing with it there costs more, no passing smack

- **Changes.**
  - **Slots:** three to a slot: 10:45 and 11:45 (personal time, now one block, 10:30–12:30), 16:00, 16:40 and 17:20;
    Sunday 16:00 and 16:30.
  - **A daytime answer fades with the wait:** 1.3× the habit within the hour of the breach, falling to 0.8× by eight
    hours after (it was a flat 1.0×).
  - **Dealing with it there costs more than time:**
    - it's the hand alone away from your study, no further than Firm;
    - the 1.6× is only for a breach seen within 15 minutes of it starting, anything older counting as a daytime answer;
    - a proud guest resents an audience.
  - **The tablet shows tonight's load** as time against the Reckoning's window.
  - **The passing smack is gone,** and the smacker policy with it. In its place is **harsh**, which deals with
    everything where it happens, a band harder than owed.
  - **A fix:** a guest coming to find you re-planned their route every 30 seconds, and on the stairs that turned them
    back and forth. They now re-plan only when you've moved on, and never mid-flight.
- **Balance** (56 days × 4 seeds):

| | balanced | sender | dealer | harsh | lax |
|---|---|---|---|---|---|
| Verdict score | 67 | 60.3 | 62.5 | 64.8 | 21 |
| Verdicts | 4/0/0 | 0/4/0 | 2/2/0 | 3/1/0 | 0/0/4 |
| Settled / finished | 7.25 / 8.25 | 1.25 / 7.25 | 5.75 / 11 | 4.25 / 4.25 | 0 / 10 |
| Dealt with there, a day | 0.4 | 0 | 10.4 | 9.6 | 0 |

- **Dealing with everything there no longer matches balanced play** (62.5 against 67; it was 64 against 64.5), and
  balanced play gains: its appointments and hearings are worth more when they come soon.
- **Harsh play scores too well** (64.8). The hand's cap blunts it: a band harder than a Firm is capped back to Firm,
  so it only over-corrects the small things, and over-correcting a Minimal or a Light costs little. It settles fewer
  guests (4.25, every one who finished) but loses none. Left as a finding, not tuned.
- **Then: on time for appointments.** Guests set off to reach the bench a minute or three early, not at the time of
  the appointment. Poor punctuality makes them 4–20 minutes late, and a late arrival owes Late. Balance barely moves
  (balanced 65.8, 3/1/0; sender 60.8, 0/4/0; dealer 62.8, 3/1/0; harsh 64, 3/1/0; lax 21.3, 0/0/4).

## Round 17: nothing settled before you can answer; where corrections happen, staged

- **Catching someone, played, is a conversation.** They stop and wait for you (ten minutes, longer while you're in
  the room or heading their way), and when you reach them you send them back or open the interaction menu. Left, they
  go back of their own accord. Headless play (the bot) sends them back at once, as before.
- **Too hard:** the counsellor hears of it in the guest's next free time, and writes a while after.
- **The places** (`House.STATIONS`): you sit facing into the room, and they stand in front of you, facing you, for the
  words before it. They no longer go over in the room before the scene opens. Each place has its own spot for
  holding after. The garden and orchard benches moved out from behind the south wall's and fence's faces.
- **The scene's distress bar** didn't show its fill in the compact layout: its class name collided with a global
  `.meter` rule that set its height. Renamed.
- **Balance** (balanced, 56 days × 4 seeds): 66, verdicts 4/0/0.
