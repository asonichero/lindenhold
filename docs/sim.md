# The headless sim: what it runs, and what it found

The sim is the game without its 3D: the house as a plan, the guests on the timetable, the Steward, the bench, the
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
| `js/sim.js` | The simulation: temptation, breaches, catching, markers, your commands, the Steward, the bench, lunch, 18:00, the Reckoning, lights out, evidence and confession by morning, leaving and moving on |
| `js/bot.js` | A Warden played by a bot: balanced, sender, dealer, smacker, lax |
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
