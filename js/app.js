import { SENSITIVITY, createPitchDetector } from './pitch.js';
import { INSTRUMENTS, TRANSPOSITIONS, freqToMidi, midiToFreq, nearestString, noteName, noteText } from './music.js';
import { LANGUAGES, deviceLanguage, translator } from './i18n.js';
import { InTuneGate, PitchTracker } from './tracker.js';
import { AudioIO, CAPTURE } from './audio.js';
import { Field } from './field.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

// The first release's offline copy could pair an old page with this script.
// Fetch the page again, once, instead of failing on the missing parts.
if (!$('languages') && !sessionStorage.getItem('refetched')) {
  sessionStorage.setItem('refetched', '1');
  location.reload();
  await new Promise(() => {});
}

// ---- Saved settings

const state = { instrument: 'guitar', tuning: 0, a4: 440, flats: false, transpose: 0, sensitivity: 'normal', capture: 0, mic: '', allowed: false };
// `lang` and `h` stay unset until chosen: they follow the device's language.
try { Object.assign(state, JSON.parse(localStorage.getItem('tuner'))); } catch {}
const save = () => { try { localStorage.setItem('tuner', JSON.stringify(state)); } catch {} };

const instrument = () => INSTRUMENTS.find((i) => i.id === state.instrument) ?? INSTRUMENTS[0];
const tuning = () => instrument().tunings[state.tuning] ?? instrument().tunings[0] ?? null;
const useFlats = () => tuning()?.flats || state.flats;
let tr = translator(LANGUAGES.some((l) => l.id === state.lang) ? state.lang : deviceLanguage(navigator.languages ?? [navigator.language]));
const useH = () => state.h ?? tr.lang === 'pl';
const nameOf = (midi, flats = useFlats()) => noteName(midi, flats, useH());
const textOf = (midi) => noteText(midi, useFlats(), useH());
const written = (midi) => midi + (tuning() ? 0 : TRANSPOSITIONS[state.transpose]?.semitones ?? 0);

// ---- Live state

const audio = new AudioIO();
const detect = createPitchDetector();
const tracker = new PitchTracker();
const gate = new InTuneGate();
const field = new Field($('field'), $('space'));

let locked = null;      // string index chosen by tapping, or null for automatic
let current = null;     // index of the string being tuned
let lastNote = 69;      // what the tone button plays in chromatic mode
let done = new Set();   // strings that have been held in tune
let playing = false;
let reading = null;     // { target, cents, live, inTune }
let announced = '';
let startMessage = 'intro';
let mics = [];
let noSignal = false;    // the microphone is open but sends nothing

const A4_MIN = 410, A4_MAX = 470, TICK = 14; // TICK matches the width in style.css
const dial = $('dial-scroll');
for (let hz = A4_MIN; hz <= A4_MAX; hz++) {
  const tick = document.createElement('span');
  if (hz % 5 === 0) tick.className = 'major';
  if (hz % 10 === 0) tick.textContent = hz;
  $('dial-ticks').append(tick);
}

const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };

// ---- Rendering

function button(label, { pressed, onClick, className = 'pick' } = {}) {
  const b = document.createElement('button');
  b.className = className;
  b.textContent = label;
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed);
  b.onclick = onClick;
  return b;
}

