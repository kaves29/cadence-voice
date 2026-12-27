// Each entry is one line or one short beat on screen, so a phone never shows a block of text.
// What to explain and the example only appear when that version of the question asks for them.
const SPEAKING = [
  { id: 'pet-weekend', title: ['Ask a neighbor', 'to feed your pet'],
    scene: ['You’re away this weekend.', 'They’ve never fed your pet before.', 'No pet? Make one up.'],
    explain: 'How feeding time works', example: 'Like a time your pet got picky' },
  { id: 'group-slides', title: ['Ask a classmate', 'to finish two slides'],
    scene: ['Your group presents on Thursday.', 'Two slides are still empty.'],
    explain: 'How you want them made', example: 'Like a slide that worked well' },
  { id: 'grandparent-photo', title: ['Ask a grandparent', 'to text you a photo'],
    scene: ['They want to send it tonight.', 'They’ve never sent one before.'],
    explain: 'How to send it from their phone', example: 'Like a photo you’d love to get' },
  { id: 'sibling-snack', title: ['Ask a little cousin', 'to make a snack'],
    scene: ['You’re both hungry.', 'You’re stuck on homework.', 'Pick a snack you know well.'],
    explain: 'How to make it', example: 'Like a time it came out great' },
  { id: 'team-warmup', title: ['Ask a teammate', 'to lead the warm-up'],
    scene: ['You’ll miss Saturday’s practice.', 'Sport, band, dance: you choose.'],
    explain: 'How the warm-up goes', example: 'Like a warm-up that really helped' },
  { id: 'fair-photos', title: ['Ask a friend', 'to take photos'],
    scene: ['You’re running a booth at the fair.', 'You need photos for a poster.'],
    explain: 'How to get the photos you need', example: 'Like one photo that would be perfect' },
  { id: 'simple-game', title: ['Ask your friends', 'to play a game'],
    scene: ['The Wi-Fi is down.', 'Everyone is bored.', 'Pick a simple game you know.'],
    explain: 'How to play', example: 'Like what happens in one turn' },
  { id: 'clean-room', title: ['Ask a sibling', 'to help clean up'],
    scene: ['Guests arrive in an hour.', 'The room you share is messy.'],
    explain: 'How you two will get it done', example: 'Like a time it went well' },
  { id: 'coach-feedback', title: ['Ask a coach', 'to see you practice'],
    scene: ['Your next game or show is soon.', 'You want to get better first.'],
    explain: 'How to give you useful feedback', example: 'Like feedback that helped before' },
  { id: 'new-student-lunch', title: ['Ask a new student', 'to meet you at lunch'],
    scene: ['It’s their first day.', 'They don’t know the cafeteria.'],
    explain: 'How to get food and find your table', example: 'Like a mistake people make' },
];

const CLARIFYING = [
  { id: 'clarify-stuff', title: ['A teammate', 'texts you'], message: 'Hey, can you bring the stuff tomorrow?' },
  { id: 'clarify-version', title: ['A teacher', 'texts you'], message: 'Please send me the new version soon.' },
  { id: 'clarify-place', title: ['A friend', 'texts you'], message: 'Let’s meet at the usual place after.' },
  { id: 'clarify-thing', title: ['A parent', 'texts you'], message: 'Can you take care of that thing from last week?' },
  { id: 'clarify-time', title: ['A coach', 'texts you'], message: 'Practice moved. See you at the new time.' },
  { id: 'clarify-half', title: ['A classmate', 'texts you'], message: 'I did my half. Can you do the rest?' },
];

const SURPRISES = [
  { id: 'surprise-rule', title: ['What one rule', 'would you change', 'at school?'] },
  { id: 'surprise-hour', title: ['You get a free hour.', 'What do you do?'] },
  { id: 'surprise-phones', title: ['Phones at dinner:', 'yes or no?'] },
  { id: 'surprise-sell', title: ['Sell me the object', 'closest to you.'] },
];

export const SLOTS = 4;
const SPEAKING_CONDITIONS = ['full', 'no_example', 'vague_request', 'no_steps'];
const CLARIFYING_CONDITIONS = ['ask', 'assume'];

function speakingTasks(condition, { explain, example }) {
  return [
    condition === 'vague_request'
      ? { include: false, text: 'Be vague about what you want', detail: 'As if they should guess' }
      : { include: true, text: 'Say exactly what you want' },
    condition === 'no_steps'
      ? { include: false, text: 'Leave out the steps', detail: 'Don’t say how to do it' }
      : { include: true, text: condition === 'vague_request' ? 'Still explain the steps in order' : 'Explain the steps in order', detail: explain },
    condition === 'no_example'
      ? { include: false, text: 'Leave out examples' }
      : { include: true, text: 'Give one example', detail: example },
  ];
}

function clarifyingTasks(condition) {
  return condition === 'ask'
    ? [{ include: true, text: 'Ask about the unclear part' },
       { include: true, text: 'Offer two things it could mean' }]
    : [{ include: false, text: 'Don’t ask anything', detail: 'Even though it’s unclear' },
       { include: true, text: 'Reply as if you understood', detail: 'Say what you’ll do' }];
}

// Each person gets 5 requests, 3 replies and 2 surprises out of the pool, in their own order. So people who stop early
// still spread their answers over all the questions. The same seed gives the same list, so a reload keeps their place.
const PER_PERSON = { request: 5, reply: 3, surprise: 2 };

function shuffler(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const random = () => {
    state = state + 0x6D2B79F5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  return list => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
}

// Latin square: across the four slots every scenario meets every condition once, in an order that is not a simple repeat.
export function buildQuestions(slot, seed) {
  const pool = {
    request: SPEAKING.map((prompt, i) => {
      const condition = SPEAKING_CONDITIONS[(i + Math.floor(i / 4) + slot) % 4];
      return { id: prompt.id, title: prompt.title, scene: prompt.scene, condition,
        tasks: speakingTasks(condition, prompt), minSeconds: 30, maxSeconds: 45 };
    }),
    reply: CLARIFYING.map((prompt, i) => {
      const condition = CLARIFYING_CONDITIONS[(i + slot) % 2];
      return { id: prompt.id, title: prompt.title, message: prompt.message,
        condition, tasks: clarifyingTasks(condition), minSeconds: 10, maxSeconds: 15 };
    }),
    // `hidden` stays off the screen until recording starts. Nobody is asked to do badly, so there is one version.
    surprise: SURPRISES.map(prompt => ({ id: prompt.id, title: ['Surprise', 'question'], hidden: prompt.title,
      scene: ['It appears when recording starts.', 'Answer right away.'], condition: 'surprise',
      tasks: [{ include: true, text: 'Start within a few seconds' }, { include: true, text: 'Say what you think, then why' }],
      minSeconds: 15, maxSeconds: 30 })),
  };
  const shuffle = shuffler(seed);
  return shuffle(Object.entries(PER_PERSON).flatMap(([kind, count]) => shuffle(pool[kind]).slice(0, count)));
}
