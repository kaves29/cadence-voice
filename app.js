import { buildQuestions, SLOTS } from './prompts.js';
import { createStage } from './stage.js';
import { canRecord, MAX_SECONDS, startRecording } from './recorder.js';
import { allTakes, deleteTake, loadSession, saveSession, saveTake } from './store.js';
import { createUploader, isConnected, queuedTakes, requestSlot, sendTake } from './uploader.js';

const $ = id => document.getElementById(id);
const root = document.body;
const gsap = window.gsap;
const stage = createStage({ canvas: $('stage'), question: $('question'), dock: $('dock') });
const player = $('audio');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const isIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const isSafari = isIPhone && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(navigator.userAgent);
const isInAppBrowser = /Instagram|FBAN|FBAV|FB_IAB|Snapchat|TikTok|musical_ly|Bytedance|Discord|Line\/|Twitter/i.test(navigator.userAgent);

// Saved with every recording. Change it whenever the consent wording changes.
const CONSENT_VERSION = '2026-12-27';
const REST_EVERY = 5;
const LEVELS_PER_SECOND = 20;
const CONTINUE_KEY = 'cadence-continue';
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

let session = loadSession() ?? newSession();
let questions = [];
let question = null;
let recording = null;
let take = null;
let levels = [];
let upload = { sending: false, waiting: 0, error: '' };

function newSession() {
  return { participantId: crypto.randomUUID(), nickname: '', consentedAt: null, slot: null, answered: {}, attempts: {}, confirmed: [] };
}

const drain = createUploader({
  onConfirmed(sent) {
    if (sent.details.participantId !== session.participantId) return;
    session.confirmed.push(sent.submissionId);
    saveSession(session);
  },
  onChange(next) {
    upload = next;
    showUpload();
  },
});

// Screens

const answeredCount = () => Object.keys(session.answered).length;

function showScreen(name, controls = name) {
  root.dataset.screen = name;
  for (const section of $('main').children) section.hidden = section.id !== name;
  showControls(controls);
  $('progress').hidden = name !== 'question';
  $('place').textContent = name === 'question' ? `${question.position} of ${questions.length}` : 'Cadence';
  $('main').scrollTop = 0;
  showUpload();
  if (name !== 'question') stage.show({ intro: 'intro', rest: 'open', done: 'open' }[name] ?? 'closed', name === 'intro' && !answeredCount() ? 20 : answeredCount());
}

function showControls(name) {
  for (const group of $('dock').querySelectorAll('.controls')) {
    const appearing = group.hidden && group.id === `controls-${name}`;
    group.hidden = group.id !== `controls-${name}`;
    if (appearing) enter(group.children, { distance: 0, stagger: 0 });
  }
}

function setRecorder(state) {
  const rows = [...$('question-tasks').children];
  const before = rows.map(row => row.getBoundingClientRect().top);
  root.dataset.recorder = state;
  $('blocked').hidden = state !== 'blocked';
  stage.show({ recording: 'recording', review: 'review' }[state] ?? 'ready', answeredCount());
  showControls({ recording: 'recording', review: 'review', blocked: 'blocked' }[state] ?? 'record');
  if (!gsap || reducedMotion.matches || state === 'blocked') return;
  rows.forEach((row, i) => {
    const moved = before[i] - row.getBoundingClientRect().top;
    if (before[i] && moved) gsap.fromTo(row, { y: moved }, { y: 0, duration: .36, ease: 'power3.inOut', clearProps: 'transform' });
  });
}

// Only decorates what is already on screen and already works, so a tap never waits for it.
function enter(pieces, { delay = 0, distance = 14, stagger = .03 } = {}) {
  if (!gsap) return;
  if (reducedMotion.matches) gsap.fromTo(pieces, { opacity: 0 }, { opacity: 1, duration: .15, clearProps: 'opacity' });
  else if (distance) gsap.fromTo(pieces, { yPercent: distance, clipPath: 'inset(0 0 100% 0)' }, { yPercent: 0, clipPath: 'inset(-10% -10% -10% -10%)', duration: .42, delay, stagger, ease: 'expo.out', clearProps: 'transform,clipPath' });
  else gsap.fromTo(pieces, { opacity: 0, scale: .97 }, { opacity: 1, scale: 1, duration: .24, delay, ease: 'power3.out', clearProps: 'transform,opacity' });
}

