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
what may be used, whether correction may be witnessed, that they wear a location bracelet, and their word.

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

The Hold's licence for the scheme is decided at the end of an eight-week **season** (day 56) on **House Standing**:
the season's mean counts 40%, its last fortnight 60% (a house that has come right by the end is judged on that). 64 or
more renews the licence; 50 or more renews it with conditions; under 50 it's revoked, which is the fail state. The
house runs on after the review either way. Electives' word of mouth is a second measure: the better the standing, the
more of the waiting list are electives.

---

## 2. Cast and staff

- **6 to 12 residents**, half elective and half referred, **generated procedurally** (`js/guests.js`): name, age within their stream's range
  (never under 18), trait, starting stats, habits, pain tolerance, friendships and Accord.
- **The house starts thin and fills on Sundays:** 6 guests arrive on day zero, a Sunday evening (at least 2 of each
  stream, the rest at random), 3 more on the first Sunday and 3 on the second, making 12 by the start of week 3; arrivals
  on the same evening are paired as friends. Arrivals after the first cohort come in much hotter: a new referred guest's
  temptation starts at 6×, a new elective guest's at 2.5×, cooling over about a fortnight. The median wait *W* (§8)
  grows with the house, by 5 minutes a guest past 8, so patience grows with it. After that a bed opens only when a term
  ends or someone walks out, and stays empty until the next Sunday.

### Terms, and Sunday changeover

Every guest is here for a **term**: at least 4 weeks, in fortnights. A referred guest's is set by their officer (4, 6
or 8 weeks); an elective chooses 4 or 6 at intake (the trusting and the guilty lean to 6). **Two weeks before it ends**,
at the Sunday Reckoning, there is a **review**: an elective may ask to stay another fortnight (you can agree, suggest
they finish as planned, or ask a reluctant one to stay, which a low-trust guest may refuse and resent); for a referred
guest you recommend to the officer that they're signed off on time, or kept another fortnight (resented, but they know
you mean it). Twelve weeks at most. A guest on the bench for something else when their review is called has it after.

**Sunday is changeover day.** You're back at 16:00 (after the Deputy's handover). Whoever's term ends today is called to
the bench to see you for a word before they go, and leaves by 17:00 whether you saw them or not. Newcomers arrive at
17:00 by the front door, eat cold supper with the rest, and are called to the bench at 18:00 for their **intake** at the
Reckoning (18:30), alongside anyone waiting to be disciplined: a trial by fire, proof that what they signed up for is
real. Finishing a term well (every habit coming on and trust high: mean habit 0.62 or more, trust 0.6 or more) is the
win; walking out through resentment is the loss.

### Day zero, intake and the induction

The game starts on **day zero**, a Sunday evening at the Reckoning: the first six came that afternoon, have had cold
supper, and sit on the bench outside your study. It opens on your tablet, with a **briefing**: a few in-world messages
from the Oversight Board (the Accord Scheme, the licence and its review), the Counsellor (the intakes, what to listen
for, the induction) and the Deputy Warden (the week, the staff, getting about). When you've read them (or skip), the
tablet closes and the first of them comes in and sits in the chair across your desk. You see them all, go to bed, and
the house proper begins on Monday. **Nothing counts against a newcomer until
07:00 the next morning** (their night of grace): no temptations, no cheek, no lateness, no untidy bed.

An **intake** is a conversation across your desk (`js/talk.js`, `INTAKE`):

1. **Their first words, and your tone.** Warm (trust, a little less certainty), firm (certainty) or strict (more
   certainty, less trust, and resentment from the wary).
2. **The Accord**, read back: what it allows (implements, private or witnessed, held after) and **Red**,
   which stops everything, at once, and is never held against them. Going through it properly reassures the wary.
3. **Why they're here**, in their words: an elective's reason (guilt, habits, behaviour, a reset); a referred guest's
   sanction, and how they feel about it.
4. **What they'll find hardest**: their weakest habit, if they're honest; a shrug, if not.
5. **Their term**: told (referred) or chosen (elective).
6. **Their induction**: what they need, to start.

What they say tracks their stats closely (a defiant guest sounds defiant, a trusting one sounds it, the guilty and the
evasive likewise), so you can read them before you choose. It's all kept in their file.

