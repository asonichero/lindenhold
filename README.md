# Linden Hold

*The Reckoning Hour* (working title): a small-scale live simulation in 3D, played in third person with first
person on a toggle. You are the Warden of Linden Hold, a country house that takes adults for an eight-week season
of structure. Eight residents roam the house and grounds, and they break its rules where you aren't looking. You
answer them with a passing smack, a correction on the spot, or by sending them to report to the Steward's Suite or
your own, to wait their turn before the evening's Reckoning. The game is won on the house's good behaviour, not on
how much correction is handed out.

**For adults only.** Every resident is 18 or over, came of their own accord under a signed Accord, and has a word
that stops anything at once and is never held against them.

The design is in [`docs/design.md`](docs/design.md).

## The headless sim

What's built so far is the game without its 3D: guests made procedurally, the timetable, temptation, the passing
smack, corrections on the spot, the two suites and the bench, the Steward, the Reckoning and lights out, with a bot
that can play the Warden and a top-down debug view. Corrections run on Subbi's engine, set to Birchwood's fairness
scale; Subbi's sprites stand in for figures. What it runs and what it found are in [`docs/sim.md`](docs/sim.md).

```bash
npm test
```

```bash
npm run sim -- 28 3 all
```

```bash
npm run serve    # then open http://localhost:8126/debug.html
```