const openScreen = name => {
  showScreen(name);
  $(name).querySelector('h1').focus({ preventScroll: true });
  enter($(name).children);
};

const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

function showUpload() {
  const { sending, waiting, error } = upload;
  const sync = $('sync');
  const saved = session.confirmed.length;
  sync.classList.toggle('warn', !isConnected || Boolean(error));
  sync.textContent = !isConnected ? 'Not connected'
    : waiting && !sending ? `${waiting} waiting to send`
    : saved && root.dataset.screen !== 'question' ? `${saved} saved` : '';
  if (root.dataset.screen === 'done') showDone();
}

function showDone() {
  const { sending, error } = upload;
  const unconfirmed = Object.values(session.answered).filter(id => !session.confirmed.includes(id)).length;
  const waiting = Math.max(upload.waiting, unconfirmed);
  const finished = isConnected && !waiting;
  $('retry').hidden = !isConnected || finished;
  $('retry').disabled = sending;
  $('retry').textContent = sending ? 'Sending…' : 'Send again';
  $('another').hidden = !finished && isConnected;
  if (!isConnected) {
    $('done-title').textContent = 'Finished, but nothing was sent';
    $('done-lead').textContent = `This site isn’t connected yet. ${count(waiting, 'recording')} stayed on this phone. Open this page again here once the team connects it, and they’ll send by themselves.`;
  } else if (finished) {
    $('done-title').textContent = 'Thank you';
    $('done-lead').replaceChildren(...lines([`All ${session.confirmed.length} answers are saved.`, 'You can close this page.']));
  } else {
    $('done-title').textContent = 'Almost there. Keep this page open';
    $('done-lead').textContent = `${count(waiting, 'recording')} still to send. ${error ? `${error} Your recordings are safe on this phone, and we’ll keep trying.` : 'This usually takes under a minute.'}`;
  }
}

function showIntro() {
  if (answeredCount()) {
    $('intro-title').textContent = `Welcome back, ${session.nickname}`;
    $('intro-title').classList.toggle('long', session.nickname.length > 10);
    $('intro-lead').textContent = `${lightsOn(answeredCount())}. ${NUMBERS[questions.length - answeredCount()]} to go.`;
    $('start').textContent = `Go to question ${questions.findIndex(each => !session.answered[each.id]) + 1}`;
  }
  $('connection-notice').hidden = isConnected;
  const notice = $('browser-notice');
  if (isInAppBrowser || !canRecord()) {
    notice.hidden = false;
    notice.textContent = isIPhone
      ? 'Open this page in Safari to record. Tap the ••• or share button and choose “Open in Safari”, or copy the link and paste it there.'
      : 'Open this page in Chrome or Safari to record. This browser may block the microphone.';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy link';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        copy.textContent = 'Copied. Now paste it in Safari';
      } catch {
        copy.textContent = location.href;
      }
    };
    notice.append(copy);
    $('start').disabled = !canRecord();
  }
  showScreen('intro');
  enter($('intro').children, { delay: .1 });
}

const lightsOn = number => `${NUMBERS[number]} light${number === 1 ? '' : 's'} on`;

function nextQuestion({ celebrating = false } = {}) {
  const index = questions.findIndex(each => !session.answered[each.id]);
  if (index < 0) return openScreen('done');
  question = { ...questions[index], position: index + 1 };
  take = null;
  root.dataset.recorder = 'ready';
  if (question.hidden && attempts()) reveal();
  $('question-title').replaceChildren(...lines(question.title));
  $('question-message').hidden = !question.message;
  $('question-message').textContent = question.message ? `“${question.message}”` : '';
  $('question-scene').hidden = !question.scene;
  $('question-scene').replaceChildren(...lines(question.scene ?? []));
  $('question-tasks').replaceChildren(...question.tasks.map(taskRow));
  $('progress').setAttribute('aria-valuenow', answeredCount());
  $('progress').setAttribute('aria-valuetext', `Question ${question.position} of ${questions.length}`);
  showScreen('question', 'record');
  showReady();
  $('question-title').focus({ preventScroll: true });
  const pieces = [...$('question-title').children, $('question-message'), ...$('question-scene').children, ...$('question-tasks').children];
  // Waits for the curtain to sweep past, so the words never sit on the bright gap.
  enter(pieces.filter(piece => !piece.hidden), { delay: celebrating ? .4 : 0 });
}