The **induction** is a spanking that is no punishment, for nothing done: Light, Moderate (the house's usual), Firm, or
none. It follows their Accord like any other (in your study, within their implements and clothing; Red stops it), and it
is never counted in the fairness tally. Its fit is judged against what they came in needing (Light for the compliant,
Moderate for most, Firm for the defiant): right, and they're sure from the start that the stakes are real (certainty at
least 0.75, defiance down, a little trust); too light, they'll test you (certainty 0.55, defiance up); too hard,
they're in no doubt but resent it. None saves time, but an elective who came for it is let down a little, and a defiant
referred guest starts out cocky. An intake never held (you didn't see them by lights out) costs a little trust and
means no induction.
- **Staff, and your week.** Running a house like this alone, every waking hour for eight weeks, isn't believable, so the
  house keeps a small staff (six, two of them living in besides you), bound by confidentiality, and you have a weekend.
  Only you and the Deputy ever correct anyone; the rest see, and send.

  | | Mon | Tue | Wed | Thu | Fri | Sat | Sun |
  |---|---|---|---|---|---|---|---|
  | **You** (live in) | 06:00–22:00 | 06:00–22:00 | 06:00–22:00 | 06:00–22:00 | off | off | 16:00–22:00 |
  | **Deputy Warden** (lives out) | | | | | 08:00–22:00 | 08:00–22:00 | 08:00–16:00 |
  | **Cook-housekeeper** (lives in) | 06:00–20:00 | 06:00–20:00 | 06:00–20:00 | 06:00–20:00 | | | |
  | **Relief cook** (lives out) | | | | | 06:00–20:00 | 06:00–20:00 | 06:00–20:00 |
  | **Night Steward A** (sleep-in) | night | night | night | | | | night |
  | **Night Steward B** (sleep-in) | | | | night | night | night | |

  - **The Deputy Warden** comes and goes by the iron gate in the west wall, lunches 12:30–13:30 at the top table, and
    hands over to you at 16:00 on Sunday: who's been answered, who's still owed, what's appointed. They're a little
    less exact than you (a band out now and then). **Your days off** can be **skipped** (the Deputy walks the house
    and the clock runs on to Sunday afternoon) or **roamed**: you walk the house and deal with things where they are,
    and the Deputy holds your study, so the bench, appointments and the Reckoning are theirs.
  - **The cook** (the relief cook Friday to Sunday) works 06:00–20:00 with a break 14:00–16:00. They wake the
    breakfast rota at 06:20 and the house at 06:30 (an hour later on Sunday), cook breakfast with the rota, keep the
    refectory at meals and the kitchen and scullery through the duties. Anyone they catch, they **send to see you**
    at the next slot, or tonight. Their break leaves the kitchen unwatched on weekday afternoons.
  - **The Night Steward** is a sleep-in, on from 19:00 (by the bench while you finish dinner and see the evening
    through) until the morning. They never correct. Their night:
    - **22:05, locking up** the ground floor, the scullery and the boot room's outer door included;
    - **22:30, a look in** on anyone corrected that evening: a word, a glass of water, the last of the aftercare;
    - **23:30, a round** of the passage and both dorms; then **asleep on call** in their room until **05:30**: the
      bracelet app wakes them, a few minutes slow, and they hear much less;
    - **05:30, a last round**; **06:00, the report** in your study on your working mornings (**the book**, what they
      heard or found, for you to answer). They wait in your study until their shift ends, and you can take the report
      from them if you meet them on their way there; if you miss them, the book is left on your desk. That leaves you **an hour
      to plan the day's discipline** before the muster. On your days off they take the muster and give the book to
      the Deputy at 08:00.
    - A goes off at 07:00; B, whose nights run into your days off, at 08:00.

  They hear someone up after lights out well from the same room or next door (80%), less from the same floor (35%),
  hardly from downstairs (8%). Guests feel safer with them downstairs or in their room, and less safe with them on
  their floor.
- **Location bracelets.** Every guest wears one, under their Accord. It registers them passing through a door, so
  the app shows which room they're in, live, or just "outside": the grounds aren't tracked, except the barn, which
  has a door. Straying from the kitchen garden to the orchard, or out of bounds into the woods, pings nobody.
  - **Due:** the block's start. Muster, meals and duties are timed: each guest plans the walk and sets off to
    arrive a minute or three early, or as late as they mean to be. (Free time, quiet hours and bedtime aren't timed:
    they go when the block starts, and the walk is allowed for.) Up to 15 minutes past due is allowed; **15–25 minutes is
    late**, and the bracelet logs it to the minute. If you're there to see them arrive you catch it yourself;
    otherwise it's in the log, to check in the app at any time.
  - **Past 25 minutes they're absent:** at a duty, they don't come at all, and stay away for the rest of the block.
    A guest who walks off a duty does the same.
  - **Pings:** after the 15-minute window, a guest indoors (or in the barn) somewhere the timetable doesn't put them
    pings your tablet, the Night Steward's at night, once until they're back.
  - **The log is proof.** At a hearing a guest may lie or minimise (how late, how long gone), and may get away with
    it. Anything the bracelet records (where they were, and when), checking the log settles; answered from the log, or
    the Night Steward's book, they're much less likely to try.
- **Prefects** (from week 3, earned). Can note breaches and send someone to report. They never correct. A prefect
  who abuses this commits a breach.
- **You, the Warden.** Anything within each Accord.

About 10 agents in total. The sim ticks at 2–4 Hz in pure JS, separate from rendering. Paths are worked out once
per trip. Figures off screen don't animate.

---

## 3. The map

Compact: about 40 seconds to cross, so "where am I *not*?" is always a readable question.

- **Ground floor:** along the back wall, the kitchen, the **stairwell** and **your study**, where you correct
  people. The stairs rise along the back wall: a wide first flight from the hall door, turning into a narrower
  second. These three are **10 m deep**. The study's door opens off the stairwell, centred in its wall, with
  **two benches of three** either side: **six on the bench at most**, by day and at the Reckoning. Nobody queues
  standing. The places facing the stairwell's walls are for **corner time straight after a spanking**, outside the
  study, so the next can come in at once. Below: the refectory, the hall and a long library. No door from the
  refectory to the yard: the way out is through the hall, or the boot room.
- **The scullery and laundry:** single-storey, off the kitchen's west end, with a door out to the **side yard**: the
  copper and sinks, the mangle, the drying rack, the ironing table and the linen shelves. The house stands 6 m in from
  the west wall, so the side yard runs down its west side to the yard, with the washing line. In the west wall, by the
  scullery, an **iron gate**: the day staff's way in and out (the Deputy, the relief cook), locked, so for guests it's
  just wall. The woods come up beside the library and boot room, as far as anyone strays (in the 3D view they go on,
  as scenery).
- **The boot room** at the back of the library, in from the yard: boot bench, coat hooks and the downstairs WCs
  (two, with basins), for the day and the outdoor duties.
- **Upstairs:** the landing at the head of the stairs, over the stairwell; **your bedroom** with its en-suite over
  the study; over the kitchen, the **Night Steward's room** (the two of them, on alternate nights) and the **cook's
  room**, with an en-suite each between them. A passage runs across the house, and
  off it are the **West and East dorms** (six beds each) with **a bathroom for each dorm** between them (two
  showers, two WCs, three basins and a bath, for six). Guests may use their own dorm's bathroom in quiet hours and
  at night without the bracelet pinging.
- **Furnished** throughout (`House.FURNITURE`), and **the furniture is solid**: everyone walks round it, through
  doorways only (a 0.5 m walking grid, `House.route`). **And it's used** (`House.USES`): guests sit on the benches
  at the long tables for meals, lie in their own bed at night or resting, kneel at the garden's beds or work in the
  glasshouse, tend the orchard's trees, work at the range, sink, worktop or kitchen table on kitchen duty, at the
  barn's workbench and trestles, shelve books or sit at the catalogue in the library, and sit at a reading table
  for lines or in quiet hours.
  - **Your study:** your desk, **your chair** behind it (where you work, and address a guest or the Night Steward),
    and **a chair opposite**.
  - **The top table** in the refectory: chairs on its south side for **you and the Night Steward** (and prefects,
    one day), and a chair at one end.
- **Where a spanking happens** (`House.STATIONS`), in each room, as Subbi's two positions: **across your knee**
  (you sit) and **bent over** something (the scene's "over the arm", relabelled for the room).
  - The study: the chair opposite your desk, turned out to the room; over the desk.
  - The refectory: the top table's end chair, turned out; over the top table.
  - The kitchen: the kitchen chair; over the kitchen table.
  - The library: a reading chair, turned out; over a reading table.
  - The hall: the hall chair; over the hall table.
  - The barn: the stool; over the workbench.
  - The dorms: the edge of a bed; over the dorm table.
  - **Across the knee only:** the garden's and the orchard's seating benches, the yard's, the boot room's, the
    stairwell's bench and the landing chair.
  - Anywhere else (the passage, the bathrooms, the bedrooms, the woods): the nearest room that has one.
- **Outside:** kitchen garden, workshop barn, orchard edge.
  - **The garden** is walled in stone on its west and south, the wall joining **the barn**, which is stone too, with
    a packed-earth floor. Its north side is a **picket fence with a gate**, which you can see over.
  - **The orchard** has no north wall: it's open to the yard along its length. A **high wooden fence** runs along
    its south side and the edge of the grounds by the woods.
  - **The one gate to the woods** is at the fence's north end, off the yard, **bolted from the inside** (no lock, to
    begin with).
  - Outdoors you can see across the yard, over the picket fence and into the orchard; not through stone, or the
    fence.
- **Unlocked later:** the boathouse, a village walk.

---

## 4. The day

| Time | Block | Notes |
|---|---|---|
| 06:00–07:00 | You rise | The Night Steward's report in your study; planning the day (your working days) |
| 07:00 | Muster | Beds inspected; the book if you haven't had it |
| 08:00–10:30 | Morning duties | The week's teams (below). Your bench takes those told to go and wait |
| 10:30–12:30 | Personal time | Lines and chores are served here; slots at 10:45 and 11:45 |
| 12:30–13:30 | **Lunch** | **The bench empties and everyone waiting eats too**. Waits reset after lunch; arrival order is kept |
| 13:30–15:30 | Afternoon duties | Four and a half hours of duty a day in all |
| 15:30–18:00 | Free time | Slots at 16:00, 16:40 and 17:20 |
| 18:00–19:00 | **Dinner** | **Everyone still waiting is deferred.** Anyone owed a correction gets only this hour for dinner |
| 19:00–20:00 | Dinner ends for the rest | **The deferred and everyone told "see me tonight" go to the bench at 19:00** and wait. Nobody is seen yet |
| 20:00–22:00 | **The Reckoning** | Your suite, your order, full hearings and aftercare |
| 22:00 | Lights out | Anyone not yet seen goes **undisciplined** (§8) |
| 22:00–07:00 | Night | You sleep. The Night Steward hears noise and answers bracelet pings, and notes it for the morning |

**Sunday** is quieter: a lie-in (rising 07:30), the muster at 08:00 and brunch until 09:30, one light duty until 11:00
(the kitchen team clears brunch, everyone else sees to their own dorm), free time to 17:00, cold supper 17:00–18:30
(anyone owed has the first hour, then the bench from 18:00), and an early Reckoning from 18:30. Your slots are
16:00 and 16:30, after the handover. Saturday's night runs on into Sunday's lie-in.

**The duty rota** is posted on the hall board on Sunday evening and moves everyone on a team each Monday, so all try
everything and a sloucher can't settle somewhere easy. Seven teams, filled in this order at twelve guests: kitchen (2,
with the cook), refectory (1, laying, clearing, sweeping), housework downstairs (2: hall, stairs, library, boot room),
housework upstairs (2: both bathrooms, the passage, the dorms, the landing and linen press), laundry (1: the scullery
and the washing line), garden (2) and grounds and workshop (2: orchard, yard, barn). A team with several rooms works
them in turn. Upstairs and the grounds are unwatched, so they're the places to check on.

