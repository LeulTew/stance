// Writes the built JS, CSS and fonts into dist/sw.js so the app works offline after first load.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = fs.readdirSync(dist + 'assets').filter((f) => /\.(js|css|woff2)$/.test(f)).map((f) => `/assets/${f}`);
const hash = crypto.createHash('sha1').update(files.join()).digest('hex').slice(0, 10);
const sw = fs.readFileSync(dist + 'sw.js', 'utf8')
  .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files)};`)
  .replace("const CACHE = 'stance-dev';", `const CACHE = 'stance-${hash}';`);
fs.writeFileSync(dist + 'sw.js', sw);
console.log(`[sw] precached ${files.length} files as stance-${hash}`);