function renderControls() {
  root.lang = tr.lang;
  document.title = tr.t('title');
  for (const el of document.querySelectorAll('[data-t]')) text(el, tr.t(el.dataset.t));
  text($('start-text'), tr.t(startMessage));
  $('strings').setAttribute('aria-label', tr.t('strings'));
  $('open-settings').setAttribute('aria-label', `${tr.t('settings')}, ${state.a4} Hz`);
  dial.setAttribute('aria-label', tr.t('pitch'));

  text($('instrument-name'), tr.name(instrument().name));
  const transposed = TRANSPOSITIONS[state.transpose];
  text($('tuning-name'), tuning() ? tr.name(tuning().name) : transposed?.semitones ? tr.t('written', keyName(transposed)) : tr.t('allNotes'));
  text($('a4-label'), `${state.a4} Hz`);
  text($('a4-value'), `${state.a4} Hz`);
  $('a4-reset').disabled = state.a4 === 440;
  dial.setAttribute('aria-valuenow', state.a4);
  dial.setAttribute('aria-valuetext', `${state.a4} Hz`);

  $('strings').hidden = !tuning();
  $('strings').replaceChildren(...(tuning()?.strings ?? []).map((midi, i) => {
    const n = nameOf(midi);
    const b = button(n.letter + n.accidental, { className: '', pressed: false, onClick: () => lock(i) });
    const octave = document.createElement('small');
    octave.textContent = n.octave;
    b.append(octave);
    return b;
  }));

  $('instrument-list').replaceChildren(...INSTRUMENTS.map((inst) => {
    const item = document.createElement('div');
    item.className = 'item';
    const chosen = inst.id === instrument().id;
    item.append(button(tr.name(inst.name), { pressed: chosen, className: 'name', onClick: () => choose(inst.id, 0) }));
    if (chosen && inst.tunings.length > 1) {
      const chips = document.createElement('div');
      chips.className = 'chips';
      chips.append(...inst.tunings.map((t, i) => {
        const b = button(tr.name(t.name), { pressed: tuning() === t, onClick: () => choose(inst.id, i, true) });
        const notes = document.createElement('small');
        notes.textContent = t.strings.map((m) => {
          const n = nameOf(m, t.flats || state.flats);
          return n.letter + n.accidental;
        }).join(' ');
        b.append(notes);
        return b;
      }));
      item.append(chips);
    } else if (inst.note) {
      const p = document.createElement('p');
      p.textContent = tr.name(inst.note);
      item.append(p);
    }
    return item;
  }));

  $('accidentals').replaceChildren(...['sharps', 'flats'].map((key, i) =>
    button(tr.t(key), { pressed: state.flats === !!i, onClick: () => change({ flats: !!i }) })));
  $('sensitivity').replaceChildren(...Object.keys(SENSITIVITY).map((id) =>
    button(tr.t(id), { pressed: state.sensitivity === id, onClick: () => change({ sensitivity: id }) })));
  $('boost').replaceChildren(...['off', 'on'].map((key, i) =>
    button(tr.t(key), { pressed: (state.capture > 0) === !!i, onClick: () => reopen({ capture: i }) })));
  $('mics').hidden = mics.length < 2;
  $('mics').replaceChildren(...mics.map((m) => button(m.label, {
    pressed: audio.track?.getSettings().deviceId === m.deviceId, onClick: () => reopen({ mic: m.deviceId }),
  })));
  $('note-names').replaceChildren(...['B, B♭', 'H, B'].map((name, i) =>
    button(name, { pressed: useH() === !!i, onClick: () => change({ h: !!i }) })));
  $('languages').replaceChildren(...LANGUAGES.map((l) => {
    const b = button(l.name, { pressed: tr.lang === l.id, onClick: () => { tr = translator(l.id); change({ lang: l.id }); } });
    b.lang = l.id;
    return b;
  }));
  $('transpositions').replaceChildren(...TRANSPOSITIONS.map((t, i) =>
    button(keyName(t), { pressed: state.transpose === i, onClick: () => change({ transpose: i }) })));
  renderReading();
}

// B♭ instruments are "in B" where B natural is H.
const keyName = (t) => (useH() && t.name === 'B♭' ? 'B' : t.name);

function toneTarget() {
  const t = tuning();
  return t ? t.strings[locked ?? current ?? 0] : lastNote;
}

