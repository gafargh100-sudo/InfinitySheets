import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";

export type KeyEnvelope = {
  version: 1;
  kdf: "scrypt";
  salt: string;
  N: number;
  r: number;
  p: number;
  nonce: string;
  wrappedKey: string;
};
export type EncryptedObject = { version: 1; algorithm: "xchacha20-poly1305"; nonce: string; ciphertext: string };
export type VaultBackup = { version: 1; keyEnvelope: KeyEnvelope; recoveryEnvelope: { nonce: string; wrappedKey: string }; recoveryKey: string };
export type CreatedVault = { backup: VaultBackup; dataKey: Uint8Array };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const N = 2 ** 16;
const r = 8;
const p = 1;
const maxmem = 128 * r * (N + p + 2) + 4096;
const b64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const unb64 = (value: string) => {
  const normal = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normal + "=".repeat((4 - normal.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

async function derive(secret: string, salt: Uint8Array) {
  if (secret.length < 12) throw new Error("Use an encryption passphrase of at least 12 characters.");
  return scryptAsync(secret, salt, { N, r, p, dkLen: 32, maxmem });
}
function frame(plaintext: Uint8Array, aad: Uint8Array) {
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, aad.length, false);
  const framed = new Uint8Array(4 + aad.length + plaintext.length);
  framed.set(header, 0);
  framed.set(aad, 4);
  framed.set(plaintext, 4 + aad.length);
  return framed;
}
function unframe(framed: Uint8Array, aad: Uint8Array) {
  if (framed.length < 4) throw new Error("Invalid encrypted payload.");
  const aadLength = new DataView(framed.buffer, framed.byteOffset, framed.byteLength).getUint32(0, false);
  if (aadLength !== aad.length || framed.length < 4 + aadLength) throw new Error("Encrypted payload context mismatch.");
  for (let i = 0; i < aad.length; i++) if (framed[4 + i] !== aad[i]) throw new Error("Encrypted payload context mismatch.");
  return framed.slice(4 + aadLength);
}
function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array) {
  const nonce = randomBytes(24);
  const ciphertext = xchacha20poly1305(key, nonce).encrypt(frame(plaintext, aad));
  return { nonce: b64(nonce), ciphertext: b64(ciphertext) };
}
function open(key: Uint8Array, nonce: string, ciphertext: string, aad: Uint8Array) {
  const clear = xchacha20poly1305(key, unb64(nonce)).decrypt(unb64(ciphertext));
  return unframe(clear, aad);
}

export async function createVault(passphrase: string): Promise<CreatedVault> {
  const dataKey = randomBytes(32);
  const salt = randomBytes(16);
  const wrappingKey = await derive(passphrase, salt);
  const aad = encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1");
  const wrapped = seal(wrappingKey, dataKey, aad);
  const recoveryBytes = randomBytes(32);
  const recoveryKey = b64(recoveryBytes);
  const recoveryWrapped = seal(recoveryBytes, dataKey, aad);
  wrappingKey.fill(0);
  recoveryBytes.fill(0);
  return {
    backup: {
      version: 1,
      keyEnvelope: { version: 1, kdf: "scrypt", salt: b64(salt), N, r, p, nonce: wrapped.nonce, wrappedKey: wrapped.ciphertext },
      recoveryEnvelope: { nonce: recoveryWrapped.nonce, wrappedKey: recoveryWrapped.ciphertext },
      recoveryKey
    },
    dataKey
  };
}

export async function unlockVault(passphrase: string, envelope: KeyEnvelope): Promise<Uint8Array> {
  if (envelope.version !== 1 || envelope.kdf !== "scrypt" || envelope.N !== N || envelope.r !== r || envelope.p !== p) throw new Error("Unsupported vault key format.");
  const key = await derive(passphrase, unb64(envelope.salt));
  try { return open(key, envelope.nonce, envelope.wrappedKey, encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1")); }
  finally { key.fill(0); }
}
export async function recoverVault(recoveryKey: string, envelope: VaultBackup["recoveryEnvelope"]): Promise<Uint8Array> {
  const key = unb64(recoveryKey.trim());
  if (key.length !== 32) throw new Error("Invalid recovery key.");
  try { return open(key, envelope.nonce, envelope.wrappedKey, encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1")); }
  finally { key.fill(0); }
}
export async function encryptWorkspaceObject(dataKey: Uint8Array, objectId: string, value: unknown): Promise<EncryptedObject> {
  if (dataKey.length !== 32 || !/^[a-zA-Z0-9_-]{1,128}$/.test(objectId)) throw new Error("Invalid encryption key or object identifier.");
  const sealed = seal(dataKey, encoder.encode(JSON.stringify(value)), encoder.encode("INFINITY-SHEETS-OBJECT-v1:" + objectId));
  return { version: 1, algorithm: "xchacha20-poly1305", nonce: sealed.nonce, ciphertext: sealed.ciphertext };
}
export async function decryptWorkspaceObject<T>(dataKey: Uint8Array, objectId: string, value: EncryptedObject): Promise<T> {
  if (value.version !== 1 || value.algorithm !== "xchacha20-poly1305") throw new Error("Unsupported encrypted object format.");
  const plaintext = open(dataKey, value.nonce, value.ciphertext, encoder.encode("INFINITY-SHEETS-OBJECT-v1:" + objectId));
  return JSON.parse(decoder.decode(plaintext)) as T;
}
export async function encryptLegacyExport(dataKey: Uint8Array, objectId: string, legacyJson: string): Promise<EncryptedObject> {
  return encryptWorkspaceObject(dataKey, objectId, JSON.parse(legacyJson) as unknown);
}