// How many times this question has been recorded. A surprise is only a surprise on the first try.
const attempts = () => session.attempts?.[question.id] ?? 0;

function reveal() {
  question.title = question.hidden;
  question.hidden = null;
  question.scene = null;
  $('question-title').replaceChildren(...lines(question.title));
  $('question-scene').hidden = true;
}

// The spaces keep the lines apart for screen readers and copied text.
const lines = texts => texts.flatMap(text => {
  const line = document.createElement('span');
  line.textContent = `${text} `;
  return line;
});

function taskRow({ include, text, detail }) {
  const row = document.createElement('li');
  row.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${include ? 'M4.5 12.5l5 5L19.5 7' : 'M6 6l12 12M18 6L6 18'}"/></svg><div><strong></strong></div>`;
  row.querySelector('strong').textContent = text;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    row.lastChild.append(small);
  }
  return row;
}

// Recording

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const aim = () => `Aim for ${question.minSeconds} to ${question.maxSeconds} seconds.`;

function showReady() {
  setRecorder('ready');
  $('record-error').textContent = '';
  $('record-label').textContent = 'Speak your answer';
  $('record-hint').textContent = answeredCount() ? aim() : 'Your phone will ask for the microphone. Tap Allow.';
}

function haptic() {
  if (navigator.vibrate) navigator.vibrate(12);
  // iPhone Safari has no vibrate(). Toggling a hidden switch taps lightly on iOS 17.4 to 26.4; Apple closed that in 26.5.
  else $('haptic').parentElement.click();
}

function microphoneProblem(error) {
  if (error.name === 'NotFoundError') return 'No microphone was found. Connect one and try again.';
  return 'The microphone didn’t start. Close any call or app that’s using it, then try again.';
}

function showBlocked() {
  $('blocked-title').textContent = isSafari ? 'Safari is blocking the microphone' : 'The microphone is blocked';
  const steps = isSafari ? ['Tap the button below', 'Tap Allow when Safari asks']
    : isIPhone ? ['Open the Settings app', 'Tap Apps, then this browser', 'Turn on Microphone']
    : ['Open the site settings beside the web address', 'Set Microphone to Allow'];
  $('blocked-steps').replaceChildren(...steps.map(text => Object.assign(document.createElement('li'), { textContent: text })));
  $('blocked-more').replaceChildren(...lines(isSafari
    ? ['Safari didn’t ask?', 'Open the menu beside the web address.', 'Tap Website Settings.', 'Set Microphone to Allow.']
    : ['Then come back here', 'Tap the button below.']));
  // Safari only asks again after a reload. Everything already recorded is stored, so nothing is lost.
  $('unblock').textContent = isIPhone ? 'Reload and ask again' : 'Try again';
  setRecorder('blocked');
  enter([$('blocked-title'), ...$('blocked-steps').children, $('blocked-more')]);
}

function unblock() {
  if (!isIPhone) return record();
  try { sessionStorage.setItem(CONTINUE_KEY, '1'); } catch { /* The welcome screen shows instead. */ }
  location.reload();
}

async function record() {
  $('record').disabled = true;
  $('record-error').textContent = '';
  $('record-label').textContent = 'Allow the microphone';
  try {
    recording = await startRecording();
  } catch (error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return showBlocked();
    showReady();
    $('record-error').textContent = microphoneProblem(error);
    return;
  } finally {
    $('record').disabled = false;
  }
  levels = [];
  session.attempts = { ...session.attempts, [question.id]: attempts() + 1 };
  saveSession(session);
  const surprise = Boolean(question.hidden);
  if (surprise) reveal();
  $('timer').textContent = clock(0);
  setRecorder('recording');
  $('finish').focus({ preventScroll: true });
  if (surprise) {
    enter($('question-title').children);
    $('question-title').focus({ preventScroll: true });
  }
  meter();
  try {
    const recorded = await recording.finished;
    await keepDraft(recorded);
  } catch {
    showReady();
    $('record-error').textContent = 'That recording came out empty. Try again.';
  } finally {
    recording = null;
    stage.setLevel(0);
  }
}

