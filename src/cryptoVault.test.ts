import { describe, expect, it } from "vitest";
import { createVault, decryptWorkspaceObject, encryptWorkspaceObject, recoverVault, unlockVault } from "./cryptoVault";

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
  }, 30000);

  it("rejects an incorrect passphrase", async () => {
    const created = await createVault("correct-long-passphrase-2026");
    await expect(unlockVault("incorrect-long-passphrase", created.backup.keyEnvelope)).rejects.toThrow();
  }, 30000);
});
