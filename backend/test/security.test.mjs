import test from "node:test";
import assert from "node:assert/strict";
import {
  randomToken,
  sha256,
  keyedHash,
  safeEqual,
  normaliseEmail,
  parseCookies,
  cookie,
} from "../src/security.mjs";

test("randomToken returns URL-safe cryptographic tokens of the requested byte length", () => {
  const token = randomToken(32);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(token, "base64url").length, 32);
  assert.notEqual(token, randomToken(32));
});

test("sha256 produces the expected digest", () => {
  assert.equal(
    sha256("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("keyedHash is deterministic and secret-dependent", () => {
  assert.equal(keyedHash("token", "secret"), keyedHash("token", "secret"));
  assert.notEqual(keyedHash("token", "secret"), keyedHash("token", "other"));
  assert.notEqual(keyedHash("other", "secret"), keyedHash("token", "secret"));
});

test("safeEqual accepts equal strings and rejects mismatches and non-strings", () => {
  assert.equal(safeEqual("same", "same"), true);
  assert.equal(safeEqual("same", "diff"), false);
  assert.equal(safeEqual("short", "longer"), false);
  assert.equal(safeEqual(null, "same"), false);
});

test("normaliseEmail trims and lowercases valid addresses", () => {
  assert.equal(normaliseEmail("  USER@Example.COM "), "user@example.com");
  assert.equal(normaliseEmail("not-an-email"), null);
  assert.equal(normaliseEmail("a@b"), null);
  assert.equal(normaliseEmail("x".repeat(250) + "@example.com"), null);
  assert.equal(normaliseEmail(null), null);
});

test("parseCookies parses cookie pairs without losing embedded equals signs", () => {
  assert.deepEqual(parseCookies("a=one; b=two%20words; c=x%3Dy"), {
    a: "one",
    b: "two words",
    c: "x=y",
  });
});

test("cookie applies secure defaults and explicit browser attributes", () => {
  assert.equal(
    cookie("session", "abc"),
    "session=abc; Path=/; SameSite=Lax; HttpOnly; Secure; ",
  );
  assert.equal(
    cookie("csrf", "abc", { httpOnly: false, secure: false, maxAge: 60 }),
    "csrf=abc; Path=/; SameSite=Lax; Max-Age=60; ",
  );
});
