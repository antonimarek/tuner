import { createPitchDetector } from './pitch.js';
import { INSTRUMENTS, TRANSPOSITIONS, freqToMidi, midiToFreq, nearestString, noteName, noteText } from './music.js';
import { InTuneGate, PitchTracker } from './tracker.js';
import { AudioIO } from './audio.js';
import { Field } from './field.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

// ---- Saved settings

const state = { instrument: 'guitar', tuning: 0, a4: 440, flats: false, transpose: 0, allowed: false };
try { Object.assign(state, JSON.parse(localStorage.getItem('tuner'))); } catch {}
const save = () => { try { localStorage.setItem('tuner', JSON.stringify(state)); } catch {} };

const instrument = () => INSTRUMENTS.find((i) => i.id === state.instrument) ?? INSTRUMENTS[0];
const tuning = () => instrument().tunings[state.tuning] ?? instrument().tunings[0] ?? null;
const useFlats = () => tuning()?.flats || state.flats;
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
  text($('instrument-name'), instrument().name);
  const transposed = TRANSPOSITIONS[state.transpose];
  text($('tuning-name'), tuning()?.name ?? (transposed?.semitones ? `Written for ${transposed.name}` : 'All notes'));
  text($('a4-label'), `${state.a4} Hz`);
  text($('a4-value'), `${state.a4} Hz`);

  $('strings').hidden = !tuning();
  $('strings').replaceChildren(...(tuning()?.strings ?? []).map((midi, i) => {
    const n = noteName(midi, useFlats());
    const b = button(n.letter + n.accidental, { className: '', pressed: false, onClick: () => lock(i) });
    const octave = document.createElement('small');
    octave.textContent = n.octave;
    b.append(octave, document.createElement('i'));
    return b;
  }));

  $('instrument-list').replaceChildren(...INSTRUMENTS.map((inst) => {
    const item = document.createElement('div');
    item.className = 'item';
    const chosen = inst.id === instrument().id;
    if (inst.tunings.length > 1) {
      const p = document.createElement('p');
      p.style.cssText = 'color:inherit;font-size:20px;font-weight:600;padding:8px 0 10px';
      p.textContent = inst.name;
      const chips = document.createElement('div');
      chips.className = 'chips';
      chips.append(...inst.tunings.map((t, i) => button(t.name, {
        pressed: chosen && tuning() === t, onClick: () => choose(inst.id, i),
      })));
      item.append(p, chips);
    } else {
      item.append(button(inst.name, { pressed: chosen, onClick: () => choose(inst.id, 0) }));
      if (inst.note) {
        const p = document.createElement('p');
        p.textContent = inst.note;
        item.append(p);
      }
    }
    return item;
  }));

  $('accidentals').replaceChildren(...['Sharps ♯', 'Flats ♭'].map((name, i) =>
    button(name, { pressed: state.flats === !!i, onClick: () => change({ flats: !!i }) })));
  $('transpositions').replaceChildren(...TRANSPOSITIONS.map((t, i) =>
    button(t.name, { pressed: state.transpose === i, onClick: () => change({ transpose: i }) })));
  renderReading();
}

function toneTarget() {
  const t = tuning();
  return t ? t.strings[locked ?? current ?? 0] : lastNote;
}

function renderReading() {
  const r = reading;
  root.classList.toggle('in-tune', !!r?.inTune);
  $('readout').classList.toggle('fading', !!r && !r.live);

  const shown = r ? r.target : playing || locked !== null ? toneTarget() : null;
  const n = shown === null ? null : noteName(written(shown), useFlats());
  text($('letter'), n?.letter ?? '');
  text($('accidental'), n?.accidental ?? '');
  text($('octave'), n ? String(n.octave) : '');
  $('note').style.visibility = n ? '' : 'hidden';

  let advice = '', detail = '';
  if (playing) {
    advice = 'Match this note';
    detail = `${midiToFreq(toneTarget(), state.a4).toFixed(1)} Hz`;
  } else if (!r) {
    advice = locked === null ? 'Play a note' : 'Play this string';
  } else {
    const c = Math.round(r.cents);
    advice = r.inTune ? 'In tune' : c < 0 ? 'Tune up' : 'Tune down';
    // Far off, the note being heard says more than a number of cents.
    detail = Math.abs(r.cents) > 60
      ? `Hearing ${noteText(Math.round(written(r.midi)), useFlats())}`
      : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} cents, ${midiToFreq(r.midi, state.a4).toFixed(1)} Hz`;
  }
  text($('advice'), advice);
  text($('detail'), detail);

  [...$('strings').children].forEach((b, i) => {
    b.setAttribute('aria-pressed', locked === i);
    b.classList.toggle('near', locked === null && !!r && current === i);
    b.classList.toggle('done', done.has(i));
    b.setAttribute('aria-label', `${noteText(tuning().strings[i], useFlats())}${done.has(i) ? ', tuned' : ''}`);
  });

  text($('tone'), playing ? 'Stop tone' : `Hear ${noteText(written(toneTarget()), useFlats())}`);
  $('tone').setAttribute('aria-pressed', playing);

  const say = n && advice ? `${noteText(written(shown), useFlats())}, ${advice}` : '';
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

function choose(id, tuningIndex) {
  locked = current = null;
  change({ instrument: id, tuning: tuningIndex });
  $('instruments').close();
}

const setA4 = (d) => change({ a4: Math.min(470, Math.max(410, state.a4 + d)) });

$('open-instruments').onclick = () => $('instruments').showModal();
$('open-settings').onclick = () => $('settings').showModal();
$('a4-down').onclick = () => setA4(-1);
$('a4-up').onclick = () => setA4(1);
$('tone').onclick = () => setTone(!playing);
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); };
}

// ---- Microphone lifecycle

const INTRO = $('start-text').textContent;
const PROBLEMS = {
  NotAllowedError: 'The microphone is blocked. Allow it for this site in your browser or phone settings, then try again.',
  NotFoundError: 'No microphone found. Connect one, then try again.',
  NotReadableError: 'Another app is using the microphone. Close it, then try again.',
  NotSupportedError: 'This browser can’t use the microphone here. Open the page over HTTPS in Safari or Chrome.',
};

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function showStart(message = INTRO) {
  text($('start-text'), message);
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
    const ok = await audio.start();
    if (ok) {
      state.allowed = true;
      save();
      $('start').hidden = true;
      root.classList.remove('starting');
      clearReading();
      renderReading();
      keepAwake();
    } else if (!document.hidden) {
      showStart(state.allowed ? 'Tap to start listening.' : INTRO);
    }
  } catch (e) {
    audio.stop();
    showStart(PROBLEMS[e.name] ?? 'The microphone didn’t start. Try again.');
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

let lastFrame = 0, lastDetect = 0, stalledSince = 0;

function listen(now) {
  const buf = audio.read();
  const rate = audio.ctx.sampleRate;
  const heard = detect(buf, rate);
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
      showStart('Listening was interrupted. Tap to continue.');
    }
  }
  field.draw({
    cents: reading?.cents ?? null, live: !!reading?.live, inTune: !!reading?.inTune,
  }, dt);
}

renderControls();
showStart();
if (state.allowed) start(); // Safari may let this through without a tap
requestAnimationFrame(frame);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
