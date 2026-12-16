// Checks that Rowkeep keeps every row and table on the device. Run before pushing:
//   node tools/check-local.mjs
// Fails if an app file points at another site, if the page's security policy is missing or lets
// the page connect elsewhere, or if a pinned third-party file no longer matches its checked hash.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const problems = [];

// 1. No app file may load or reach anything on another site.
const APP_FILES = ['index.html', 'app.js', 'app.css', 'theme.js', 'parse.js', 'sw.js', 'manifest.webmanifest'];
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
const PINNED = {
  'vendor/tesseract-5.1.1/tesseract.min.js': 'a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8',
  'vendor/tesseract-5.1.1/worker.min.js': 'aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc',
  'vendor/tesseract-5.1.1/tesseract-core-simd-lstm.wasm.js': 'ce20eda9533cbed1e6c2b4276fbae1e0adc61b6754b5513084be601787b457cf',
  'vendor/tesseract-5.1.1/tesseract-core-lstm.wasm.js': '8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa',
  'vendor/tesseract-5.1.1/lang/eng.traineddata.gz': '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',
  'vendor/fonts/space-grotesk-latin-500-normal.woff2': '1b1a8131d9edf975d9decee81e2f2bf504812f7a4f498e5500f28a613e22e64c',
  'vendor/fonts/space-grotesk-latin-700-normal.woff2': '35f8aec56cfd5cbfdb03cc68733a54a0b05bb3617ffcd5fd332badc0b045ca55'
};
for (const [f, want] of Object.entries(PINNED)) {
  let got;
  try { got = createHash('sha256').update(readFileSync(join(root, f))).digest('hex'); }
  catch { problems.push(`${f} is missing`); continue; }
  if (got !== want) problems.push(`${f} changed (sha256 ${got})`);
}

if (problems.length) {
  console.error('Rowkeep locality check FAILED:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`Rowkeep locality check passed: ${APP_FILES.length} app files, CSP, ${Object.keys(PINNED).length} pinned files.`);
