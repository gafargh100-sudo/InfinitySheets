import sodium from "libsodium-wrappers-sumo";

export type KeyEnvelope = { version: 1; kdf: "argon2id"; salt: string; opsLimit: number; memLimit: number; nonce: string; wrappedKey: string };
export type EncryptedObject = { version: 1; algorithm: "xchacha20-poly1305"; nonce: string; ciphertext: string };
export type VaultBackup = { version: 1; keyEnvelope: KeyEnvelope; recoveryEnvelope: { nonce: string; wrappedKey: string }; recoveryKey: string };
export type CreatedVault = { backup: VaultBackup; dataKey: Uint8Array };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const b64 = (bytes: Uint8Array) => sodium.to_base64(bytes, sodium.base64_variants.URLSAFE_NO_PADDING);
const unb64 = (value: string) => sodium.from_base64(value, sodium.base64_variants.URLSAFE_NO_PADDING);
let opsLimit = 0;
let memLimit = 0;

async function ready() { await sodium.ready; opsLimit = sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE; memLimit = sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE; }
async function derive(secret: string, salt: Uint8Array, ops = opsLimit, memory = memLimit) {
  if (secret.length < 12) throw new Error("Use an encryption passphrase of at least 12 characters.");
  return sodium.crypto_pwhash(32, secret, salt, ops, memory, sodium.crypto_pwhash_ALG_ARGON2ID13);
}
function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array) {
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, aad, null, nonce, key);
  return { nonce: b64(nonce), ciphertext: b64(ciphertext) };
}
function open(key: Uint8Array, nonce: string, ciphertext: string, aad: Uint8Array) {
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, unb64(ciphertext), aad, unb64(nonce), key);
}

export async function createVault(passphrase: string): Promise<CreatedVault> {
  await ready();
  const dataKey = sodium.randombytes_buf(32);
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const wrappingKey = await derive(passphrase, salt);
  const aad = encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1");
  const wrapped = seal(wrappingKey, dataKey, aad);
  const recoveryBytes = sodium.randombytes_buf(32);
  const recoveryKey = b64(recoveryBytes);
  const recoveryWrapped = seal(recoveryBytes, dataKey, aad);
  sodium.memzero(wrappingKey);
  sodium.memzero(recoveryBytes);
  return { backup: { version: 1, keyEnvelope: { version: 1, kdf: "argon2id", salt: b64(salt), opsLimit, memLimit, nonce: wrapped.nonce, wrappedKey: wrapped.ciphertext }, recoveryEnvelope: { nonce: recoveryWrapped.nonce, wrappedKey: recoveryWrapped.ciphertext }, recoveryKey }, dataKey };
}

export async function unlockVault(passphrase: string, envelope: KeyEnvelope): Promise<Uint8Array> {
  await ready();
  if (envelope.version !== 1 || envelope.kdf !== "argon2id" || envelope.opsLimit !== opsLimit || envelope.memLimit !== memLimit) throw new Error("Unsupported vault key format.");
  const salt = unb64(envelope.salt);
  const key = await derive(passphrase, salt);
  try { return open(key, envelope.nonce, envelope.wrappedKey, encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1")); }
  finally { sodium.memzero(key); }
}
export async function recoverVault(recoveryKey: string, envelope: VaultBackup["recoveryEnvelope"]): Promise<Uint8Array> {
  await ready();
  const key = unb64(recoveryKey.trim());
  if (key.length !== 32) throw new Error("Invalid recovery key.");
  try { return open(key, envelope.nonce, envelope.wrappedKey, encoder.encode("INFINITY-SHEETS-VAULT-KEY-v1")); }
  finally { sodium.memzero(key); }
}
export async function encryptWorkspaceObject(dataKey: Uint8Array, objectId: string, value: unknown): Promise<EncryptedObject> {
  await ready();
  if (dataKey.length !== 32 || !/^[a-zA-Z0-9_-]{1,128}$/.test(objectId)) throw new Error("Invalid encryption key or object identifier.");
  const sealed = seal(dataKey, encoder.encode(JSON.stringify(value)), encoder.encode(`INFINITY-SHEETS-OBJECT-v1:${objectId}`));
  return { version: 1, algorithm: "xchacha20-poly1305", nonce: sealed.nonce, ciphertext: sealed.ciphertext };
}
export async function decryptWorkspaceObject<T>(dataKey: Uint8Array, objectId: string, value: EncryptedObject): Promise<T> {
  await ready();
  if (value.version !== 1 || value.algorithm !== "xchacha20-poly1305") throw new Error("Unsupported encrypted object format.");
  const plaintext = open(dataKey, value.nonce, value.ciphertext, encoder.encode(`INFINITY-SHEETS-OBJECT-v1:${objectId}`));
  return JSON.parse(decoder.decode(plaintext)) as T;
}

/** Migration helper: encrypts a user-selected legacy export. It never deletes or overwrites the source. */
export async function encryptLegacyExport(dataKey: Uint8Array, objectId: string, legacyJson: string): Promise<EncryptedObject> {
  const parsed = JSON.parse(legacyJson) as unknown;
  return encryptWorkspaceObject(dataKey, objectId, parsed);
}
