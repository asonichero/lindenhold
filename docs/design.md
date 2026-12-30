# The Reckoning Hour — design (draft 1)

A small-scale live simulation in 3D, played in third person (first person on a toggle). You are the Warden of
Linden Hold. The game is won on the house's good behaviour, not on how much correction you hand out. **For
adults only**: every resident is 18 or over, has signed an Accord of their own, and has a word ("Red") that stops
anything at once and is never held against them.

No graphics decisions here beyond the camera: setting, mechanics and loop only.

---

## 1. Setting

Linden Hold is a country house that takes adults for an eight-week season of structure: a timetable, duties,
house rules, and correction when the rules are broken. Each guest signs an **Accord** before arrival. It sets
what may be used, by whom (the Warden alone, or the Steward too), whether correction may be witnessed, and their
word.

### Why guests come: two streams

| | Elective ("by word of mouth") | Referred (diversion scheme) |
|---|---|---|
| Who | Adults who heard of the Hold from someone who'd been | Adults 18–25 facing a minor sanction (an unpaid fine, a community order, losing an apprenticeship or a course place), offered the Hold instead by a neutral officer |
| Why | Structure: guilt they want settled, habits they can't build alone, a reset | To avoid the original sanction |
| Starting stats | Higher Trust and Guilt; confess more | Higher Defiance, lower Trust, little Guilt |
| Leaving | Cheap: unfairness makes them walk | Costly (the sanction waits), so they stay longer and resentment comes out as misbehaviour instead |

**Consent rules for referred guests:** their word works exactly as anyone's and is never a breach; leaving
returns them to the original sanction and never to anything worse; they write their own Accord.

The two streams clash: referred guests sneer at the "volunteers", who either set the example or get dragged
along.

### What's at stake

The Hold's licence for the scheme is reviewed weekly by an inspector and decided at season's end on **House
Standing**. Losing it is the fail state. Electives' word of mouth (who asks to come next season) is a second
measure.

---

## 2. Cast and staff

- **6 to 12 residents**, half elective and half referred, **generated procedurally** (`js/guests.js`): name, age within their stream's range
  (never under 18), trait, starting stats, habits, pain tolerance, friendships and Accord.
- **The house starts thin and fills in pairs:** 6 guests (3 of each stream) at the start, then a pair on each of days
  7, 11 and 15 (one referred, one elective, who arrive as friends), making 12 by the start of week 3. Arrivals after
  the first cohort come in much hotter: a new referred guest's temptation starts at 6×, a new elective guest's at
  2.5×, cooling over about a fortnight. So week 3, not week 1, is the busiest. The median wait *W* (§8) grows with
  the house, by 5 minutes a guest past 8, so patience grows with it. When one moves on or leaves, a new arrival takes the
  bed, so the cast never grows.
- **The Steward.** Never wanders: always in the Steward's Suite, except at lunch. Corrects only where a
  resident's Accord names the Steward. Slower than you (about 1.5–2× per case), fair for the breach, but weaker
  at spotting lies and weaker aftercare.
- **Prefects** (from week 3, earned). Can note breaches and send someone to report. They never correct. A prefect
  who abuses this commits a breach.
- **You, the Warden.** Anything within each Accord.

About 10 agents in total. The sim ticks at 2–4 Hz in pure JS, separate from rendering. Paths are worked out once
per trip. Figures off screen don't animate.

---

## 3. The map

Compact: about 40 seconds to cross, so "where am I *not*?" is always a readable question.

- **Ground floor:** hall, refectory, kitchen, library, your study, and the **discipline corridor**: the Steward's
  Suite and the Warden's Suite facing each other, with a 4-seat bench between them. When the bench is full,
  arrivals stand facing the wall, which counts as corner time.
- **Upstairs:** two dorms of four beds.
- **Outside:** kitchen garden, workshop barn, orchard edge.
- **Unlocked later:** the boathouse, a village walk.

---

## 4. The day

| Time | Block | Notes |
|---|---|---|
| 07:00 | Muster | Overnight evidence; you post the day's focus rule |
| 08:00–12:30 | Morning blocks and free periods | Steward in the suite, working the queue |
| 12:30–13:30 | **Lunch** | Steward eats; **the bench empties and everyone waiting eats too**. Waits reset after lunch; arrival order is kept |
| 13:30–18:00 | Afternoon blocks and free periods | Steward stops at 18:00 |
| 18:00–20:00 | **Dinner** and free time | **Everyone still waiting, in either queue, is deferred to 20:00 with their wait reset** |
| 20:00–22:00 | **The Reckoning** | Your suite, your order, full hearings and aftercare |
| 22:00 | Lights out | Anyone not yet seen goes **undisciplined** (§8) |
| Night | | Dorm breaches; found as evidence at the next muster |

### How long things take

