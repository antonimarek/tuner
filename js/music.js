const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export const freqToMidi = (freq, a4 = 440) => 69 + 12 * Math.log2(freq / a4);
export const midiToFreq = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);

/** With `h`, B natural is called H and B flat is called B, as in Poland and Germany. */
export function noteName(midi, flats = false, h = false) {
  let n = (flats ? FLATS : SHARPS)[((midi % 12) + 12) % 12];
  if (h && n[0] === 'B') n = n === 'B' ? 'H' : 'B';
  return { letter: n[0], accidental: n.slice(1), octave: Math.floor(midi / 12) - 1 };
}

export function noteText(midi, flats, h) {
  const n = noteName(midi, flats, h);
  return n.letter + n.accidental + n.octave;
}

/** 'F#2' or 'Eb3' to a MIDI number. */
export function parseNote(s) {
  const [, letter, acc, octave] = /^([A-G])([#b]?)(-?\d)$/.exec(s);
  const shift = acc === '#' ? 1 : acc === 'b' ? -1 : 0;
  return SHARPS.indexOf(letter) + shift + (Number(octave) + 1) * 12;
}

/** Index of the string closest in pitch. */
export function nearestString(midi, strings) {
  let best = 0;
  strings.forEach((s, i) => {
    if (Math.abs(midi - s) < Math.abs(midi - strings[best])) best = i;
  });
  return best;
}

const t = (name, notes) => ({ name, strings: notes.split(' ').map(parseNote), flats: /[A-G]b/.test(notes) });

export const INSTRUMENTS = [
  { id: 'chromatic', name: 'Any instrument', note: 'Every note: wind, brass, piano, voice', tunings: [] },
  { id: 'guitar', name: 'Guitar', tunings: [
    t('Standard', 'E2 A2 D3 G3 B3 E4'),
    t('Drop D', 'D2 A2 D3 G3 B3 E4'),
    t('Half step down', 'Eb2 Ab2 Db3 Gb3 Bb3 Eb4'),
    t('Full step down', 'D2 G2 C3 F3 A3 D4'),
    t('Drop C', 'C2 G2 C3 F3 A3 D4'),
    t('DADGAD', 'D2 A2 D3 G3 A3 D4'),
    t('Open G', 'D2 G2 D3 G3 B3 D4'),
    t('Open D', 'D2 A2 D3 F#3 A3 D4'),
    t('Open E', 'E2 B2 E3 G#3 B3 E4'),
  ] },
  { id: 'oud', name: 'Oud', tunings: [
    t('Arabic', 'C2 F2 A2 D3 G3 C4'),
    t('Arabic, low D', 'D2 G2 A2 D3 G3 C4'),
    t('Turkish', 'C#2 F#2 B2 E3 A3 D4'),
    t('Turkish, low E', 'E2 A2 B2 E3 A3 D4'),
    t('High F', 'F2 A2 D3 G3 C4 F4'),
    t('7-course', 'C2 F2 A2 D3 G3 C4 F4'),
  ] },
  { id: 'guitar7', name: '7-string guitar', tunings: [
    t('Standard', 'B1 E2 A2 D3 G3 B3 E4'),
    t('Drop A', 'A1 E2 A2 D3 G3 B3 E4'),
  ] },
  { id: 'bass', name: 'Bass', tunings: [
    t('Standard', 'E1 A1 D2 G2'),
    t('Drop D', 'D1 A1 D2 G2'),
    t('Half step down', 'Eb1 Ab1 Db2 Gb2'),
    t('5-string', 'B0 E1 A1 D2 G2'),
    t('6-string', 'B0 E1 A1 D2 G2 C3'),
  ] },
  { id: 'ukulele', name: 'Ukulele', tunings: [
    t('Standard', 'G4 C4 E4 A4'),
    t('Low G', 'G3 C4 E4 A4'),
    t('Baritone', 'D3 G3 B3 E4'),
  ] },
  { id: 'violin', name: 'Violin', tunings: [t('Standard', 'G3 D4 A4 E5')] },
  { id: 'viola', name: 'Viola', tunings: [t('Standard', 'C3 G3 D4 A4')] },
  { id: 'cello', name: 'Cello', tunings: [t('Standard', 'C2 G2 D3 A3')] },
  { id: 'doublebass', name: 'Double bass', tunings: [
    t('Orchestral', 'E1 A1 D2 G2'),
    t('Solo', 'F#1 B1 E2 A2'),
  ] },
  { id: 'mandolin', name: 'Mandolin', tunings: [t('Standard', 'G3 D4 A4 E5')] },
  { id: 'banjo', name: 'Banjo', tunings: [
    t('Open G', 'G4 D3 G3 B3 D4'),
    t('Double C', 'G4 C3 G3 C4 D4'),
    t('Tenor', 'C3 G3 D4 A4'),
  ] },
  { id: 'bouzouki', name: 'Bouzouki', tunings: [
    t('Greek', 'C3 F3 A3 D4'),
    t('Irish', 'G2 D3 A3 D4'),
  ] },
];

// Semitones from sounding pitch up to written pitch.
export const TRANSPOSITIONS = [
  { name: 'C', semitones: 0 },
  { name: 'B♭', semitones: 2 },
  { name: 'E♭', semitones: 9 },
  { name: 'F', semitones: 7 },
];
