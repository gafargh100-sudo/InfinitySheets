import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
export const keyedHash = (value, secret) => createHmac("sha256", secret).update(value).digest("hex");
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function normaliseEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}
export function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => part.trim().split(/=(.*)/s).slice(0, 2)).filter(([k, v]) => k && v !== undefined).map(([k, v]) => [k, decodeURIComponent(v)]));
}
export function cookie(name, value, { httpOnly = true, maxAge = 0, secure = true, sameSite = "Lax", path = "/" } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; SameSite=${sameSite}; ${httpOnly ? "HttpOnly; " : ""}${secure ? "Secure; " : ""}${maxAge ? `Max-Age=${maxAge}; ` : ""}`;
}
