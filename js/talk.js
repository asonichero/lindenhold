// Linden Hold: what people say. The lines of every conversation (js/sim.js runs them: intake, a talk, someone coming to find you, a review,
// leaving, before and after a correction, the staff) and of what you overhear between guests. Pure content: picked by who's speaking
// (their stream, their trait, and how they are: TIER), filled with names. At intake what they say tracks their stats closely (a defiant
// guest sounds defiant, a guilty one sounds it), so you can read them before you decide their induction.
//
//   Talk.tier(g) → 'defiant' | 'contrite' | 'warm' | 'wary' · Talk.say(table, g, r, fills) → a line · Talk.fill(text, fills)
//   Talk.origin(g) → what brought them (a referred guest's sanction, an elective's word of mouth): fixed by their id, no draw on the rng
(function (root) {
'use strict';

const fill = (t, f = {}) => String(t).replace(/\{(\w+)\}/g, (m, k) => f[k] != null ? f[k] : m);
const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const by = (g, list, salt = '') => list[hash(g.id + salt) % list.length];
const lv = (x, a, b) => x < a ? 'lo' : x < b ? 'mid' : 'hi';
// How they are, for what they say: the defiant, the contrite (guilt up), the warm (trusting), and the wary (none of those).
function tier(g) {
  const s = g.stats;
  if (s.defiance >= 0.55 || s.resentment >= 0.45) return 'defiant';
  if (s.guilt >= 0.6) return 'contrite';
  if (s.trust >= 0.6) return 'warm';
  return 'wary';
}
// A line from a table: by tier (or 'any'), with the trait's own lines mixed in where there are some.
function say(table, g, r, f) {
  if (!table) return '';
  if (Array.isArray(table)) return fill(r.pick(table), f);
  const t = tier(g), own = table[g.trait] || [], tl = table[t] || table.any || table.wary || [];
  const pool = own.length && r.chance(0.4) ? own : tl.length ? tl : own;
  return fill(r.pick(pool.length ? pool : ['…']), f);
}
// What brought them: a referred guest's sanction (offered the Hold instead by a neutral officer); an elective's word of mouth.
const SANCTION = ['an unpaid fine', 'a community order', 'losing my apprenticeship', 'losing my place on the course', 'a suspended sentence on a driving charge', 'losing my job at the yard'];
const WORD = ['a friend who came last year', 'my sister, who did a season', 'someone at work', 'an old flatmate', 'a cousin who swears by it', 'a friend of a friend'];
const origin = g => g.stream === 'referred' ? by(g, SANCTION, 's') : by(g, WORD, 'w');

const RULE_SAY = {
  punctual: 'being on time', diligent: 'keeping at a job', tidy: 'keeping my things straight', bounds: 'staying where I\'m meant to be',
  kitchen: 'keeping out of the kitchen', manners: 'holding my tongue', honest: 'telling the truth when it\'s easier not to', quiet: 'keeping quiet at night',
  report: 'going when I\'m sent',
};

// ── Intake (the evening they arrive: in your study, across your desk) ──
const INTAKE = {
  // The first thing they say, sitting down: their stream, and how defiant (lo / mid / hi).
  open: {
    referred: {
      lo: ['I know why I\'m here. I\'d rather this than the alternative.', 'Thank you for having me. I mean that. Mostly.', 'I\'ve read everything they sent. I\'m ready, I think.'],
      mid: ['So this is it, then.', 'Right. Where do I sign? Oh, I already did.', 'It\'s smaller than it looked in the pictures.'],
      hi: ['Let\'s get this over with.', 'I\'m only here because the alternative\'s worse. Just so you know.', 'You can skip the speech. I know how this goes.'],
    },
    elective: {
      lo: ['I\'ve wanted to do this for a long time. I\'m glad I\'m finally here.', 'I\'m nervous. Good nervous, I think.', 'Hello. Sorry. I\'ve rehearsed this and I\'ve forgotten all of it.'],
      mid: ['I\'m here. That\'s the hard part done, isn\'t it?', 'It\'s strange, actually being here.', 'I heard a lot about this place. Let\'s see.'],
      hi: ['I\'ll be honest, I\'m half wondering what I\'ve signed up for.', 'I chose this. I don\'t have to like every bit of it.', 'People say it works. I\'m here to find out.'],
    },
  },
  // Your tone, and how they take it.
  tone: {
    warm: { you: 'Welcome to Linden Hold. Sit down; you\'re not in trouble tonight.', defiant: ['Not tonight. Right.', 'Generous of you.'], contrite: ['Thank you. That helps, honestly.'], warm: ['Thank you. That\'s kind.', 'Okay. Okay, good.'], wary: ['Thanks. I think.', 'We\'ll see about that.'] },
    firm: { you: 'Sit. We\'ve a few things to go through, and then you\'ll know where you stand.', defiant: ['Fine.', 'Go on, then.'], contrite: ['Yes. Of course.'], warm: ['Yes. I\'d like that.'], wary: ['Okay.', 'Right. Yes.'] },
    strict: { you: 'Stand up straight. You\'ll call me Warden, and you\'ll listen.', defiant: ['…Warden.', 'Yes, Warden. Whatever you say.'], contrite: ['Yes, Warden. Sorry.'], warm: ['Yes, Warden.'], wary: ['Yes. Warden. Sorry.', 'Okay. Warden.'] },
  },
  // Going over the Accord: what they've agreed to, and Red. By trust, and defiance.
  accord: {
    you: 'Your Accord. You wrote it; let\'s go over it together. {limits} And your word is Red: say it and everything stops, at once, and it\'s never held against you.',
    lo: ['And if I say it, it really stops? Every time?', 'Red. Right. And nobody gets funny about it after?', 'I\'ll believe that when I see it.'],
    mid: ['Red. Got it.', 'Okay. That\'s what I wrote. That\'s still right.', 'Yes. I read it twice before I signed.'],
    hi: ['I know. That\'s why I trust this place.', 'Thank you for going through it. It matters.', 'Red. I hope I don\'t need it, but I\'m glad it\'s there.'],
    dhi: ['Red. Yeah. I can read.', 'You don\'t need to spell it out.'],
  },
  // Why they're here, in their own words: elective by reason, referred by how defiant.
  why: {
    elective: {
      guilt: ['There\'s things I\'ve done that I keep carrying. I want them settled, properly, not just forgotten.', 'I let people down. I want to pay for it and be done.'],
      habits: ['I can\'t make myself do the things I mean to. I need someone else to hold the line for a bit.', 'Every January I make promises. I\'d like to keep one.'],
      behaviour: ['I\'ve got a temper, and a mouth to go with it. It\'s costing me.', 'I\'m not good at being told. I\'d like to get better at it.'],
      release: ['Honestly? I need a reset. Everything\'s been too much, too long.', 'I want a few weeks where someone else decides and I just… do.'],
    },
    referred: {
      lo: ['{origin} I messed up, and this is the better way through it.', '{origin} I\'d rather earn it back here.'],
      mid: ['{origin} The officer said this was the sensible choice. So.', '{origin} Seemed better than the other thing.'],
      hi: ['{origin} Not my idea of a good time, but here I am.', '{origin} Honestly, it was this or something worse, and I\'m still deciding which.'],
    },
  },
  // What they'll find hardest: their weakest habit, in their words (honest ones own it; the evasive brush it off).
  hardest: {
    honest: ['Probably {rule}. I\'m bad at that.', '{Rule}, if I\'m honest. It\'s always been {rule}.'],
    evasive: ['I\'ll be fine. I\'m easy.', 'Nothing much. I\'m not a problem guest.', 'Couldn\'t say. We\'ll find out, won\'t we?'],
  },
  // Their term: a referred guest is told it (the officer set it); an elective chooses.
  term: {
    told: { lo: ['{weeks} weeks. Okay. I can do {weeks} weeks.'], mid: ['{weeks} weeks. Right.', '{weeks}. That\'s what they said.'], hi: ['{weeks} weeks. Great.', '{weeks}. I\'ll be counting.'] },
    four: ['Four, to start with. I\'d like to see how it goes.', 'Four weeks. That feels like enough to start.'],
    six: ['Six. If I\'m doing this, I want to do it properly.', 'Six weeks. I don\'t want to be rushing out the door.'],
  },
  // You tell them what's next: their induction, or not.
  induct: {
    you: { 1: 'Before you go up: an induction, so you know what this is. Nothing hard. Light.', 2: 'Before you go up: an induction, so you know what this is, and what waits for anyone who breaks the rules. A proper one.', 3: 'Before you go up: an induction, and a firm one. I want you in no doubt.', 0: 'That\'s all for tonight. Supper\'s done, so it\'s the common room and bed. The day starts at seven.' },
    defiant: ['Tonight? I\'ve not done anything yet.', 'Course it is.', 'Right. Proof it\'s real. Got it.'],
    contrite: ['I understand. I think I\'d rather know.', 'Yes. Okay.'],
    warm: ['I thought there might be. Okay.', 'Yes. Thank you for telling me straight.'],
    wary: ['Oh. Right. Now?', 'I… okay.'],
    none: { defiant: ['That\'s it? Easier than I thought.', 'Right. Night, then.'], any: ['Okay. Thank you.', 'Goodnight, Warden.'] },
  },
};

// ── A talk (you go up to someone): what about, what they say, and how it ends ──
const CHAT = {
  subjects: { how: 'How are you getting on?', owed: 'About earlier.', after: 'How are you, after earlier?', anything: 'Is there anything you want to tell me?', friend: 'How are you getting on with {friend}?', rule: 'How are you finding {ruleShort}?', why: 'Tell me why you\'re really here.', bye: 'Never mind. Carry on.' },
  how: {
    defiant: ['Living the dream.', 'Fine. Is that all?', 'Counting the days.', 'How do you think?'],
    contrite: ['Trying. Not always managing.', 'Better than I deserve, maybe.'],
    warm: ['Good, actually. It suits me, the routine.', 'Better than I expected. Thank you for asking.', 'Tired, but the good kind.'],
    wary: ['Okay. I think.', 'Still finding my feet.', 'It\'s a lot. I\'m managing.'],
    sloucher: ['Bit tired. It\'s all very early, isn\'t it?'], restless: ['I could do with more time outside, honestly.'], mouthy: ['Never better. Ask me again tomorrow.'], eager: ['Really well! I think. Am I doing well?'], overachiever: ['Fine. I\'d like more to do, if I\'m honest.'],
  },
  owed: {
    defiant: ['It wasn\'t a big deal.', 'Here we go.', 'Everyone does it. I\'m just the one you saw.'],
    contrite: ['I know. I\'m sorry. I knew it as I was doing it.', 'I was hoping you\'d forgotten. You haven\'t.'],
    warm: ['I know. I\'ll take what\'s coming.', 'Yeah. That was stupid of me.'],
    wary: ['Am I in more trouble?', 'I didn\'t think you\'d seen.'],
  },
  after: {
    defiant: ['Sore. Happy?', 'I\'ll live.', 'Don\'t expect a thank-you note.'],
    contrite: ['Better. Lighter, somehow.', 'I needed it. I hate that I needed it.'],
    warm: ['Okay. It was fair. Thank you for after.', 'Still sore. But it\'s done, isn\'t it?'],
    wary: ['Still sitting carefully.', 'Okay. I think. It was a lot.'],
  },
  anythingYes: ['There is something. I didn\'t want to say. I {what}.', 'Since you ask. I {what}. Sorry.'],
  anythingNo: { defiant: ['Like what?', 'No. Should there be?'], any: ['No. Nothing.', 'I don\'t think so.', 'Not really. Just tired.'] },
  friend: {
    close: ['{friend}\'s alright. Keeps me sane in here.', 'We look out for each other.'],
    lead: ['{friend} has ideas. Not all of them good ones.', '{friend}\'s fun. Gets me in trouble, a bit.'],
    cool: ['We get on. Mostly.', 'Fine. We don\'t talk much.'],
  },
  rule: {
    good: ['Easier than I thought. I\'ve got the hang of it.', 'Fine now. It\'s just habit, isn\'t it?'],
    bad: ['Badly, if I\'m honest.', 'It\'s the one I keep slipping on.', 'Don\'t ask.'],
  },
  why: {
    referred: { defiant: ['Because the alternative was worse. That\'s it.'], any: ['To keep my place. And… maybe because I needed it.', 'Because I\'d run out of other chances.'] },
    elective: { any: ['Because I couldn\'t do it on my own.', 'Because I wanted someone to care whether I did.', 'Because it\'s the first time in years I\'ve felt settled.'] },
  },
  // Your reply, and what it does.
  replies: {
    how: [{ k: 'encourage', label: 'Good. Keep it up.' }, { k: 'push', label: 'I\'ll want better than "fine".' }, { k: 'listen', label: 'Go on. I\'m listening.' }],
    owed: [{ k: 'later', label: 'We\'ll deal with it properly. Not now.' }, { k: 'why', label: 'Why, though?' }, { k: 'warn', label: 'It doesn\'t happen again.' }],
    after: [{ k: 'kind', label: 'It\'s done now. You\'re forgiven.' }, { k: 'firm', label: 'Then remember it.' }],
    friend: [{ k: 'noted', label: 'Good. Look after each other.' }, { k: 'careful', label: 'Choose your company carefully.' }],
    rule: [{ k: 'encourage', label: 'You\'ll get there.' }, { k: 'warn', label: 'I\'ll be watching that.' }],
    why: [{ k: 'thanks', label: 'Thank you for telling me.' }, { k: 'push', label: 'And what do you want out of it?' }],
    anything: [{ k: 'thanks', label: 'Thank you for telling me.' }],
  },
  close: {
    defiant: ['Can I go?', 'Right.', 'Whatever you say.'],
    contrite: ['Thank you. Really.', 'I\'ll try.'],
    warm: ['Thanks, Warden.', 'I will. Thank you.'],
    wary: ['Okay.', 'Yes, Warden.'],
  },
};

// ── Someone comes to find you ──
// Caught where they shouldn't be, or idle at their work: they stop, and wait for you to come over; what they say for themselves, by what
// it is and how they are; you send them back, or think what to do with them (the interaction menu).
const CAUGHT = {
  open: {
    skipping: { defiant: ['What? I\'m allowed a breather.', 'I was going back. Eventually.'], contrite: ['I know. I know, I should be at it.', 'Sorry. I just needed a minute away.'], any: ['I was on my way back.', 'I lost track of the time.'] },
    kitchen: { defiant: ['I was hungry. It\'s food. Sue me.', 'Nobody was using it.'], contrite: ['I only wanted a biscuit. I know.', 'Sorry. I know I\'m not meant to be in here.'], any: ['I was just getting some water.', 'I thought it was open.'] },
    bounds: { defiant: ['It\'s a wall. I wasn\'t going anywhere.', 'I fancied a walk. Is that a crime?'], contrite: ['I know. I\'m sorry. I just wanted some air.', 'I didn\'t mean to go so far.'], any: ['I didn\'t realise I was past the line.', 'I was only looking.'] },
    idling: { defiant: ['I\'m pacing myself.', 'It\'s not going anywhere.'], contrite: ['Sorry. Getting back to it.', 'I know, I drifted off.'], any: ['Just catching my breath.', 'I was about to start again.'] },
  },
  replies: [{ k: 'back', label: 'Back where you should be. Now.' }, { k: 'think', label: 'And what am I going to do with you?' }],
  back: { go: ['Going.', 'Yes, Warden.', 'Fine. Going.'], drag: ['All right, all right.', '…Fine.'], defy: ['No. I\'m not finished.', 'Make me.'] },
  think: ['…', 'I don\'t know, Warden.', 'Please don\'t make a thing of it.'],
};
const APPROACH = {
  confess: { open: { contrite: ['Warden? Can I… there\'s something I need to tell you.', 'I can\'t keep sitting on this. I {what}.'], any: ['Have you got a minute? I {what}. I thought you should hear it from me.'] },
    replies: [{ k: 'thank', label: 'Thank you for coming to me. It\'ll count.' }, { k: 'later', label: 'Thank you. We\'ll deal with it tonight.' }],
    after: { thank: ['Thank you. I feel sick, but better.'], later: ['Okay. Okay. Thank you.'] } },
  thanks: { open: ['About earlier. I wanted to say… it was fair. Thank you for after.', 'I just wanted to say thank you. For not making a big thing of it after.'],
    replies: [{ k: 'warm', label: 'Thank you for saying so.' }, { k: 'brisk', label: 'Good. Now back to it.' }],
    after: { warm: ['Night, Warden.', 'That\'s all.'], brisk: ['Yes, Warden.'] } },
  ask: {
    asks: [
      { k: 'letter', text: 'Could I write a letter home? Just one. I\'d like them to know I\'m okay.', fair: true },
      { k: 'orchard', text: 'Could I go out past the orchard wall in free time? Just for a walk. I\'d be back.', fair: false },
      { k: 'swap', text: 'Is there any chance I could swap duties this week? I\'m hopeless at {duty}.', fair: false },
      { k: 'early', text: 'Could I go up early tonight? I\'m done in.', fair: true },
      { k: 'book', text: 'Am I allowed to borrow a book from the library to take up to bed?', fair: true },
      { k: 'off', text: 'Could I skip duty this afternoon? Just this once?', fair: false },
    ],
    replies: [{ k: 'yes', label: 'Yes, all right.' }, { k: 'no', label: 'No. The rules are the rules.' }],
    after: { yesFair: ['Thank you!', 'Really? Thank you.'], yesUnfair: ['Brilliant. Thanks, Warden.', 'Oh! I didn\'t think you\'d say yes.'], noFair: ['Oh. Okay.', 'Right. Sorry I asked.'], noUnfair: ['Worth a try.', 'Thought not.'] } },
  complain: { open: ['Can I say something? {other} keeps {doing}. Everyone knows. I\'m sick of covering.', 'I don\'t want to tell tales, but {other}\'s been {doing}.'],
    doing: { kitchen: 'helping themselves in the larder', skipping: 'disappearing during duty', bounds: 'going out past the wall', idling: 'leaving the rest of us to do the work', noise: 'up and about after lights out', any: 'getting away with things' },
    replies: [{ k: 'look', label: 'I\'ll look into it.' }, { k: 'tales', label: 'Mind your own conduct.' }],
    after: { look: ['Thanks. Don\'t say it was me.'], tales: ['Fine. Forget I said anything.'] } },
  test: { open: ['Do I actually have to do {duty}? It\'s not like anyone checks.', 'What happens if I just don\'t go to duty tomorrow? Hypothetically.', 'Is the bench thing real, or is it just for show?'],
    replies: [{ k: 'firm', label: 'Try it and find out.' }, { k: 'explain', label: 'Yes. And here\'s why it matters.' }, { k: 'laugh', label: 'Nice try.' }],
    after: { firm: ['…Right.', 'Noted.'], explain: ['Okay. Fair enough.', 'Huh. Okay.'], laugh: ['Had to ask.', 'Worth a go.'] } },
};

// ── A review, two weeks before their term ends (on a Sunday evening, in your study) ──
const REVIEW = {
  you: 'Two weeks left of your term. Let\'s talk about how it\'s gone.',
  elective: {
    wants: ['I\'ve been thinking. I\'d like to stay another fortnight, if you\'ll have me. I\'m not done.', 'Can I extend? Two more weeks. It\'s working and I\'m scared to stop.'],
    ready: ['I think I\'m ready. I\'ll miss it, but I\'m ready.', 'Two more weeks and I\'m done. That feels right.'],
    unhappy: ['Honestly, I\'m counting down.', 'I\'ll see it out. I\'m not staying longer.'],
  },
  referred: {
    good: ['I\'ve kept my head down. I think I\'ve done what they wanted.', 'I know I started badly. I\'m not the same as when I came.'],
    poor: ['So what\'s the verdict?', 'You\'re going to say I need longer, aren\'t you.'],
  },
  replies: {
    elective: { wants: [{ k: 'extend', label: 'Yes. Stay another fortnight.' }, { k: 'finish', label: 'I think you\'re ready to finish as planned.' }], ready: [{ k: 'finish', label: 'I agree. Two weeks, and you\'re done.' }, { k: 'ask', label: 'I\'d like you to stay another fortnight.' }], unhappy: [{ k: 'finish', label: 'Then we\'ll finish as planned.' }, { k: 'ask', label: 'I\'d like you to stay another fortnight.' }] },
    referred: [{ k: 'signoff', label: 'I\'ll recommend you\'re signed off on time.' }, { k: 'require', label: 'I\'m recommending another fortnight.' }],
  },
  after: {
    extend: ['Thank you. Really.', 'Two more weeks. Good.'], finish: ['Okay. Thank you.', 'Right. Two weeks.'],
    askYes: ['…Okay. If you think I need it.', 'Alright. Another fortnight.'], askNo: ['No. I\'m sorry, I need to go.', 'I don\'t think so. Two weeks, as agreed.'],
    signoff: ['Thank you. I mean it.', 'Really? Thank you.'], require: { defiant: ['Of course you are.', 'Another fortnight. Brilliant.'], any: ['…Okay. I suppose I\'ve earned that.', 'Right. Two more weeks.'] },
  },
};

// ── Leaving: their last Sunday, in your study, before they go ──
const LEAVING = {
  you: 'So: that\'s your term done.',
  well: { elective: ['I don\'t know how to thank you. I feel like a different person.', 'I\'m going to miss this place. I didn\'t expect to say that.'], referred: ['I came in hating you. I don\'t now. That\'s something.', 'I\'m not going back to how it was. Thank you.'] },
  fair: { any: ['It\'s been a lot. Some of it helped.', 'I learned things. Not all of them I wanted to.'] },
  poor: { any: ['Glad it\'s over.', 'I\'m out. That\'s what counts.'], elective: ['It didn\'t work for me. Maybe that\'s on me.'] },
  replies: [{ k: 'warm', label: 'You did well. Look after yourself.' }, { k: 'advice', label: 'Keep the habits. They\'re yours now.' }, { k: 'brisk', label: 'Good luck.' }],
  after: { warm: ['Thank you, Warden. Goodbye.', 'I will.'], advice: ['I\'ll try.', 'I will. I promise.'], brisk: ['Bye, then.', 'Goodbye.'] },
};

// ── A correction: on arrival, before it begins (your words, then theirs); in it (as an implement comes out); and after ──
const PRE = {
  arrive: {
    defiant: ['Go on, then.', 'Here? Really?', 'Can we just get it over with?'],
    contrite: ['I\'m sorry.', 'I know. I know.'],
    warm: ['I know why. Okay.', 'Yes, Warden.'],
    wary: ['Do we have to do this here?', 'Okay. Okay.'],
    mouthy: ['Is this the bit where you tell me it hurts you more than me?'], sneak: ['I could explain, if you\'d let me.'], eager: ['I\'m so sorry. I\'ll be better.'],
  },
  choices: [{ k: 'explain', label: 'Explain why' }, { k: 'ask', label: 'Ask them why' }, { k: 'none', label: 'Say nothing' }],
  you: { explain: 'You know the rule: {rule}. You broke it, so this is what happens.', ask: 'Tell me why you did it.', none: '' },
  reply: {
    explain: { defiant: ['Yes, yes.', 'I know the rules.'], contrite: ['I know. I\'m sorry.'], warm: ['I know. It\'s fair.'], wary: ['Okay.'] },
    ask: { defiant: ['Because I felt like it.', 'Does it matter?'], contrite: ['I don\'t know. I just did. I\'m sorry.'], warm: ['I wasn\'t thinking. That\'s all.'], wary: ['I… I don\'t know.'] },
    none: { defiant: ['…'], any: ['…'] },
  },
};
const SCENE = {
  you: { hand: null, hairbrush: 'The hairbrush now.', paddle: 'The paddle.', belt: 'The belt.', spoon: 'The spoon.' },
  react: {
    defiant: ['Oh, come on.', 'Seriously?', 'Fine.'],
    contrite: ['Please. I\'m sorry.', 'Okay. Okay.'],
    warm: ['Oh no. Okay.', 'Yes, Warden.'],
    wary: ['Not that one. Please.', 'Oh.'],
  },
};
const AFTER = {
  theirs: {
    fair: { defiant: ['…', 'Are we done?'], contrite: ['I\'m sorry. I\'m really sorry.'], warm: ['Okay. Okay. That was fair.'], wary: ['Is that it?'] },
    under: { defiant: ['That it?', 'Is that all you\'ve got?'], any: ['Oh. Okay.'] },
    over: { defiant: ['That was too much.', 'That wasn\'t fair and you know it.'], any: ['That was… a lot.', 'I didn\'t think it\'d be that hard.'] },
    word: { any: ['I said it. I\'m sorry. I couldn\'t.', 'Red. I needed it to stop.'] },
  },
  choices: [
    { k: 'kind', kinds: ['kind'], label: 'It\'s done now. You\'re forgiven.' },
    { k: 'firm', kinds: ['firm'], label: 'I expect better from you tomorrow.', day: 'I expect better from you from now on.' },
    { k: 'held', kinds: ['held'], label: 'Come here. (Hold them)', say: 'Come here.', accord: 'held' },
    { k: 'corner', kinds: ['corner', 'kind'], label: 'Ten minutes in the corner, then it\'s forgotten.' },
    { k: 'none', kinds: [], label: 'That\'s all. Go.' },
  ],
  reply: {
    kind: { defiant: ['…Fine.', 'Right.'], any: ['Thank you.', 'Okay. Thank you.'] },
    firm: { defiant: ['Yeah, yeah.'], any: ['Yes, Warden.', 'I will.'] },
    held: { defiant: ['…okay.'], any: ['Thank you.', '…thank you.'] },
    corner: { defiant: ['Great.'], any: ['Yes, Warden.'] },
    none: { defiant: ['Gladly.'], any: ['Oh. Okay.'] },
  },
  word: { any: ['Thank you for stopping.'] },
  // After an induction: nothing to forgive, and nothing yet to do better; what it was for.
  induction: {
    kind: 'You took that well. That\'s the worst of it over.',
    firm: 'Now you know what the rules here mean.',
    corner: 'Ten minutes in the corner to think about it, then we\'re done.',
    none: 'That\'s all. Off you go.',
  },
  // After Red: no choice of yours. You say sorry and ask what they need; they tell you: nothing (and get on), to rest, or to be held.
  red: {
    you: ['I\'m sorry. I took that too far, and you were right to stop it. Is there anything you need from me?',
      'That was too much, and that\'s on me, not you. I\'m sorry. What do you need?'],
    need: {
      decline: { defiant: ['No. I just want to go.', 'I\'m fine. Can I go?'], any: ['No. I\'m all right. I\'d just like to get on.', 'No, thank you. I\'ll be fine.'] },
      rest: { any: ['Could I go and lie down for a bit?', 'I\'d like to rest, if that\'s all right.', 'Can I go to bed? I just want to lie down.'] },
      held: { any: ['Could you… hold me? Just for a minute.', 'Would you hold me? Please.'] },
    },
    reply: {
      decline: 'Of course. Go on. And thank you for telling me.',
      rest: 'Of course. Go and rest. Nobody will expect you until you\'re ready.',
      held: 'Of course. Come here.',
    },
  },
  // Held: when they let go.
  thanks: { defiant: ['…Thanks.'], any: ['Thank you.', 'Thank you. I needed that.', '…thank you.'] },
};

// ── The hearing: across your desk, what they did, what they say for themselves (CLAIMS), your answer to it, and then what it's to be ──
const HEAR = {
  open: ['Sit down. You know why you\'re here: {what}.', 'Sit. {What}. Well?', 'Take a seat. {What}. What have you got to say for yourself?'],
  ask: [{ k: 'accept', label: 'I\'ll take your word for it.' }, { k: 'press', label: 'Is that really what happened?' }, { k: 'log', label: 'Let\'s see what your bracelet says.' }],
  // (what comes of it, by the account's state)
  caught: { defiant: ['Fine. I lied.', '…So what if it wasn\'t?'], any: ['…All right. It wasn\'t like that.', 'I\'m sorry. It wasn\'t true.'] },
  caughtYou: 'Then that\'s something else to answer for.',
  stand: { defiant: ['I\'m not lying.', 'That\'s what happened.'], any: ['It\'s the truth, I promise.', 'That\'s really what happened.'] },
  heard: 'Very well.',
  believed: 'Very well.',
  excused: 'That\'s fair. I\'ll bear it in mind.',
  logOk: 'The log bears you out.',
  nothing: 'Then there\'s nothing to answer for. Off you go.',
  prompt: 'What\'s it to be?',
  decide: [{ k: 'spank', label: 'A spanking' }, { k: 'word', label: 'A firm word' }, { k: 'corner', label: 'Corner time, now' }, { k: 'lines', label: 'Lines, now' }, { k: 'chore', label: 'Extra chores' }, { k: 'early', label: 'Early to bed' }],
  place: [{ k: 'otk', label: 'Over my knee' }, { k: 'over', label: 'Over the desk' }],
  placePrompt: 'How?',
  you: {
    otk: ['Stand up. Over my knee.', 'On your feet. Over my knee, now.'],
    over: ['Stand up. Round this side of the desk, and bend over it.', 'Up. Come round here and bend over the desk.'],
    word: ['Listen to me. {Rule}. You know that, and I expect you to keep to it.', 'That\'s not how we do things here. {Rule}. Don\'t make me say it again.'],
    corner: ['Corner time. The hall, ten minutes, nose to the wall. Go on.', 'Go and stand in the corner of the hall until I say.'],
    lines: ['Lines, at the library table, now. I\'ll read every one.', 'Go to the library and write your lines. Now, please.'],
    chore: ['Extra chores, in your free time. You\'ll be told which.', 'You can make it up to the house: extra chores, later.'],
    early: ['Bed at half past eight tonight.', 'You\'re in bed early tonight. Half past eight.'],
  },
  reply: {
    otk: { defiant: ['Fine.', 'Whatever you say.'], contrite: ['Yes, Warden.'], warm: ['Okay. Yes, Warden.'], wary: ['…okay.'] },
    over: { defiant: ['Fine.', 'Great.'], contrite: ['Yes, Warden.'], warm: ['Yes, Warden.'], wary: ['…okay.'] },
    word: { defiant: ['Yeah, yeah.', 'Fine.'], any: ['Yes, Warden.', 'I understand. I will.'] },
    corner: { defiant: ['Great.', 'Fine.'], any: ['Yes, Warden.'] },
    lines: { defiant: ['Brilliant.'], any: ['Yes, Warden.'] },
    chore: { defiant: ['Fine.'], any: ['Yes, Warden.', 'Okay.'] },
    early: { defiant: ['Seriously?'], any: ['Yes, Warden.'] },
  },
};

// ── Overheard: what guests say to each other when they think you're not listening (or know you are) ──
const CHATTER = {
  plan: { kitchen: ['Larder. After the bell. You in?', 'Cook\'s on break at two. There\'s cake.'], bounds: ['There\'s a gap in the orchard wall. Nobody checks.', 'I\'m going out past the wall later. Cover for me?'], skipping: ['I\'m not doing duty today. Barn\'s empty.', 'If anyone asks, I was in the loo.'] },
  grumble: ['This place. Honestly.', 'The Warden\'s got it in for me.', 'Counting the days, me.', 'My knees will never recover from that floor.', 'Who decided seven o\'clock was a reasonable time to be up?', 'I\'d kill for a lie-in.', 'If I scrub one more pan I\'ll scream.'],
  warm: ['It\'s not so bad, is it? Once you get used to it.', 'I slept properly last night. First time in ages.', 'The Warden\'s fair, I\'ll give them that.', 'I actually finished the garden today. All of it.', 'Funny, I don\'t miss my phone as much as I thought.', 'Cook gave me an extra biscuit. Don\'t tell anyone.', 'It\'s nice, knowing where you stand.'],
  banter: ['You snore, you know.', 'Did you see the state of the boot room?', 'Swap you my pudding for your duty.', 'What\'s for supper?', 'Is it me, or is the library always freezing?', 'Bet you can\'t do the whole hallway before the bell.', 'Who keeps leaving the back door open?', 'Have you finished that book yet? I want it next.', 'Rain again. Brilliant.', 'Your turn for the rota tomorrow, isn\'t it?'],
  clash: ['Oh look, a volunteer. Here for fun, are we?', 'You actually signed up for this? Mad.'],
  clashBack: ['At least I\'m not here because a judge made me.', 'Some of us want to get better.'],
  hushed: ['Shh. Warden.', 'Not now.', 'Later.'],
};

// ── The staff ──
const STAFF = {
  cook: {
    open: ['Warden.', 'Mind the floor, it\'s wet.', 'Can I help you?'],
    larder: ['Someone\'s been at the larder again. {who}, if you ask me.', 'I\'ve had {who} in my kitchen twice now when they shouldn\'t be.'],
    good: ['{who} works hard, mind. Wish they were all like that.', 'Credit where it\'s due: {who} scrubbed that range like it owed them money.'],
    mess: { hi: ['The kitchen\'s a state. Your lot leave it like a pigsty.'], lo: ['The kitchen\'s in good order today, for once.'] },
    replies: [{ k: 'watch', label: 'Keep an eye on {who} for me.' }, { k: 'thanks', label: 'Thank you, Cook.' }],
    after: { watch: ['Oh, I will.', 'Like a hawk.'], thanks: ['Mm.', 'Right you are.'] },
  },
  steward: {
    open: ['Morning, Warden. The book.', 'Good morning. Here\'s last night.'],
    quiet: ['A quiet night. Not a peep.', 'Nothing to speak of. They slept.'],
    one: ['One in the book: {who}.', 'Just the one: {who}, up when they shouldn\'t have been.'],
    busy: ['{n} in the book. {who}, mostly.', 'A busy one. {who} was up and about.'],
    worry: ['{who} didn\'t sleep well, I think. Restless. Worth keeping an eye on.', 'I\'d watch {who}. Something\'s brewing.'],
    replies: [{ k: 'watch', label: 'Keep a closer eye on {who} tonight.' }, { k: 'thanks', label: 'Thank you. Get some rest.' }],
    after: { watch: ['I will.'], thanks: ['Thank you, Warden. Goodnight, or good morning.'] },
  },
  deputy: {
    open: ['Welcome back. Here\'s how it went.', 'Good weekend? Here\'s ours.'],
    summary: ['{caught} caught, {served} seen in the study. {trouble} gave me the most trouble.', 'Busy: {caught} caught, {served} seen. Watch {trouble}.'],
    quiet: ['Quiet, mostly. {caught} caught, nothing I couldn\'t handle.'],
    owed: ['{owed} for something; it\'s in the ledger.', 'And {owed}: it\'s in the ledger.'],
    replies: [{ k: 'more', label: 'Who gave you the most trouble?' }, { k: 'thanks', label: 'Thank you. I\'ll take it from here.' }],
    more: ['{trouble}. Every time I turned round.', '{trouble}, and {second} not far behind.'],
    after: { thanks: ['All yours.', 'See you Friday.'], more: ['That\'s it. All yours.'] },
  },
};

const api = { tier, say, fill, origin, lv, by, RULE_SAY, INTAKE, CHAT, CAUGHT, APPROACH, REVIEW, LEAVING, PRE, SCENE, AFTER, HEAR, CHATTER, STAFF };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Talk = api;
})(typeof window !== 'undefined' ? window : globalThis);