function meter() {
  if (!recording) return;
  const seconds = recording.elapsed();
  const level = recording.level();
  stage.setLevel(level);
  levels[Math.floor(seconds * LEVELS_PER_SECOND)] = Math.round(level * 100) / 100;
  $('timer').textContent = clock(seconds);
  const hint = seconds < question.minSeconds ? aim() : seconds < MAX_SECONDS - 20 ? 'Good length. Finish when you’re ready.' : 'Time to wrap up.';
  if ($('finish-hint').textContent !== hint) $('finish-hint').textContent = hint;
  if (seconds >= MAX_SECONDS) recording.stop();
  requestAnimationFrame(meter);
}

async function keepDraft({ audio, mimeType, seconds, interrupted, silent }) {
  take = {
    submissionId: crypto.randomUUID(), status: 'draft', audio, levels, interrupted, silent,
    details: {
      participantId: session.participantId, nickname: session.nickname, slot: session.slot, position: question.position,
      promptId: question.id, promptText: [...question.title, ...(question.scene ?? []), question.message].filter(Boolean).join(' '),
      condition: question.condition, instructionText: question.tasks.map(task => [task.text, task.detail].filter(Boolean).join(': ')).join('. '),
      attempt: attempts(), durationSeconds: Math.round(seconds * 10) / 10, mimeType,
      userAgent: navigator.userAgent.slice(0, 400), recordedAt: new Date().toISOString(),
      consentVersion: CONSENT_VERSION, consentedAt: session.consentedAt, guardianOkIfUnder18: true,
    },
  };
  showReview();
  await saveTake(take).catch(() => {});
}

function showReview() {
  setRecorder('review');
  const { durationSeconds, mimeType } = take.details;
  $('review-note').textContent =
    take.interrupted ? 'Recording stopped because something interrupted it. Listen back, then send or redo.'
    : take.silent ? 'We could barely hear you. Listen back and redo it if it’s quiet.'
    : durationSeconds < question.minSeconds / 3 ? `That was only ${count(Math.floor(durationSeconds), 'second')}. ${aim()}`
    : '';
  $('submit-error').textContent = '';
  $('submit').textContent = !isConnected ? 'Keep on this phone' : 'Send answer';
  URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(new Blob([take.audio], { type: mimeType }));
  $('play-time').textContent = clock(durationSeconds);
  $('play-fill').style.transform = '';
  $('submit').focus({ preventScroll: true });
}

function togglePlay() {
  if (!player.paused) return player.pause();
  player.play().catch(() => { $('submit-error').textContent = 'This phone couldn’t play it back. You can still send it.'; });
}

function followPlayback() {
  const { durationSeconds } = take?.details ?? {};
  if (!durationSeconds) return;
  // The curtain replays the voice from levels noted while recording, which keeps iPhone playback out of the audio graph.
  stage.setLevel(player.paused ? 0 : take.levels?.[Math.floor(player.currentTime * LEVELS_PER_SECOND)] ?? 0);
  $('play-fill').style.transform = `scaleX(${Math.min(1, player.currentTime / durationSeconds)})`;
  if (!player.paused) requestAnimationFrame(followPlayback);
}

function showPlaying() {
  $('play').classList.toggle('playing', !player.paused);
  $('play-label').textContent = player.paused ? 'Listen back' : 'Pause';
  followPlayback();
}

async function redo() {
  player.pause();
  const discarded = take;
  take = null;
  showReady();
  $('record').focus({ preventScroll: true });
  await deleteTake(discarded.submissionId).catch(() => {});
}

async function submit() {
  player.pause();
  $('submit').disabled = $('redo').disabled = true;
  const submitted = { ...take, status: 'queued' };
  try {
    await saveTake(submitted);
  } catch {
    // The phone refused to store it, so stay here until the server itself has it.
    try {
      if (!isConnected) throw new Error('nowhere to save');
      $('submit').textContent = 'Sending…';
      await sendTake(submitted);
      session.confirmed.push(submitted.submissionId);
    } catch {
      showReview();
      $('submit-error').textContent = 'This recording couldn’t be saved. Keep this page open, check your connection and try again.';
      return;
    }
  } finally {
    $('submit').disabled = $('redo').disabled = false;
  }
  session.answered[question.id] = submitted.submissionId;
  saveSession(session);
  drain();
  const answered = answeredCount();
  if (answered < questions.length && answered % REST_EVERY === 0) showRest(answered);
  else nextQuestion({ celebrating: true });
}

