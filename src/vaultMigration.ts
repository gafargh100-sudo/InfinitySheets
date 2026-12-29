import { decryptWorkspaceObject, encryptWorkspaceObject, type EncryptedObject, type VaultBackup } from "./cryptoVault";

const LEGACY_KEYS = [
  "infinity-sheets-workbook-v1",
  "infinity-sheets-notes-v1",
  "infinity-sheets-office-v1",
  "infinity-sheets-workbook-title-v1",
  "infinity-sheets-workbook-files-v1",
  "infinity-sheets-active-workbook-v1",
  "infinity-sheets-document-files-v1",
  "infinity-sheets-active-document-v1"
] as const;

export type LegacyEncryptedRecord = {
  objectId: string;
  envelope: EncryptedObject & { wrappedKey: string; recoveryEnvelope: VaultBackup["recoveryEnvelope"] };
};

/** Read-only snapshot: the original localStorage entries are deliberately never removed or changed. */
export function readLegacyWorkspace(): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const key of LEGACY_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) snapshot[key] = value;
  }
  return snapshot;
}

/** Encrypt every selected legacy record locally. No plaintext is sent to the server. */
export async function encryptLegacyWorkspace(
  dataKey: Uint8Array,
  backup: VaultBackup,
  snapshot: Record<string, string> = readLegacyWorkspace()
): Promise<LegacyEncryptedRecord[]> {
  const records: LegacyEncryptedRecord[] = [];
  const metadataId = "vault-meta";
  const metadata = await encryptWorkspaceObject(dataKey, metadataId, { formatVersion: 1, createdAt: new Date().toISOString() });
  records.push({ objectId: metadataId, envelope: { ...metadata, wrappedKey: JSON.stringify(backup.keyEnvelope), recoveryEnvelope: backup.recoveryEnvelope } });
  for (const [key, rawValue] of Object.entries(snapshot)) {
    if (!LEGACY_KEYS.includes(key as typeof LEGACY_KEYS[number])) throw new Error("Unexpected legacy storage key.");
    const objectId = "legacy-" + Array.from(new TextEncoder().encode(key)).map((v) => v.toString(16).padStart(2, "0")).join("");
    const encrypted = await encryptWorkspaceObject(dataKey, objectId, { storageKey: key, rawValue });
    const verified = await decryptWorkspaceObject<{ storageKey: string; rawValue: string }>(dataKey, objectId, encrypted);
    if (verified.storageKey !== key || verified.rawValue !== rawValue) throw new Error("Encrypted migration verification failed. Original local data has been preserved.");
    records.push({
      objectId,
      envelope: {
        ...encrypted,
        wrappedKey: JSON.stringify(backup.keyEnvelope),
        recoveryEnvelope: backup.recoveryEnvelope
      }
    });
  }
  return records;
}

/** Upload only authenticated ciphertext envelopes. The user must explicitly invoke this function. */
export async function uploadEncryptedWorkspace(apiBase: string, records: LegacyEncryptedRecord[]): Promise<void> {
  const csrfResponse = await fetch(`${apiBase.replace(/\/$/, "")}/api/auth/csrf`, { credentials: "include" });
  const csrfResult = await csrfResponse.json().catch(() => ({})) as { csrf_token?: string };
  if (!csrfResponse.ok || !csrfResult.csrf_token) throw new Error("Your secure account session is missing. Sign in again.");
  for (const record of records) {
    const response = await fetch(`${apiBase.replace(/\/$/, "")}/api/workspace/objects/${encodeURIComponent(record.objectId)}`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfResult.csrf_token },
      body: JSON.stringify({ envelope: { ...record.envelope, version: 1 } })
    });
    if (!response.ok) throw new Error("Encrypted workspace upload failed. Your original local files remain unchanged.");
  }
}

/** Verify the encrypted backup can be opened locally before the user considers deleting legacy plaintext. */
export function downloadVaultRecoveryBackup(backup: VaultBackup): void {
  const blob = new Blob([JSON.stringify({ version: 1, keyEnvelope: backup.keyEnvelope, recoveryEnvelope: backup.recoveryEnvelope, recoveryKey: backup.recoveryKey }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "infinity-sheets-recovery-backup.json";
  link.click();
  URL.revokeObjectURL(url);
}

/** This intentionally does not delete old local data. Removal must wait until the app writes only encrypted data. */
export const legacyStorageKeys = LEGACY_KEYS;
