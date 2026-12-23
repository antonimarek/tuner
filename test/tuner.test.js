import test from 'node:test';
import assert from 'node:assert/strict';
import { createPitchDetector, WINDOW } from '../js/pitch.js';
import { INSTRUMENTS, freqToMidi, midiToFreq, nearestString, noteText, parseNote } from '../js/music.js';
import { InTuneGate, PitchTracker } from '../js/tracker.js';

const cents = (a, b) => 1200 * Math.log2(a / b);

function random(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

function tone(freq, rate, { harmonics = [1, 0.6, 0.4, 0.25, 0.12], noise = 0, gain = 0.1 } = {}) {
  const rnd = random(42);
  return Float32Array.from({ length: WINDOW }, (_, i) => {
    let s = 0;
    harmonics.forEach((h, k) => {
      if (freq * (k + 1) < rate / 2) s += h * Math.sin((2 * Math.PI * freq * (k + 1) * i) / rate + k);
    });
    return gain * (s + noise * rnd());
  });
}

const detect = createPitchDetector();

for (const rate of [44100, 48000]) {
  test(`every preset string, sharp and flat, within 1 cent at ${rate} Hz`, () => {
    for (const { name, tunings } of INSTRUMENTS) for (const tuning of tunings) for (const s of tuning.strings) {
      for (const off of [-0.37, 0, 0.21]) {
        const f = midiToFreq(s + off);
        const r = detect(tone(f, rate, { noise: 0.05 }), rate);
        assert.ok(r && Math.abs(cents(r.freq, f)) < 1, `${name} ${noteText(s)} ${off}: ${r?.freq} vs ${f}`);
      }
    }
  });
}

test('high notes up to C8', () => {
  for (let m = 72; m <= 108; m++) {
    const f = midiToFreq(m + 0.13);
    const r = detect(tone(f, 48000), 48000);
    assert.ok(r && Math.abs(cents(r.freq, f)) < 1, `${noteText(m)}: ${r?.freq} vs ${f}`);
  }
});

test('low strings with the fundamental almost missing', () => {
  for (const n of ['B0', 'E1', 'A1', 'E2']) {
    const f = midiToFreq(parseNote(n));
    const r = detect(tone(f, 48000, { harmonics: [0.02, 0.5, 1, 0.7, 0.5, 0.3] }), 48000);
    assert.ok(r && Math.abs(cents(r.freq, f)) < 1, `${n}: ${r?.freq} vs ${f}`);
  }
});

test('silence, hiss and very quiet sound give no note', () => {
  assert.equal(detect(new Float32Array(WINDOW), 48000), null);
  assert.equal(detect(tone(440, 48000, { harmonics: [0], noise: 1 }), 48000), null);
  assert.equal(detect(tone(440, 48000, { gain: 0.0005 }), 48000), null);
});

test('note names, octaves and reference pitch', () => {
  assert.equal(parseNote('A4'), 69);
  assert.equal(parseNote('B0'), 23);
  assert.equal(noteText(61), 'C♯4');
  assert.equal(noteText(61, true), 'D♭4');
  assert.ok(Math.abs(freqToMidi(432, 432) - 69) < 1e-9);
  assert.ok(Math.abs(midiToFreq(40) - 82.407) < 0.001);
});

test('Polish and German names: H for B, B for B flat', () => {
  assert.equal(noteText(59, false, true), 'H3');
  assert.equal(noteText(58, true, true), 'B3');
  assert.equal(noteText(58, false, true), 'A♯3');
  assert.equal(noteText(59, false, false), 'B3');
});

test('nearest string', () => {
  const guitar = INSTRUMENTS.find((i) => i.id === 'guitar').tunings[0].strings;
  assert.equal(nearestString(parseNote('D2'), guitar), 0);
  assert.equal(nearestString(parseNote('F4'), guitar), 5);
});

test('tracker ignores a one-frame octave slip but follows a new note', () => {
  const t = new PitchTracker();
  let now = 0;
  const push = (m) => t.push(m, (now += 33));
  for (let i = 0; i < 10; i++) push(40);
  push(52);
  assert.ok(Math.abs(push(40).midi - 40) < 0.01);
  push(45); push(45);
  assert.equal(push(45).midi, 45);
  assert.equal(t.push(null, now + 100).midi, 45);
  assert.equal(t.push(null, now + 2000), null);
});

test('in-tune gate has hysteresis and needs a held note', () => {
  const g = new InTuneGate();
  assert.equal(g.push('a', 5, 0).inTune, false);
  assert.deepEqual(g.push('a', 2, 10), { inTune: true, confirmed: false });
  assert.equal(g.push('a', 5, 300).inTune, true);
  assert.equal(g.push('a', 4, 600).confirmed, true);
  assert.equal(g.push('a', 7, 700).inTune, false);
  g.push('a', 0, 800);
  assert.equal(g.push('b', 5, 900).inTune, false);
});
