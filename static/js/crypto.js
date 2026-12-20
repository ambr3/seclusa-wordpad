/*
 * Seclusa WordPad — encrypted save files.
 *
 * Format (all integers big-endian):
 *
 *   4 bytes  magic "SWP1"
 *   1 byte   format version (1)
 *   1 byte   KDF id (1 = PBKDF2-HMAC-SHA256)
 *   4 bytes  iteration count
 *   1 byte   salt length, then salt bytes
 *   1 byte   IV length, then IV bytes
 *   n bytes  AES-256-GCM ciphertext, auth tag appended by Web Crypto
 *
 * The plaintext is the same JSON object used by the plain .json save. Nothing
 * here stores the passphrase, and there is deliberately no key recovery.
 */
(function () {
  "use strict";

  var MAGIC = [0x53, 0x57, 0x50, 0x31];
  var VERSION = 1;
  var KDF_PBKDF2 = 1;
  var ITERATIONS = 600000;

  function subtle() {
    return window.crypto && window.crypto.subtle ? window.crypto.subtle : null;
  }

  function isAvailable() {
    return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues);
  }

  function bytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    throw new FileShapeError();
  }

  function FileShapeError() {
    var err = new Error("bad-format");
    err.code = "bad-format";
    return err;
  }

  function PassphraseError() {
    var err = new Error("bad-passphrase");
    err.code = "bad-passphrase";
    return err;
  }

  function concat(parts) {
    var total = 0;
    for (var i = 0; i < parts.length; i++) total += parts[i].length;
    var out = new Uint8Array(total);
    var offset = 0;
    for (var j = 0; j < parts.length; j++) {
      out.set(parts[j], offset);
      offset += parts[j].length;
    }
    return out;
  }

  function u32(value) {
    return new Uint8Array([
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff
    ]);
  }

  function readU32(source, offset) {
    if (offset + 4 > source.length) throw new FileShapeError();
    return (
      ((source[offset] & 0xff) << 24) |
      ((source[offset + 1] & 0xff) << 16) |
      ((source[offset + 2] & 0xff) << 8) |
      (source[offset + 3] & 0xff)
    ) >>> 0;
  }

  function deriveKey(passphrase, salt, iterations) {
    var api = subtle();
    if (!api) throw new Error("unavailable");
    var enc = new TextEncoder();
    return api.importKey(
      "raw",
      enc.encode(passphrase),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    ).then(function (baseKey) {
      return api.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
    });
  }

  function encrypt(payload, passphrase) {
    if (!isAvailable()) return Promise.reject(new Error("unavailable"));
    var api = subtle();
    var salt = window.crypto.getRandomValues(new Uint8Array(16));
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    var data = new TextEncoder().encode(JSON.stringify(payload));

    return deriveKey(passphrase, salt, ITERATIONS).then(function (key) {
      return api.encrypt({ name: "AES-GCM", iv: iv }, key, data);
    }).then(function (ciphertext) {
      return concat([
        new Uint8Array(MAGIC),
        new Uint8Array([VERSION, KDF_PBKDF2]),
        u32(ITERATIONS),
        new Uint8Array([salt.length]),
        salt,
        new Uint8Array([iv.length]),
        iv,
        new Uint8Array(ciphertext)
      ]);
    });
  }

  function decrypt(source, passphrase) {
    if (!isAvailable()) return Promise.reject(new Error("unavailable"));
    var input = bytes(source);

    for (var i = 0; i < MAGIC.length; i++) {
      if (input[i] !== MAGIC[i]) return Promise.reject(new FileShapeError());
    }
    if (input.length < 14) return Promise.reject(new FileShapeError());
    if (input[4] !== VERSION || input[5] !== KDF_PBKDF2) {
      var unsupported = new Error("unsupported-version");
      unsupported.code = "unsupported-version";
      return Promise.reject(unsupported);
    }

    var iterations = readU32(input, 6);
    if (iterations < 10000 || iterations > 5000000) return Promise.reject(new FileShapeError());

    var saltLength = input[10];
    if (saltLength < 8 || saltLength > 64 || input.length <= 11 + saltLength) {
      return Promise.reject(new FileShapeError());
    }
    var ivLength = input[11 + saltLength];
    if (ivLength < 8 || ivLength > 64) return Promise.reject(new FileShapeError());

    var salt = input.slice(11, 11 + saltLength);
    var iv = input.slice(12 + saltLength, 12 + saltLength + ivLength);
    var ciphertext = input.slice(12 + saltLength + ivLength);
    if (ciphertext.length < 16) return Promise.reject(new FileShapeError());

    return deriveKey(passphrase, salt, iterations).then(function (key) {
      return subtle().decrypt({ name: "AES-GCM", iv: iv }, key, ciphertext);
    }).then(function (plain) {
      var text = new TextDecoder().decode(plain);
      return JSON.parse(text);
    }).catch(function (error) {
      if (error && error.code) throw error;
      if (error instanceof SyntaxError) throw new FileShapeError();
      throw new PassphraseError();
    });
  }

  window.WordCrypto = {
    encrypt: encrypt,
    decrypt: decrypt,
    isAvailable: isAvailable,
    iterations: ITERATIONS
  };
})();
