import test from "node:test";
import assert from "node:assert/strict";
import { normaliseEmail, parseCookies, safeEqual, sha256, keyedHash } from "./security.mjs";

test("email normalisation rejects malformed and oversized addresses", () => {
  assert.equal(normaliseEmail("  USER@Example.com "), "user@example.com");
  assert.equal(normaliseEmail("bad address"), null);
  assert.equal(normaliseEmail("x".repeat(250) + "@a.com"), null);
});
test("cookie parser handles multiple cookies and encoded values", () => {
  assert.deepEqual(parseCookies("a=hello; b=two%20words"), { a: "hello", b: "two words" });
});
test("constant-time comparison rejects unequal values", () => {
  assert.equal(safeEqual("same", "same"), true);
  assert.equal(safeEqual("same", "different"), false);
  assert.equal(safeEqual("", "x"), false);
});
test("session and OTP hashes are deterministic but keyed OTP hash is secret-specific", () => {
  assert.equal(sha256("token"), sha256("token"));
  assert.notEqual(keyedHash("123456", "secret-a"), keyedHash("123456", "secret-b"));
});
