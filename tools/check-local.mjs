// Checks that Rowkeep keeps every row and table on the device. Run before pushing:
//   node tools/check-local.mjs
// Fails if an app file points at another site, if the page's security policy is missing or lets
// the page connect elsewhere, or if a pinned third-party file no longer matches its checked hash.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const problems = [];

// 1. No app file may load or reach anything on another site.
const APP_FILES = ['index.html', 'app.js', 'app.css', 'theme.js', 'parse.js', 'pins.js', 'backup-crypto.js', 'sw.js', 'manifest.webmanifest'];
for (const f of APP_FILES) {
  read(f).split('\n').forEach((line, i) => {
    const urls = line.match(/\b(?:https?:|wss?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s'"`)]*/gi) || [];
    for (const u of urls) problems.push(`${f}:${i + 1} points at another site: ${u}`);
  });
}

// 2. The security policy must exist and allow only this site plus on-device blob:/data: URLs.
const html = read('index.html');
const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
if (!m) problems.push('index.html has no Content-Security-Policy');
else {
  const dirs = Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map((d) => [d[0], d.slice(1)]));
  if ((dirs['default-src'] || []).join(' ') !== "'none'") problems.push("CSP default-src must be 'none'");
  const OK = new Set(["'self'", "'none'", 'blob:', 'data:', "'wasm-unsafe-eval'"]);
  for (const [name, values] of Object.entries(dirs)) {
    for (const v of values) if (!OK.has(v)) problems.push(`CSP ${name} allows ${v}`);
  }
  for (const need of ['script-src', 'connect-src', 'form-action', 'base-uri']) {
    if (!dirs[need]) problems.push(`CSP is missing ${need}`);
  }
}
if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push('index.html has an inline <script>; move it to a file');
if (/<style[\s>]/i.test(html)) problems.push('index.html has an inline <style>; move it to app.css');

// 3. Pinned third-party files must match the hashes checked when they were added (vendor/README.md).
// The table lives in pins.js, which the service worker and the app read too, so the three can't drift.
const pinsHost = {};
new Function('self', read('pins.js'))(pinsHost);
const PINNED = pinsHost.ROWKEEP_PINS || {};
if (Object.keys(PINNED).length === 0) problems.push('pins.js defines no pinned files');
const vendorFiles = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? vendorFiles(dir + '/' + e.name) : [dir + '/' + e.name]);
for (const f of vendorFiles('vendor')) {
  if (/\.(js|wasm|gz|woff2?|traineddata)$/.test(f) && !PINNED[f]) problems.push(`${f} is served but not pinned in pins.js`);
}
for (const [f, want] of Object.entries(PINNED)) {
  let got;
  try { got = createHash('sha256').update(readFileSync(join(root, f))).digest('hex'); }
  catch { problems.push(`${f} is missing`); continue; }
  if (got !== want) problems.push(`${f} changed (sha256 ${got})`);
}

// 4. The guards that use the pins, and the others from the 2026-12-16 audit, are still wired in.
const sw = read('sw.js'), app = read('app.js'), theme = read('theme.js');
const need = [
  [/importScripts\('pins\.js'\)/.test(sw), 'sw.js must load pins.js (W9)'],
  [/crypto\.subtle\.digest\('SHA-256'/.test(sw) && /function checked\(/.test(sw), 'sw.js must hash vendor files before caching them (W9)'],
  [/integrity: integrity/.test(app) && /'vendor\/tesseract-5\.1\.1\/tesseract\.min\.js'\)/.test(app), 'app.js must load the text reader with an integrity hash (W9)'],
  [/<script src="pins\.js"><\/script>\s*<script src="backup-crypto\.js"><\/script>\s*<script src="parse\.js"><\/script>\s*<script src="app\.js">/.test(html), 'index.html must load pins.js and backup-crypto.js before app.js'],
  [/var ITERATIONS = (\d+);/.test(read('backup-crypto.js')) && +read('backup-crypto.js').match(/var ITERATIONS = (\d+);/)[1] >= 600000, 'protected backups need at least 600,000 PBKDF2 iterations (W7)'],
  [/copyNoticeSeen/.test(app) && /Universal|other Apple devices/.test(app), 'the first copy must say the clipboard reaches other Apple devices (W6)'],
  [/window\.top !== window\.self/.test(theme) && /ROWKEEP_FRAMED/.test(app), 'theme.js must hide the page inside a frame, and app.js must not start (W5)'],
  [/MAX_BACKUP_BYTES/.test(app) && /UNDO_KEY/.test(app), 'restore must have a size limit and an undo copy (W8)'],
  [/visibilitychange/.test(app) && /body\.veiled main\b[^{]*\{[^}]*blur\(/.test(read('app.css')), 'the tables must blur in the background (W10)'],
];
for (const [ok, what] of need) if (!ok) problems.push(what);

if (problems.length) {
  console.error('Rowkeep locality check FAILED:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`Rowkeep locality check passed: ${APP_FILES.length} app files, CSP, ${Object.keys(PINNED).length} pinned files.`);
