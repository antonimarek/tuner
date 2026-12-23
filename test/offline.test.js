import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { offlineCopy } from '../scripts/stamp.js';

test('sw.js version matches the app files (if not: npm run stamp)', () => {
  const { stamped, version } = offlineCopy();
  assert.equal(stamped, version);
});

test('every script is in the offline copy', () => {
  const { files } = offlineCopy();
  for (const f of readdirSync(new URL('../js/', import.meta.url))) assert.ok(files.includes(`js/${f}`), f);
});