The clock runs at one rate all day, during scenes too. That rate is set so the **worst breach**, answered fairly,
takes **25–30 game minutes on average**. Fairness uses Birchwood's scale: the peak distress reached, scored against
the band the breach needs.

**Measured** on the engine (`tools/calibrate.js`: Subbi's correction engine with Birchwood's bar, 600 generated guests,
a typical player's rhythm, clothing as their Accord has it):

| Band | Peak distress | Typical breach | Real play (mean) | Time to a fair result (game min) |
|---|---|---|---|---|
| Minimal | < 0.2 | minor, first offence | 7 s | about 1, a passing smack or a word |
| Light | 0.2 – 0.55 | minor, repeated; cheek | 23 s | about 4 |
| Moderate | 0.55 – 0.9 | moderate | 39 s | about 6.5 |
| Firm | 0.9 – 1.2 | moderate, repeated; serious | 67 s | about 11 |
| Severe | 1.2 – 1.5 | serious plus a modifier (defied an order, slipped the bench, got others to join in) | 170 s | **27.5** (the anchor) |
| Too harsh | ≥ 1.5 | never | — | — |

Past the edge of resistance the engine's distress follows the pain's logarithm, so Severe takes far longer than
Firm: the curve is steeper at the top than the starting model (17.5 × distress^1.5) guessed, and Moderate and Firm
come out shorter than it did. Hearing and aftercare are added on top (2–5 minutes each, by band). The Steward takes
1.5–2 times as long.

**The clock:** a fair Severe takes about 170 s of play, so the clock runs at **10 game minutes per real minute**,
and the day from 07:00 to 22:00 is about **90 real minutes**.

**What this means for the queue:** with hearing and aftercare, the two-hour Reckoning holds about 3 Severe cases,
or about 8 Moderate ones.

**Deferral:** a reset wait doesn't cool them down. The stats that led to the breach (Defiance, low Habit, the
drive that tempted them) carry through dinner unchanged, so a deferred resident can break the rules again at
dinner.

---

## 5. Residents

**Stats:** Habit (one per rule), Defiance, Trust (in you), Resentment, Guilt, Fatigue, and drives (hunger, boredom,
company).

**Traits:** Sloucher, Restless, Overachiever (from Sanctuary), plus Ringleader, Sneak, Mouthy, Eager-to-please.

**Temptation** each tick:

```
drive × opportunity × (1 − Habit) × (1 − perceived chance of being caught)
```

The perceived chance of being caught comes from where they last saw you, the patrol patterns they've learned, and
how reliably you follow through. They misbehave where you aren't.

**Contagion:** friend groups spread both good and bad conduct. Ringleaders seed breaches.

---

## 6. Breaches and detection

| Tier | Examples |
|---|---|
| Minor | late, untidy, idling, cheek, gloating at someone else's correction |
| Moderate | skipping a block, the kitchen, out of bounds, lying |
| Serious | repeats, defying a direct order, **not reporting when sent**, slipping off the bench, getting others to join in |

You find out in the act, by evidence, by a report from a prefect, or by confession (when Guilt passes a
threshold).

When caught, a resident freezes, bluffs, runs, owns up, or plays the brat.

---

## 7. Your responses

### Passing smack

One button while walking past; about one second; you don't stop. Usable on anyone at any time.

| | Warranted (a minor breach in progress, a visible defiance marker, or within a few seconds of either) | Unwarranted |
|---|---|---|
| The resident | Defiance −, Habit + (small), clears the marker | Trust −, Resentment +, **Defiance +** |
| Onlookers | small deterrent | seen as unfair; gossip |

- **Late counts as half unwarranted.**
- **Diminishing returns** for the same breach on the same day.
- **It can't close a moderate breach.** Using it there counts as under-answering: the resident learns you can be
  got round, and so do onlookers.
- **Already resentful residents push back.** At high Resentment it can set off cheek, which shows a new marker.
- **Some want the attention.** For Mouthy residents it can be the attention they wanted.

### Correct here (a scene where you are)

About a minute of real time. The sim keeps running around you. Most Accords allow witnessed correction, so the
real cost is **your time**. Onlookers in range are deterred, and they react by trait: wince (Habit +), gloat (a
minor breach), or, if a friend of the person corrected, gain Defiance. The few who want privacy have to be walked
to a suite or sent there.

### Report to the Steward / Report to me

Almost no time for you. They may go late or not at all, depending on Trust, Defiance and fear. A report
countdown shows above them.

### Write it up

Goes in the ledger for the Reckoning. Nobody waits.

### Praise / reward

You catch someone being good. Good conduct is what progress is measured on, so this is half your toolkit.

---

## 8. Suites, the bench and the Reckoning

| | Steward's Suite | Warden's Suite |
|---|---|---|
| Hours | 08:00–18:00, except lunch | Whenever you step in by day, and the Reckoning |
| Order | Strictly by arrival | Your choice |
| Speed | 1.5–2× slower | Normal |

