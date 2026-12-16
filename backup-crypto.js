/* Passphrase-protected backups (security audit W7, 2026-12-16).

   The backup's JSON is encrypted on the device with AES-GCM-256. The key comes from the passphrase
   through PBKDF2-SHA-256 with 600,000 iterations and a random 16-byte salt; each backup gets a
   random 12-byte IV. The file is a small JSON envelope, so restore can recognise it. Its header
   (format, version, iterations, salt, IV) is bound to the ciphertext as additional data, so a file
   whose header was edited, for example to lower the iteration count, fails to open.

   Nothing here touches the network or stores the passphrase. Without the passphrase the backup
   can't be opened, by anyone, including Rowkeep. */
(function (root) {
  'use strict';
  var FORMAT = 'rowkeep-backup-encrypted';
  var VERSION = 1;
  var ITERATIONS = 600000;
  // Bounds on what a file may ask for: low enough counts are weak, huge ones would hang the phone.
  var MIN_ITERATIONS = 600000;
  var MAX_ITERATIONS = 10000000;
  var subtle = root.crypto && root.crypto.subtle;
  var utf8 = new TextEncoder();

  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function header(iterations, salt, iv) {
    return utf8.encode([FORMAT, VERSION, 'PBKDF2-SHA-256', iterations, salt, iv, 'AES-GCM-256'].join('|'));
  }
  function deriveKey(passphrase, salt, iterations) {
    return subtle.importKey('raw', utf8.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations },
          base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }

  function isEnvelope(v) {
    return !!v && typeof v === 'object' && v.format === FORMAT;
  }

  /** Encrypts a string; resolves to the envelope as JSON text. */
  function encrypt(plaintext, passphrase) {
    if (!subtle) return Promise.reject(new Error('This browser has no Web Crypto.'));
    var salt = root.crypto.getRandomValues(new Uint8Array(16));
    var iv = root.crypto.getRandomValues(new Uint8Array(12));
    var saltB64 = toB64(salt), ivB64 = toB64(iv);
    return deriveKey(passphrase, salt, ITERATIONS).then(function (key) {
      return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: header(ITERATIONS, saltB64, ivB64) },
        key, utf8.encode(plaintext));
    }).then(function (data) {
      return JSON.stringify({
        format: FORMAT, v: VERSION, kdf: 'PBKDF2-SHA-256', iterations: ITERATIONS,
        salt: saltB64, iv: ivB64, cipher: 'AES-GCM-256', data: toB64(new Uint8Array(data))
      });
    });
  }

  /** Decrypts an envelope object; resolves to the original string. */
  function decrypt(env, passphrase) {
    if (!subtle) return Promise.reject(new Error('This browser has no Web Crypto.'));
    var salt, iv, data;
    try {
      if (!isEnvelope(env) || env.v !== VERSION || env.kdf !== 'PBKDF2-SHA-256' || env.cipher !== 'AES-GCM-256') throw 0;
      if (typeof env.iterations !== 'number' || env.iterations % 1 !== 0 ||
          env.iterations < MIN_ITERATIONS || env.iterations > MAX_ITERATIONS) throw 0;
      salt = fromB64(env.salt); iv = fromB64(env.iv); data = fromB64(env.data);
      if (salt.length !== 16 || iv.length !== 12 || data.length < 16) throw 0;
    } catch (e) {
      return Promise.reject(new Error('format'));
    }
    return deriveKey(passphrase, salt, env.iterations).then(function (key) {
      return subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: header(env.iterations, env.salt, env.iv) }, key, data);
    }).then(function (plain) {
      return new TextDecoder().decode(plain);
    }, function () {
      throw new Error('passphrase'); // wrong passphrase, or the file was changed
    });
  }

  root.RowkeepBackup = { encrypt: encrypt, decrypt: decrypt, isEnvelope: isEnvelope, ITERATIONS: ITERATIONS };
})(self);
