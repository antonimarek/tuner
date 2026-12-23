// Writes the offline copy's version into sw.js. Run after changing any app file.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root));

export function offlineCopy() {
  const sw = read('sw.js').toString();
  const files = [.../const FILES = \[([^\]]*)\]/.exec(sw)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const hash = createHash('sha256').update(sw.replace(/const VERSION = '.*'/, ''));
  for (const f of files) hash.update(f).update(read(f === './' ? 'index.html' : f));
  return { sw, files, stamped: /const VERSION = '(.*)'/.exec(sw)[1], version: hash.digest('hex').slice(0, 12) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { sw, version } = offlineCopy();
  writeFileSync(new URL('sw.js', root), sw.replace(/const VERSION = '.*'/, `const VERSION = '${version}'`));
  console.log(version);
}