### How long things take

The clock runs at one rate all day, during scenes too. That rate is set so the **worst breach**, answered fairly,
takes **25–30 game minutes on average**. Fairness uses Birchwood's scale: the peak distress reached, scored against
the band the breach needs.

**Measured** on the engine (`tools/calibrate.js`: Subbi's correction engine with Birchwood's bar, 600 generated guests,
a typical player's rhythm, clothing as their Accord has it):

| Band | Peak distress | Typical breach | Real play (mean) | Time to a fair result (game min) |
|---|---|---|---|---|
| Minimal | < 0.2 | minor, first offence | 7 s | about 1, a brief correction or a word |
| Light | 0.2 – 0.55 | minor, repeated; cheek | 23 s | about 4 |
| Moderate | 0.55 – 0.9 | moderate | 39 s | about 6.5 |
| Firm | 0.9 – 1.2 | moderate, repeated; serious | 67 s | about 11 |
| Severe | 1.2 – 1.5 | serious plus a modifier (defied an order, slipped the bench, got others to join in) | 170 s | **27.5** (the anchor) |
| Too harsh | ≥ 1.5 | never | — | — |

Past the edge of resistance the engine's distress follows the pain's logarithm, so Severe takes far longer than
Firm: the curve is steeper at the top than the starting model (17.5 × distress^1.5) guessed, and Moderate and Firm
come out shorter than it did. Hearing and aftercare are added on top (2–5 minutes each, by band).

**The clock:** first set at 10 game minutes per real minute, so that a fair Severe (about 170 s of play) took
27.5 game minutes. It now runs at **one game minute every two real seconds** (30 game minutes per real minute), so
the day from 07:00 to 22:00 is **30 real minutes**. **In a correction the clock slows back to 10 game minutes
per real minute**, so a fair Severe still takes about 27.5 game minutes; the scenes themselves are unchanged. The
correction scene's distress bar shades the band the breach calls for ("Fair: Firm"), per Birchwood's scale. **The
scene's controls** are in two rows under the picture, filling its width: Spank, the pace and how hard, what with,
and Soothe; then where, one clothes button (the next layer down, and once
they're bare, the next one back up) and That's enough. The distress bar is over the picture, beside their face. There's no count, no cream, and no change of position: where
it's done was chosen before it began. Walking takes the same real time as before, so in game time
it's slow: crossing the house takes about 15 game minutes.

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

**Caught means back to work.** Whoever catches them sends them back: to their duty, out of the kitchen, inside the
bounds, back to work from idling. Most go; some drag their feet; now and then one won't, and that's an order defied
(Serious) on top of what they were caught at. What they owe for it is a separate question: now, the bench, or later.
The Deputy and the cook send them back there and then. **When you catch someone, it's a conversation:** they stop
where they are and wait for you to come over (as long as you're in the room or on your way; left ten minutes, they go
back of their own accord). Beside them, they say something for themselves, and you answer: "Back where you should
be. Now." (and they go, or drag their feet, or refuse), or "And what am I going to do with you?", which opens the
interaction menu on them once they've answered. Nothing is settled on your behalf before you get there.

**Tells.** Before slipping off (skipping, the kitchen, out of bounds) a guest looks about them for a minute or two; if
anyone in charge can see them by then, they think better of it. When you walk in, those with something in mind
straighten up (a "!" over them): a hint at who to watch.

**The work is looked over.** Each room with duties gets messier by the hour, more after meals and the morning (smudges
on the floor, plates and laundry waiting on the counters), and clears as they work. Through a duty block each guest's
share is counted; walking into the room afterwards (within four hours), you look it over: who did their share, who left
it half done, and any idling, late start or absence nobody saw, which is then owed. At work they're drawn at it (hands
at the counter, on their knees at the floor, reaching to a shelf), moving on along the room now and then; idling, they
stand back from it, arms folded.

---

## 7. Your responses

### Reaching someone

Click a guest (or the cook, or the Night Steward) and they stop where they are while you walk over; the **interaction
menu** opens beside them when you get there. Standing beside someone already, press **E**. The menu is a list: click
an option or press its number; Backspace goes back from a sub-menu, and E or Esc closes it. The clock stops while
it's open. For a guest it shows what they owe, and offers: talk, correct them here…, go and wait on the bench, see me
at… (each slot with how full it is, and tonight with its load in time), punish…, praise, and their file.

### Correct here (a scene where you are)

About a minute of real time. The sim keeps running around you. **You choose where**: the room's chair (or bench, or
bed's edge), over its table or desk if it has one, or your study, in private. You both walk there, the guest slower the
more reluctant they are. **Across your knee**, you sit facing into the room (on the end of a bed in the dorms, facing
in, with them at its foot) and they stand in front of you, facing you; sat facing down the room, they stand to your
front-right, so neither hides the other. **Over the table**, you both stand beside it, facing each other. It's talked
over there (what they say, whether you explain, ask or say nothing), then the scene follows straight on; everyone
else in the room stops and watches. The aftercare is said where you both are, and **holding them** is at a clear
spot near where it happened, never back at your desk (`House.STATIONS`: w, g, hg, hw for each place). The garden's
and the orchard's benches stand where you can see them, clear of the south wall's face and the fence's. Most
Accords allow witnessed correction. What it costs:

- **Your time:** up to half an hour for a Firm or Severe, while the house carries on.
- **The hand alone:** away from your study there's no implement, and the hand goes no further than **Firm**. A Severe
  wants your study (the menu says so).
- **Less for what you didn't see begin:** there and then counts most (1.6× the habit) only for a breach you saw
  start, within 15 minutes of it beginning. One already under way when you came on it counts as a daytime answer.
- **A proud guest resents an audience:** the defiant, overachievers and ringleaders, a little more for each onlooker. Onlookers in range are deterred, and they react by trait: wince (Habit +), gloat (a
minor breach), or, if a friend of the person corrected, gain Defiance. The few who want privacy have to be walked
to a suite or sent there.

### Other consequences (`SANCTIONS`)

Not everything needs a spanking, and not everything needs your time. These answer **up to a Moderate** (anything Firm
or worse wants the bench), and build a little less habit than a spanking (0.8 of it):

- **A firm word:** there and then, a minute. Fair for a Minimal.
- **Corner time:** now, **in a corner of the hall**, 10 minutes for a Minimal, 20 for a Light.
- **Lines:** 100 or 200 at a reading table in the library, in **their next free time** (personal time at 10:30, or
  free time at 15:30), 30 or 60 minutes. Fair for a Minimal or a Light.
- **Extra chores** (`CHORES`), in their free time, 30 or 60 minutes. Fair for a Light or a Moderate: a light one for a
  Light (washing up after supper, polishing everyone's boots, cleaning the windows, sweeping the yard, weeding the
  paths, raking the orchard, sorting the linen press), a hard one for a Moderate (scrubbing the kitchen floor or a
  bathroom, polishing the hall floor, beating the rugs, chopping and stacking logs). Those out of sight (a bathroom,
  the barn, the linen press) are easier to dodge.
- **Early to bed:** in bed at 20:30. Fair for a Light.

What they owe goes to it, and it's judged when it's done. They may not go: the bracelet expects them there, pings
if they're elsewhere, and once it's over it logs **Dodged a punishment** (a Moderate), and what they owed is owed
again. Other ideas for later: loss of a privilege (free time spent in the library), a letter of apology, an
early-morning duty, gated (confined to the house), a report to their sponsor.

### See me at…

An appointment: to the bench at a time today, **three to a slot** (**10:45 and 11:45**, personal time; **16:00, 16:40
and 17:20**, free time; on Sunday **16:00 and 16:30**), or tonight. The slots are spaced so that one slow correction
doesn't push the next slot late. **The sooner the better:** a daytime answer builds 1.3× the habit within the hour of
the breach, falling to 0.8× by eight hours after (the Reckoning, 0.65×). **Tonight's load** shows on the tablet and in
the menu as time (the hearing, the correction and getting up after, by the band each owes) against what's left of the
Reckoning, so you can see the squeeze while there's still a slot to book. **They aim to be on time:** a guest sets off
in time to reach the bench a minute or three early, walking from wherever they are. A poor habit of punctuality
(the same chance as for any timed block) makes them 4–20 minutes late, and arriving more than two minutes late is
seen and owed as **Late**, unless something else held them up (a punishment, a talk). Not turning up at all is
**Didn't report**, as before. With the 06:00 report this is how a day is planned, rather
than everyone sent to the bench at the muster. The cook makes appointments too, for anyone they catch.

**An appointment begins with a conversation.** They stand at your desk; you go over what they did and hear them out
(a few minutes, longer for something bigger), and someone carrying something you didn't see may own up to it.

**What they say for themselves** is one of: owning up; an excuse (true or not); making less of it (true or not); or a
denial (always a lie, and only of what nobody in charge saw). The less honest their habit, the less guilty and the more
defiant they are, the likelier a lie. You can **accept** it (a true excuse takes a band off, fairly; a lie believed takes
one off, or, a denial, the whole thing, and they know it); **press** them, once (a lie may crack: owned, and a band more
for it; the truth stands, and being doubted costs a little trust); or **check the bracelet log**, for what it records,
which settles it either way at no cost. Not questioned, an account is taken as said.

Then you **decide**: a spanking, or a firm word, corner time, lines, extra chores or early to bed. Left three minutes
without a decision, the house's usual: a firm word for a Minimal, corner time or lines for a Light, extra chores for
a Moderate from someone taking it to heart (else a spanking), and a spanking for anything Firm or worse.

### Go and wait

To your bench now, if there's a seat (six). Almost no time for you, but you'll have to come back to the suite to see them before 18:00,
and every case you take by day leaves the grounds unwatched. They may go late or not at all, depending on Trust,
Defiance and fear. A report countdown shows above them. Told between 18:00 and 19:00, it's the same as "see me
tonight".

### See me tonight

**Six at most** (the bench's seats, with anyone deferred at 18:00). They go to the bench at **19:00**, whenever they were told, after only an hour of dinner, and wait there for the
Reckoning at 20:00. So by the time it opens they've waited an hour, near their best moment (§8). Told after
19:00, it means now.

### Talk

**Talk to anyone.** Walk up to a guest and choose Talk. What there is to talk about depends on how things stand: how
they're getting on; what they owe (if they do); how they are after a correction (for a few hours after); whether there's
anything they want to tell you (the guilty and trusting may own up to what you didn't see; the defiant won't); a friend;
the rule they find hardest; why they're really here. Your reply nudges them: encouragement and listening build trust,
pushing builds certainty (and, in the defiant, resentment). A talk is worth most the first time in a day.

**They come to find you**, when you're about in free time: to own up (the guilty; thank them and it's a band less), to
thank you after a fair correction, to ask for something (a letter home, an early night, out past the wall: grant a
fair request and trust grows; grant an unfair one and certainty falls), to tell on someone (look into it, and what they
did comes to light, or tell them to mind their own conduct), or, a new referred guest, to test you ("is the bench thing
real?"). One at a time, each at most every few hours; they walk up to you and the talk begins.

**The staff talk too.** The Night Steward's 06:00 report is a conversation: last night's book, and who they'd keep an eye
on (ask them to, and they'll hear that guest more readily tonight). The cook, clicked, tells you who's been in the larder
and who works hard (ask them to keep an eye on someone, and that guest keeps out of the larder for a day). The Deputy's
handover at 16:00 on Sunday: how many caught, who gave them the most trouble, who still owes.

### Words around a correction

Played live, when you both reach the place: they say something (by how they are), and you **explain** it (certainty; a
little trust from any but the defiant), **ask them why** (guilt; trust, or the defiant's resentment), or **say nothing**.
In the scene, they react as the implement changes. Then aftercare.

### After a spanking (`AFTER`)

Aftercare is a conversation: they say how they are (by how it went: fair, too light, too hard, or their word), and what
you say is the aftercare. Any of: **corner time** (outside the study, facing the stairwell's walls, or the nearest corner of the room it
happened in: 10 minutes, and it doesn't take your time, so you can see the next), **a kind word** (trust, less
resentment), **a firm word** (the lesson, less defiance), and **held after**, if their Accord allows it (trust, the
most resentment eased, guilt let go: 4 minutes). No aftercare at all costs a little trust and adds resentment.

### Praise / reward

You catch someone being good. Good conduct is what progress is measured on, so this is half your toolkit.

---

## 8. Suites, the bench and the Reckoning

One suite, yours, with the bench outside. You see people whenever you step in by day, in your order, and at the
Reckoning. Not over dinner (18:00–20:00): you eat too.

- **At 18:00 the bench is deferred** (see §4). They eat for an hour and come back at 19:00 with their wait started
  afresh, along with everyone told "see me tonight". At 20:00 anyone else still owing is called in at the back.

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

### In the study, step by step

The same sequence for an intake, an appointment, the Reckoning and the daytime bench:

1. **You sit first.** You choose who to see; you take your chair behind the desk; they come in from the door and sit
   opposite. Their walk from the bench isn't counted: they come in the moment they're seen.
2. **The conversation.** An intake runs as before. Otherwise, the hearing: you name what they did; they say something
   for themselves; you take their word, press them, or check the bracelet's log; then you choose what it's to be.
   That can be a spanking, a firm word, corner time now, lines now, extra chores, or early bed (early bed only
   before 20:30). The note over the choices gives the band it needs and the house's usual.
3. **What you chose plays out.** Corner time or lines: they leave to do them, and you stay seated. Chores or early
   bed: they leave and go back to their day. A spanking: over your knee or over the desk (an induction is always
   over the knee). You both stand. Either they come round to the near side of the desk and bend over it, facing
   away, or you walk round behind the desk and sit in the chair they left. After a beat in position, the scene
   opens.
4. **After it** you're back in your chair, with them standing in front of the desk, for the aftercare.
   - **Their choices.** The kind word and the firm word (by day, "from now on", not "tomorrow"); "Come here. (Hold
     them)", if their Accord allows it; ten minutes in the corner, in the stairwell; or nothing.
   - **After an induction** the words change: "You took that well…" and "Now you know what the rules here mean."
     Corner time is still offered, for a guest who was defiant at intake.
   - **After Red** you have no choice. You apologise sincerely and ask what they need, and they say:
     - nothing (an angry guest), and they go;
     - rest: in bed early after the Reckoning or an induction; by day, they miss the rest of the current duty and
       get up for the next meal;
     - to be held: only if their Accord allows it and they're upset rather than angry.
   - **Held:** you stand, go to them and hold them until they let go; they thank you and leave.
5. **The clock stops** for the conversation before it, the scene and the aftercare. The scene's time is added when it
   ends, set by the level you aimed for (Red doesn't shorten it): Minimal 3 minutes, Light 5, Moderate 15, Firm or
   Severe 30.
6. **Who next.** When they've gone and someone's still on the bench, you think who's next: the next in the order
   they were told to report (or were booked), or the tablet first (it opens on Now). When the last has gone: that's
   everyone seen. If someone slipped off the bench meanwhile, their ping comes first.

On day zero the Reckoning runs past lights out until every guest has had their intake.

### Pings and messages

A bracelet ping, or a new message, stops the clock and comes up by itself, once nothing else is on screen:

- **A ping, or a short note from the staff:** shown in full. Mark it as read, or open the tablet (on Guests for a
  ping, on Now for a note).
- **A long message** (the counsellor, the Oversight Board, a handover you weren't there for): its subject only, with
  one choice, to read it on the tablet.
- **More than three at once** (after a long correction, say): a single notice for all of them.

Opening the tablet clears whatever is queued; it's all there.

**Your timetable** is on the Now tab: the 06:00 alarm, each block of the day (the one on now marked, and how many
appointments are booked in each), off the clock at lights out, and tomorrow's alarm or day off. It pings as each block
starts while you're on duty, naming the first appointment booked in the block after.

### The night

At 22:00 a ping tells you you're off the clock and suggests you get some rest. Nothing moves you: the Night Steward has
the house (bracelet pings go to them), and you walk to your bedroom yourself. A click on your bed ends the day. The
screen fades through black, the night passes, and your alarm wakes you at 06:00 on a working morning. The night's report
comes from the Night Steward in person, not as a message. Guests resting by day lie on top of their covers; down for the
night, they're under them.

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
| Mood glyph (coloured) | calm · restless · **mischievous** (temptation rising) · **defiant** (cheek, just now) · **contrite** (about to own up) |
| "!" | They've just seen you come in and straightened up: something was on their mind |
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

**Residents finish their terms** (§2); finishing settled (every habit coming on, trust high) is the win; leaving
through resentment is the loss. Standing counts what the house has done with them: a newcomer's habits count for less
until they've had a fortnight (from 15% to full), and their first week's breaches count half.

**How it goes wrong:**

- **Too hard:** corrections harder than owed build Resentment and cost trust across the house.
- **Sending too many people away, or leaving it all for tonight:** the bench overflows, cases are deferred, and the
  Reckoning runs past 22:00 with people undisciplined.
- **Too many scenes:** the grounds go unwatched.

---

## 11. Tech and checking

- **three.js** (current version, not the vendored r128), with recast-navigation-js for the navmesh and crowd. The
  sim is pure JS and testable in Node.
- **Conversations** (`js/talk.js`: what's said; `js/sim.js`: what it does). A conversation is a run of nodes, each what's
  said and then your choices (or, the last, just what's said); played, it waits for you (Subbi's `Dialogue`); headless,
  the controller answers (`Bot.talkPick`), or the first choice after four minutes. You're busy meanwhile, and the clock
  runs at the scene rate. **Overheard**: guests talk to each other within earshot (the same room, or the next one
  through the doorway), as bubbles; out of your sight they say what they think, and a plan overheard is noted.
- **The tablet** (T; the clock stops while it's open) has four tabs. **Now**: a line of the state of things (the
  bench, tonight's list, the next appointment, standing and its trend, days to the review), then *needs you* (a
  bracelet ping, whoever's on the bench with how long they've waited, who's on their way, a punishment dodged, anyone
  who owes with nothing set) beside *later today* (appointments, punishments, tonight's list, the evening's times,
  Sunday's changeover, terms ending). **Guests**: one table, a row each (where, a ping, their team, what's next for
  them, weeks left), those who need something first; a name opens their file. **Messages** (M): from the staff (the
  Deputy Warden, the cook, the Night Steward), the Counsellor (newcomers and leavers, a guest close to walking out, a
  correction they felt was too hard: they have no phones, so they go to the Counsellor in person in their next free
  time, and the message comes a quarter to three-quarters of an hour after that starts) and the Oversight Board (each Monday, the week's standing against the licence;
  the verdict). Bracelet pings aren't messages: they're on Now while they last. **House**: standing over the last
  fortnight, the review, terms finished, today's figures, the week's teams and the day's timetable. Saves are at its
  foot.
- **Saves.** The whole house is plain JSON (the sim's state), so a save is that, with your tablet's messages, in the
  browser's storage (about 300 KB after eight weeks). It saves itself every minute of play and when you leave the page,
  never mid-scene; three slots of your own besides, on the tablet; the gate offers to continue. Loading ties back
  together the breach records several lists share (`Sim.revive`); a test checks a loaded house runs on exactly as the
  one it was saved from.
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
3. Do prefects only tell people to go and wait, or also to see you tonight?
4. Can a resident ask to be sent to report: Guilt acting on its own?
5. What does the Warden do at dinner: free to patrol, or seated at the head of the table (watching the
   refectory only)?
