import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUAGES, deviceLanguage, translator } from '../js/i18n.js';

test('every text used by the page exists in every language', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const keys = [...read('index.html').matchAll(/data-t="(\w+)"/g), ...read('js/app.js').matchAll(/tr\.t\('(\w+)'/g)].map((m) => m[1]);
  const more = ['intro', 'tapToStart', 'interrupted', 'failed', 'playNote', 'playString', 'inTune', 'up', 'down', 'sharps', 'flats', 'on', 'off', 'low', 'normal', 'high',
    'NotAllowedError', 'NotFoundError', 'NotReadableError', 'NotSupportedError'];
  for (const { id } of LANGUAGES) for (const k of [...keys, ...more]) {
    assert.equal(typeof translator(id).t(k, 'A4'), 'string', `${id}: ${k}`);
  }
});

test('plurals, decimals and device language', () => {
  const pl = translator('pl'), en = translator('en');
  assert.deepEqual([1, 3, 5, 22].map(pl.cents), ['cent', 'centy', 'centów', 'centy']);
  assert.deepEqual([0, 1, 2].map(en.cents), ['cents', 'cent', 'cents']);
  assert.equal(pl.hz(108.61), '108,6 Hz');
  assert.equal(deviceLanguage(['pl-PL', 'en-US']), 'pl');
  assert.equal(deviceLanguage(['de-DE']), 'en');
});
