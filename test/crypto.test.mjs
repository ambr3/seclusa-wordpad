import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "static", "js");

const win = { crypto: webcrypto };
new Function("window", readFileSync(join(jsDir, "crypto.js"), "utf8"))(win);
const { WordCrypto: Crypto } = win;

test("encrypted files round-trip with the right passphrase", async () => {
  const payload = { app: "seclusa-wordpad", version: 1, title: "Secret", html: "<p>Hello</p>" };
  const file = await Crypto.encrypt(payload, "a long passphrase 123");
  assert.ok(file instanceof Uint8Array);
  assert.deepEqual(Array.from(file.slice(0, 4)), [0x53, 0x57, 0x50, 0x31]);

  const back = await Crypto.decrypt(file, "a long passphrase 123");
  assert.deepEqual(back, payload);
});

test("a wrong passphrase is reported, not returned as junk", async () => {
  const payload = { app: "seclusa-wordpad", version: 1, title: "Secret", html: "<p>Hi</p>" };
  const file = await Crypto.encrypt(payload, "correct horse battery");
  await assert.rejects(
    () => Crypto.decrypt(file, "wronghorsebattery"),
    (error) => error.code === "bad-passphrase"
  );
});

test("a damaged header is rejected before key derivation", async () => {
  const bad = new Uint8Array([0, 1, 2, 3, 4, 5]);
  await assert.rejects(
    () => Crypto.decrypt(bad, "anything"),
    (error) => error.code === "bad-format"
  );
});

test("a missing IV-length byte is a bad format, not a wrong passphrase", async () => {
  const file = await Crypto.encrypt({ html: "<p>Hi</p>" }, "a long passphrase 123");
  const truncated = file.slice(0, 11 + file[10]);
  await assert.rejects(
    () => Crypto.decrypt(truncated, "a long passphrase 123"),
    (error) => error.code === "bad-format"
  );
});
