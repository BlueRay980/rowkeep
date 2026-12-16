// Tests for the privacy and integrity guards. Run before pushing, after check-local:
//   node tools/test.mjs
// No dependencies: Node's own test runner, assert and Web Crypto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, cpSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const SCOPE = 'https://example.test/rowkeep/';

// ---------- service worker (W9) ----------
// Runs sw.js in a sandbox with a fake network and cache, and drives its fetch handler.
function loadWorker(network) {
  const listeners = {};
  const stores = {};
  const caches = {
    open: async (name) => {
      const store = (stores[name] ??= new Map());
      return {
        match: async (key) => store.get(typeof key === 'string' ? key : key.url)?.clone(),
        put: async (key, res) => { store.set(typeof key === 'string' ? key : key.url, res); },
        addAll: async () => {},
      };
    },
    keys: async () => Object.keys(stores),
    delete: async (name) => delete stores[name],
    match: async () => undefined,
  };
  const self = {
    location: new URL(SCOPE),
    registration: { scope: SCOPE },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  const sandbox = {
    self, caches, crypto: globalThis.crypto, URL, Response, Request,
    fetch: async (req) => network(typeof req === 'string' ? req : req.url),
    importScripts: (file) => vm.runInContext(read(file), sandbox),
  };
  sandbox.self.ROWKEEP_PINS = undefined;
  vm.createContext(sandbox);
  vm.runInContext(read('sw.js'), sandbox);
  async function get(path) {
    let reply;
    listeners.fetch({ request: new Request(SCOPE + path), respondWith: (p) => { reply = p; } });
    return reply ? await reply : 'passed through';
  }
  return { get, stores, pins: sandbox.self.ROWKEEP_PINS };
}

const READER = 'vendor/tesseract-5.1.1/tesseract.min.js';

test('service worker serves and caches a pinned file whose bytes match', async () => {
  const bytes = readFileSync(join(root, READER));
  const sw = loadWorker(() => new Response(bytes));
  const res = await sw.get(READER);
  assert.equal(res.status, 200);
  assert.equal(sw.stores['rowkeep-vendor-v2'].size, 1);
});

test('service worker refuses, and never caches, a pinned file that was changed', async () => {
  const bytes = Buffer.from(readFileSync(join(root, READER)));
  bytes[100] ^= 1; // one flipped bit
  const sw = loadWorker(() => new Response(bytes));
  const res = await sw.get(READER);
  assert.equal(res.status, 502);
  assert.equal(sw.stores['rowkeep-vendor-v2']?.size ?? 0, 0);
});

test('service worker never caches a vendor file that has no pin', async () => {
  const sw = loadWorker(() => new Response('licence text'));
  assert.equal(await sw.get('vendor/tesseract-5.1.1/LICENSE-tesseract.js-core'), 'passed through');
});

test('app.js loads the text reader with the integrity hash pins.js gives it', () => {
  const pins = loadWorker(() => new Response('')).pins;
  const sri = 'sha256-' + createHash('sha256').update(readFileSync(join(root, READER))).digest('base64');
  const fromPins = 'sha256-' + Buffer.from(pins[READER], 'hex').toString('base64');
  assert.equal(fromPins, sri);
  assert.match(read('app.js'), /el\('script', \{ src: src, integrity: integrity \}\)/);
});

// ---------- protected backups (W7) ----------
function loadBackupCrypto() {
  const sandbox = { self: { crypto: globalThis.crypto }, TextEncoder, TextDecoder, btoa, atob };
  vm.createContext(sandbox);
  vm.runInContext(read('backup-crypto.js'), sandbox);
  return sandbox.self.RowkeepBackup;
}
const RB = loadBackupCrypto();
const PLAIN = JSON.stringify({ version: 1, tables: [{ name: 'Expenses', rows: [{ values: { a: 'Maple Grocery 41.07' } }] }] });

test('a protected backup opens with its passphrase and reveals nothing without it', async () => {
  const text = await RB.encrypt(PLAIN, 'correct horse battery');
  assert.doesNotMatch(text, /Maple|Expenses|41\.07/);
  const env = JSON.parse(text);
  assert.equal(env.format, 'rowkeep-backup-encrypted');
  assert.equal(env.iterations, 600000);
  assert.equal(Buffer.from(env.salt, 'base64').length, 16);
  assert.equal(Buffer.from(env.iv, 'base64').length, 12);
  assert.ok(RB.isEnvelope(env));
  assert.equal(await RB.decrypt(env, 'correct horse battery'), PLAIN);
});

test('two backups of the same data never share a salt, IV or ciphertext', async () => {
  const [a, b] = (await Promise.all([RB.encrypt(PLAIN, 'pass phrase'), RB.encrypt(PLAIN, 'pass phrase')])).map((t) => JSON.parse(t));
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('a wrong passphrase, a changed byte or an edited header all fail to open', async () => {
  const env = JSON.parse(await RB.encrypt(PLAIN, 'correct horse battery'));
  await assert.rejects(RB.decrypt(env, 'wrong horse battery'), /passphrase/);
  const bytes = Buffer.from(env.data, 'base64');
  bytes[0] ^= 1;
  await assert.rejects(RB.decrypt({ ...env, data: bytes.toString('base64') }, 'correct horse battery'), /passphrase/);
  // A different salt of the right length still derives a different key, so the header is bound too.
  const salt = Buffer.from(env.salt, 'base64');
  salt[0] ^= 1;
  await assert.rejects(RB.decrypt({ ...env, salt: salt.toString('base64') }, 'correct horse battery'), /passphrase/);
});

test('a file asking for a weak or huge iteration count is refused before any work', async () => {
  const env = JSON.parse(await RB.encrypt(PLAIN, 'correct horse battery'));
  for (const iterations of [1000, 599999, 1e9, 600000.5, '600000']) {
    await assert.rejects(RB.decrypt({ ...env, iterations }, 'correct horse battery'), /format/);
  }
  await assert.rejects(RB.decrypt({ ...env, iv: 'AAAA' }, 'correct horse battery'), /format/);
  await assert.rejects(RB.decrypt({ ...env, v: 2 }, 'correct horse battery'), /format/);
});

// ---------- check-local fails when a guard is removed ----------
function checkWith(file, change) {
  const dir = mkdtempSync(join(tmpdir(), 'rowkeep-check-'));
  try {
    cpSync(root, dir, { recursive: true, filter: (src) => !src.includes('.git') });
    const path = join(dir, file);
    writeFileSync(path, change(readFileSync(path, 'utf8')));
    return spawnSync(process.execPath, [join(dir, 'tools/check-local.mjs')], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const breaks = [
  ['a link to another site', 'app.js', (s) => s + '\nfetch("https://example.com/x");\n', 'points at another site'],
  ['a CSP that allows another site', 'index.html', (s) => s.replace("connect-src 'self'", "connect-src 'self' https:"), 'CSP connect-src allows'],
  ['a changed pin', 'pins.js', (s) => s.replace(/'a8e2/, "'b8e2"), 'changed (sha256'],
  ['the service worker skipping the hash check', 'sw.js', (s) => s.replace("importScripts('pins.js');", ''), 'sw.js must load pins.js'],
  ['the text reader loaded without integrity', 'app.js', (s) => s.replace('integrity: integrity', 'x: 1'), 'integrity hash'],
  ['the frame guard removed', 'theme.js', (s) => s.replace('window.top !== window.self', 'false'), 'inside a frame'],
  ['the restore size limit removed', 'app.js', (s) => s.replaceAll('MAX_BACKUP_BYTES', 'LIMIT'), 'size limit'],
  ['the background blur removed', 'app.css', (s) => s.replace('body.veiled main', 'body.veiled nav'), 'blur in the background'],
  ['fewer PBKDF2 iterations', 'backup-crypto.js', (s) => s.replace('var ITERATIONS = 600000;', 'var ITERATIONS = 1000;'), '600,000 PBKDF2'],
  ['the clipboard notice removed', 'app.js', (s) => s.replaceAll('copyNoticeSeen', 'seen'), 'other Apple devices'],
];
for (const [label, file, change, mention] of breaks) {
  test(`check-local fails on ${label}`, () => {
    const r = checkWith(file, change);
    assert.notEqual(r.status, 0, 'check-local passed when it should have failed');
    assert.match(r.stdout + r.stderr, new RegExp(mention.replace(/[()]/g, '\\$&')));
  });
}

test('check-local passes on the real files', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/check-local.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
