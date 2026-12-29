import { describe, expect, it } from "vitest";
import { createVault, decryptWorkspaceObject, encryptWorkspaceObject, recoverVault, unlockVault } from "./cryptoVault";
import { encryptLegacyWorkspace } from "./vaultMigration";

describe("client-side vault", () => {
  it("wraps a random data key with passphrase and recovery key", async () => {
    const created = await createVault("a-long-unique-passphrase-2026");
    const unlocked = await unlockVault("a-long-unique-passphrase-2026", created.backup.keyEnvelope);
    const recovered = await recoverVault(created.backup.recoveryKey, created.backup.recoveryEnvelope);
    expect(Array.from(unlocked)).toEqual(Array.from(created.dataKey));
    expect(Array.from(recovered)).toEqual(Array.from(created.dataKey));
  }, 30000);

  it("encrypts authenticated workspace objects and rejects wrong keys", async () => {
    const created = await createVault("another-long-passphrase-2026");
    const envelope = await encryptWorkspaceObject(created.dataKey, "workbook-1", { cells: { A1: "private" } });
    await expect(decryptWorkspaceObject(created.dataKey, "workbook-1", envelope)).resolves.toEqual({ cells: { A1: "private" } });
    await expect(decryptWorkspaceObject(new Uint8Array(32), "workbook-1", envelope)).rejects.toThrow();
    await expect(decryptWorkspaceObject(created.dataKey, "different-object", envelope)).rejects.toThrow();
    const tampered = { ...envelope, ciphertext: (envelope.ciphertext.startsWith("A") ? "B" : "A") + envelope.ciphertext.slice(1) };
    await expect(decryptWorkspaceObject(created.dataKey, "workbook-1", tampered)).rejects.toThrow();
  }, 30000);

  it("builds a verified encrypted migration snapshot without modifying legacy data", async () => {
    const created = await createVault("migration-long-passphrase-2026");
    const rawValue = JSON.stringify({ workbook: { A1: "private-value" } });
    const snapshot = { "infinity-sheets-workbook-v1": rawValue };
    const records = await encryptLegacyWorkspace(created.dataKey, created.backup, snapshot);
    expect(records[0].objectId).toBe("vault-meta");
    expect(records).toHaveLength(2);
    expect(snapshot["infinity-sheets-workbook-v1"]).toBe(rawValue);
    const restored = await decryptWorkspaceObject<{ storageKey: string; rawValue: string }>(created.dataKey, records[1].objectId, records[1].envelope);
    expect(restored).toEqual({ storageKey: "infinity-sheets-workbook-v1", rawValue });
    expect(records[1].envelope.ciphertext).not.toContain("private-value");
  }, 30000);

  it("rejects an incorrect passphrase", async () => {
    const created = await createVault("correct-long-passphrase-2026");
    await expect(unlockVault("incorrect-long-passphrase", created.backup.keyEnvelope)).rejects.toThrow();
  }, 30000);
});