function showRest(answered) {
  $('rest-title').textContent = lightsOn(answered);
  $('rest-lead').replaceChildren(...lines([`${NUMBERS[questions.length - answered]} to go.`, 'Leave any time.', 'We’ll keep your place.']));
  openScreen('rest');
}

// Session

async function ensureSlot() {
  if (session.slot === null) {
    const slot = isConnected ? await requestSlot(session.participantId).catch(() => null) : null;
    session.slot ??= Number.isInteger(slot) && slot >= 0 && slot < SLOTS ? slot : Math.floor(Math.random() * SLOTS);
    saveSession(session);
  }
  questions = buildQuestions(session.slot);
}

async function resumeDraft() {
  const drafts = await allTakes().catch(() => []);
  const draft = drafts.find(each => each.status === 'draft' && each.details.promptId === question?.id && each.details.participantId === session.participantId);
  if (!draft || take || recording || $('record').disabled) return;
  take = draft;
  showReview();
}

// If the browser cleared a recording before it was sent, ask that question again instead of counting it.
async function forgetLostTakes() {
  let kept;
  try { kept = new Set((await queuedTakes()).map(each => each.submissionId)); } catch { return; }
  for (const [promptId, submissionId] of Object.entries(session.answered)) {
    if (!kept.has(submissionId) && !session.confirmed.includes(submissionId)) delete session.answered[promptId];
  }
  saveSession(session);
}

let slotReady = null;

function continueSession() {
  nextQuestion();
  resumeDraft();
}

$('start').onclick = () => {
  if (session.nickname && session.consentedAt && questions.length) return continueSession();
  openScreen('consent');
};

$('agree').onclick = () => {
  if (!$('guardian').checked) {
    $('consent-error').textContent = 'Tick the line above to continue.';
    $('guardian').focus();
    return;
  }
  session.consentedAt = new Date().toISOString();
  saveSession(session);
  openScreen('name');
  // Starts now because a cold Apps Script takes a few seconds to answer.
  slotReady = ensureSlot();
};
$('guardian').onchange = () => { $('consent-error').textContent = ''; };

$('name-form').onsubmit = async event => {
  event.preventDefault();
  const nickname = $('nickname').value.trim();
  if (!nickname) {
    $('nickname-error').textContent = 'Type a nickname to continue. It doesn’t have to be your real name.';
    $('nickname').focus();
    return;
  }
  $('nickname-error').textContent = '';
  $('nickname').blur();
  $('name-submit').disabled = true;
  $('name-submit').textContent = 'Getting your questions…';
  await slotReady;
  $('name-submit').disabled = false;
  $('name-submit').textContent = 'Go to question 1';
  session.nickname = nickname;
  saveSession(session);
  nextQuestion();
};

$('record').onclick = record;
$('finish').onclick = () => recording?.stop();
$('unblock').onclick = unblock;
$('next').onclick = () => nextQuestion();
$('play').onclick = togglePlay;
$('redo').onclick = redo;
$('submit').onclick = submit;
$('retry').onclick = drain;
$('another').onclick = () => {
  session = newSession();
  saveSession(session);
  location.reload();
};
player.onplay = player.onpause = player.onended = showPlaying;
addEventListener('beforeunload', event => { if (recording) event.preventDefault(); });

if (session.nickname && session.slot !== null) {
  await forgetLostTakes();
  await ensureSlot();
}
let continuing = false;
try {
  continuing = sessionStorage.getItem(CONTINUE_KEY) !== null;
  sessionStorage.removeItem(CONTINUE_KEY);
} catch { /* Storage is blocked. */ }
if (questions.length && questions.every(each => session.answered[each.id])) openScreen('done');
else if (continuing && questions.length && session.consentedAt) continueSession();
else showIntro();
drain();

document.addEventListener('click', event => { if (event.target.closest('button:not(:disabled)')) haptic(); }, { passive: true });