- **On a busy day the Steward's queue overflows.**
- **You can take over a case.** During the day you can move someone from the Steward's queue to yours. Every case
  you take by day leaves the grounds unwatched.
- **At 18:00 both queues are deferred to 20:00** (see §4) and become the Reckoning's starting queue, together with
  the ledger.

### The wait curve

Waiting runs through three bands:

- **green:** contrition building
- **amber:** contrition at its peak, the best moment to see them
- **red:** resentment building; a high-Defiance resident in red may slip away

**Patience.** Each resident has a patience *P*: how long they wait before turning red. It is set from the
**median wait** *W* (the median time a resident spends on the bench before being seen, a constant set from
balance runs, see §11; measured at **64 minutes** with balanced play):

```
P = 1.75 × W × temper
```

`temper` comes from Defiance, Trust and trait. It is 1.0 for the median resident, falls to about 0.6 for the most
defiant, and rises to about 1.5 for the most compliant. So with *W* at 64 minutes, the median resident turns red
after about 1 hour 52 minutes, near the end of the Reckoning. The most defiant turn red after about 67 minutes and
can slip away before 22:00 if left waiting. The most compliant would wait about 2 hours 48 minutes.

| Band | Share of *P* | Meaning |
|---|---|---|
| green | 0 – 0.4 | contrition building |
| amber | 0.4 – 1.0 | contrition at its peak; the best moment to see them |
| red | > 1.0 | resentment building; a high-Defiance resident may slip away (a serious breach) |

Waits reset at lunch and at 18:00 (§4), but *P* doesn't change. So at the Reckoning, the order you choose is a
real decision: the most defiant first, before they slip away, or the most sorry while they're in amber.

### 22:00: undisciplined

Anyone not yet seen at lights out goes undisciplined. By default the case is **not** carried over:

- no Habit gained for that breach
- across the house, the perceived chance of being caught falls ("you can outlast the queue")
- a resident with high Guilt is left with it unresolved, and Trust falls a little

A long Reckoning queue is the cost of a day spent sending people away instead of dealing with them where they
were.

---

## 9. The overhead markers

A glyph set of our own (not a floating diamond).

| Marker | Meaning |
|---|---|
| Mood glyph (coloured) | calm · restless · **mischievous** (temptation rising) · **defiant** (a passing smack is warranted now) · **contrite** (about to own up) |
| Breach icon | What they're doing right now |
| Speech bubble | What they mutter. Cheek is the defiance cue. |
| Report countdown | On their way to report; flashes when overdue |
| Wait ring (on the bench) | green / amber / red, with a timer |
| Owed tag | "Later", or a ledger entry |

Markers show only within line of sight and range. Urgent ones (an overdue report, an amber or red wait ring, a
breach in progress) also show as arrows at the screen edge. A density setting turns them down, and a hard mode
shows speech bubbles only.

---

## 10. Fairness and progression

**Fairness** is visible because residents talk:

- **Consistency:** the same breach gets a similar answer for everyone.
- **Proportion:** every breach has a fair band.
- **Certainty over severity:** a high catch rate deters more than harshness.
- **The Accord is respected:** anything outside it can't be chosen.

A "Red" stops everything and costs the resident nothing. It goes in your ledger as a sign you misjudged.

**House Standing** is the rolling 7-day conduct of the whole house. It feeds the inspector's weekly review and
unlocks shared privileges, new spaces (with new temptations), new intakes and prefects.

**Residents move on** when every Habit is strong and Trust is high. Moving on is the win; leaving through
resentment is the loss.

**How it goes wrong:**

- **Smacking too much:** Resentment and Defiance across the house.
- **Sending too many people away:** the Steward's queue overflows, cases are deferred, and the Reckoning runs past
  22:00 with people undisciplined.
- **Too many scenes:** the grounds go unwatched.

---

## 11. Tech and checking

- **three.js** (current version, not the vendored r128), with recast-navigation-js for the navmesh and crowd. The
  sim is pure JS and testable in Node.
- **Checking:**
  - headless Chromium/Playwright screenshots and video (WebGL2 through SwiftShader, tested)
  - headless Node runs of whole days and weeks, to tune the balance settings, set *W* (§8), and measure *T*
    against the pain model (§4)
  - a 2D top-down debug view of positions, states, temptation and line of sight to the Warden
  - Blender (bpy) for figures and turntable renders

---

## 12. Open questions

1. *W*, the median wait, as a fixed constant (the default) or a rolling median of the last week's waits? Rolling
   lets residents get used to your pace, but a slow player would then be rewarded with more patient residents.
2. Should undisciplined cases carry over to the next day? Currently they don't.
3. Do prefects send people only to the Steward, or to either suite?
4. Can a resident ask to be sent to report: Guilt acting on its own?
5. What does the Warden do at dinner: free to patrol, or seated at the head of the table (watching the
   refectory only)?