function renderReading() {
  const r = reading;
  root.classList.toggle('in-tune', !!r?.inTune);
  $('readout').classList.toggle('fading', !!r && !r.live);

  const shown = r ? r.target : playing || locked !== null ? toneTarget() : null;
  const n = shown === null ? null : nameOf(written(shown));
  text($('letter'), n?.letter ?? '');
  text($('accidental'), n?.accidental ?? '');
  text($('octave'), n ? String(n.octave) : '');
  $('note').style.visibility = n ? '' : 'hidden';

  let advice = '', detail = '';
  if (playing) {
    advice = tr.t('match');
    detail = tr.hz(midiToFreq(toneTarget(), state.a4));
  } else if (!r) {
    advice = tr.t(noSignal ? 'noSignal' : locked === null ? 'playNote' : 'playString');
    if (noSignal) detail = tr.t('noSignalHelp');
  } else {
    const c = Math.round(r.cents);
    const way = r.cents < 0 ? 'up' : 'down';
    // Some languages have one word for a string and another for a voice or horn.
    advice = tr.t(r.inTune ? 'inTune' : !tuning() && tr.has(`${way}Note`) ? `${way}Note` : way);
    // Far off, the note being heard says more than a number of cents.
    detail = Math.abs(r.cents) > 60
      ? tr.t('hearing', textOf(Math.round(written(r.midi))))
      : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} ${tr.cents(Math.abs(c))}, ${tr.hz(midiToFreq(r.midi, state.a4))}`;
  }
  text($('advice'), advice);
  text($('detail'), detail);

  [...$('strings').children].forEach((b, i) => {
    b.setAttribute('aria-pressed', locked === i);
    b.classList.toggle('near', locked === null && !!r && current === i);
    b.classList.toggle('done', done.has(i));
    b.setAttribute('aria-label', `${textOf(tuning().strings[i])}${done.has(i) ? `, ${tr.t('tuned')}` : ''}`);
  });

  text($('tone'), playing ? tr.t('stop') : tr.t('hear', textOf(written(toneTarget()))));
  $('tone').setAttribute('aria-pressed', playing);

  const say = n && advice ? `${textOf(written(shown))}, ${advice}` : '';
  if (say !== announced) { announced = say; $('live').textContent = say; }
}

// ---- Actions

function clearReading() {
  tracker.reset();
  gate.reset();
  reading = null;
}

function lock(i) {
  locked = locked === i ? null : i;
  current = i;
  clearReading();
  if (playing) audio.playTone(midiToFreq(toneTarget(), state.a4));
  renderReading();
}

function setTone(on) {
  playing = on && audio.running;
  if (playing) audio.playTone(midiToFreq(toneTarget(), state.a4));
  else audio.stopTone();
  clearReading();
  renderReading();
}

function change(patch) {
  Object.assign(state, patch);
  save();
  done.clear();
  clearReading();
  if (playing) audio.playTone(midiToFreq(toneTarget(), state.a4));
  renderControls();
}

/** Picking an instrument opens its tunings in place; picking a tuning is final. */
function choose(id, tuningIndex, final = false) {
  const same = id === instrument().id && !final;
  if (!same) {
    locked = current = null;
    change({ instrument: id, tuning: tuningIndex });
  }
  if (final || same || instrument().tunings.length < 2) $('instruments').close();
  else $('instrument-list').querySelector('.name[aria-pressed=true]').focus({ preventScroll: true });
}

// The dial is a native scroller with one tick per hertz.
const dialTo = (hz, behavior = 'instant') =>
  dial.scrollTo({ left: (hz - A4_MIN) * TICK, behavior });

dial.onscroll = () => {
  if (!$('settings').open) return;
  const hz = Math.min(A4_MAX, Math.max(A4_MIN, A4_MIN + Math.round(dial.scrollLeft / TICK)));
  if (hz !== state.a4) change({ a4: hz });
};
dial.onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  dialTo(Math.min(A4_MAX, Math.max(A4_MIN, state.a4 + step)));
};
// A mouse can't swipe, so let it drag.
let drag = null;
dial.onpointerdown = (e) => {
  if (e.pointerType !== 'mouse') return;
  drag = { x: e.clientX, left: dial.scrollLeft };
  dial.setPointerCapture(e.pointerId);
  dial.style.scrollSnapType = 'none';
};
dial.onpointermove = (e) => { if (drag) dial.scrollLeft = drag.left + drag.x - e.clientX; };
dial.onpointerup = dial.onpointercancel = () => {
  if (!drag) return;
  drag = null;
  dial.style.scrollSnapType = '';
  dialTo(state.a4);
};

$('open-instruments').onclick = () => {
  $('instruments').showModal();
  $('instrument-list').querySelector('.name[aria-pressed=true]').scrollIntoView({ block: 'center' });
};
$('open-settings').onclick = () => {
  const hz = state.a4;
  $('settings').showModal();
  dialTo(hz);
};
$('a4-reset').onclick = () => dialTo(440, 'smooth');
$('tone').onclick = () => setTone(!playing);
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); };
}

/** Changes how the microphone is opened, and opens it again. */
function reopen(patch) {
  playing = false;
  change(patch);
  start();
}

// ---- Microphone lifecycle

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function showStart(message = 'intro') {
  startMessage = message;
  text($('start-text'), tr.t(message));
  $('install').hidden = !ios || standalone;
  $('start').hidden = false;
  root.classList.add('starting');
}

let starting = false;
async function start() {
  if (starting) return;
  starting = true;
  $('start-button').disabled = true;
  try {
    silentSince = 0;
    noSignal = false;
    const ok = await audio.start({ mode: CAPTURE[state.capture] ? state.capture : 0, deviceId: state.mic });
    if (ok) {
      state.allowed = true;
      save();
      $('start').hidden = true;
      root.classList.remove('starting');
      clearReading();
      mics = await audio.microphones();
      renderControls();
      keepAwake();
    } else if (!document.hidden) {
      showStart(state.allowed ? 'tapToStart' : 'intro');
    }
  } catch (e) {
    audio.stop();
    showStart(tr.has(e.name) ? e.name : 'failed');
  } finally {
    starting = false;
    $('start-button').disabled = false;
  }
}
$('start-button').onclick = start;

let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (starting) return; // the permission prompt can hide the page
    playing = false;
    audio.stop(); // never listen in the background
    wakeLock?.release().catch(() => {});
    wakeLock = null;
  } else if (state.allowed && !audio.running) start();
});

// ---- Main loop

let lastFrame = 0, lastDetect = 0, stalledSince = 0, silentSince = 0;

/** A working microphone always has some noise. Pure silence means it is broken. */
function checkSignal(buf, now) {
  let peak = 0;
  for (const s of buf) peak = Math.max(peak, Math.abs(s));
  if ($('settings').open) showLevel(peak);
  if (peak > 3e-5 && !audio.track?.muted) {
    silentSince = 0;
    if (noSignal) { noSignal = false; renderReading(); }
    return;
  }
  silentSince ||= now;
  if (noSignal || now - silentSince < 1500) return;
  if (state.capture < CAPTURE.length - 1) {
    state.capture++; // try the next way of opening it
    save();
    start();
  } else {
    noSignal = true;
    renderReading();
  }
}

function showLevel(peak) {
  const db = Math.max(-100, 20 * Math.log10(peak || 1e-9));
  $('level-bar').style.transform = `scaleX(${Math.min(1, Math.max(0, db + 90) / 80).toFixed(3)})`;
  const about = [audio.track?.label, `${audio.ctx.sampleRate / 1000} kHz`, db <= -100 ? tr.t('noSignal') : `${Math.round(db)} dB`,
    `${state.capture}${audio.track?.muted ? 'm' : ''}`];
  text($('level-text'), about.filter(Boolean).join(', '));
}

function listen(now) {
  const buf = audio.read();
  checkSignal(buf, now);
  if (starting) return;
  const rate = audio.ctx.sampleRate;
  const level = SENSITIVITY[state.sensitivity] ?? SENSITIVITY.normal;
  // Once a note is found, follow it further as it dies away.
  const minClarity = level.minClarity - (reading?.live ? 0.08 : 0);
  const heard = detect(buf, rate, { ...level, minClarity });
  const tracked = tracker.push(heard ? freqToMidi(heard.freq, state.a4) : null, now);
  if (heard) field.listen(buf, rate, heard.freq);

  if (!tracked) {
    if (reading) { reading = null; gate.reset(); renderReading(); }
    return;
  }
  const { midi, live } = tracked;
  const t = tuning();
  if (t) current = locked ?? nearestString(midi, t.strings);
  const target = t ? t.strings[current] : Math.round(midi);
  lastNote = target;
  const cents = (midi - target) * 100;
  let inTune = reading?.inTune ?? false;
  if (live) {
    const g = gate.push(target, cents, now);
    inTune = g.inTune;
    if (t && g.confirmed) done.add(current);
    else if (t && !inTune) done.delete(current);
  }
  reading = { midi, target, cents, live, inTune };
  renderReading();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  if (audio.running) {
    stalledSince = 0;
    if (!playing && now - lastDetect > 30) { lastDetect = now; listen(now); }
  } else if ($('start').hidden && !starting && !document.hidden) {
    // A phone call or another app took the microphone.
    stalledSince ||= now;
    if (now - stalledSince > 1000) {
      stalledSince = 0;
      setTone(false);
      showStart('interrupted');
    }
  }
  field.draw({
    cents: reading?.cents ?? null, live: !!reading?.live, inTune: !!reading?.inTune,
    intro: !$('start').hidden,
  }, dt);
}

renderControls();
showStart();
if (state.allowed) start(); // Safari may let this through without a tap
requestAnimationFrame(frame);

// ---- Offline copy (see sw.js). Off on localhost, so edits show up at once.

async function keepOfflineCopy() {
  const reg = await navigator.serviceWorker.register('sw.js');
  const activate = () => reg.waiting?.postMessage('activate');
  const watch = (worker) => worker?.addEventListener('statechange', activate);
  activate();
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
  // An installed app can stay open for days, so look for updates on return too.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) reg.update().catch(() => {});
  });
}
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  const go = () => keepOfflineCopy().catch(() => {});
  if (document.readyState === 'complete') go();
  else addEventListener('load', go);
}
