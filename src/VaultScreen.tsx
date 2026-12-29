import { useEffect, useMemo, useState } from "react";
import { createVault, unlockVault, recoverVault, type KeyEnvelope, type VaultBackup } from "./cryptoVault";
import { downloadVaultRecoveryBackup, encryptLegacyWorkspace, readLegacyWorkspace, uploadEncryptedWorkspace } from "./vaultMigration";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
type RecoveryEnvelope = VaultBackup["recoveryEnvelope"];
type VaultStage = "loading" | "none" | "new" | "existing" | "error";

export default function VaultScreen({ accountEmail, onSignIn }: { accountEmail: string; onSignIn: () => void }) {
  const [stage, setStage] = useState<VaultStage>("loading");
  const [keyEnvelope, setKeyEnvelope] = useState<KeyEnvelope | null>(null);
  const [recoveryEnvelope, setRecoveryEnvelope] = useState<RecoveryEnvelope | null>(null);
  const [backup, setBackup] = useState<VaultBackup | null>(null);
  const [dataKey, setDataKey] = useState<Uint8Array | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoverySuffix, setRecoverySuffix] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshotCount, setSnapshotCount] = useState(0);
  const isNew = stage === "new";
  const canMigrate = Boolean(accountEmail && API_BASE && dataKey && backup && (!isNew || recoverySuffix === backup.recoveryKey.slice(-6)));

  useEffect(() => {
    if (!dataKey) return;
    return () => { dataKey.fill(0); };
  }, [dataKey]);

  useEffect(() => {
    let cancelled = false;
    if (!accountEmail || !API_BASE) { setStage("none"); return; }
    setStage("loading");
    void fetch(API_BASE + "/api/workspace/objects", { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 401 ? "Sign in to access your encrypted vault." : "Could not check encrypted workspace storage.");
        return response.json();
      })
      .then((result) => {
        if (cancelled) return;
        const meta = result.objects?.find((item: { object_id: string }) => item.object_id === "vault-meta");
        if (!meta) { setStage("none"); return; }
        const envelope = meta.envelope;
        const key = JSON.parse(envelope.wrappedKey) as KeyEnvelope;
        const recovery = envelope.recoveryEnvelope as RecoveryEnvelope;
        setKeyEnvelope(key);
        setRecoveryEnvelope(recovery);
        setStage("existing");
      })
      .catch((error) => { if (!cancelled) { setStage("error"); setMessage(error instanceof Error ? error.message : "Could not load vault status."); } });
    return () => { cancelled = true; };
  }, [accountEmail]);

  const localRecordCount = useMemo(() => Object.keys(readLegacyWorkspace()).length, [stage]);

  async function createNewVault() {
    if (passphrase !== confirmPassphrase) { setMessage("The passphrases do not match."); return; }
    setBusy(true); setMessage("");
    try {
      const created = await createVault(passphrase);
      setBackup(created.backup);
      setKeyEnvelope(created.backup.keyEnvelope);
      setRecoveryEnvelope(created.backup.recoveryEnvelope);
      setDataKey(created.dataKey);
      setPassphrase(""); setConfirmPassphrase("");
      setStage("new");
      setMessage("Vault key created on this device. Save the recovery backup before migrating any data.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Vault creation failed."); }
    finally { setBusy(false); }
  }

  async function unlockExisting(useRecovery: boolean) {
    if (!keyEnvelope || !recoveryEnvelope) return;
    setBusy(true); setMessage("");
    try {
      const key = useRecovery ? await recoverVault(recoveryInput, recoveryEnvelope) : await unlockVault(passphrase, keyEnvelope);
      setDataKey(key);
      setBackup({ version: 1, keyEnvelope, recoveryEnvelope, recoveryKey: useRecovery ? recoveryInput : "" });
      setPassphrase(""); setRecoveryInput("");
      setMessage("Vault unlocked locally. The server has not received your passphrase or recovery key.");
    } catch { setMessage(useRecovery ? "Recovery key was not accepted." : "Passphrase was not accepted."); }
    finally { setBusy(false); }
  }

  async function migrateSnapshot() {
    if (!dataKey || !backup || !canMigrate) return;
    setBusy(true); setMessage("");
    try {
      const snapshot = readLegacyWorkspace();
      const records = await encryptLegacyWorkspace(dataKey, backup, snapshot);
      await uploadEncryptedWorkspace(API_BASE, records);
      setSnapshotCount(Object.keys(snapshot).length);
      setStage("existing");
      setMessage("Encrypted copy uploaded and locally verified. Original browser data has been preserved; the app still uses its existing local storage until encrypted persistence is fully integrated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Migration did not complete. Original browser data remains unchanged."); }
    finally { setBusy(false); }
  }

  return (
    <section className="premium-workspace">
      <div className="premium-section-heading"><div><h2>Private vault</h2><p>Encrypt on this device before anything is uploaded.</p></div></div>
      {!accountEmail ? <div className="premium-feature-card"><p>Sign in to create or access your encrypted vault. Account sign-in does not decrypt your files.</p><button className="toolbar-button primary-button" onClick={onSignIn}>Sign in</button></div>
      : !API_BASE ? <div className="premium-feature-card"><p>Account API is not configured. Your local files remain on this device.</p></div>
      : stage === "loading" ? <div className="premium-feature-card"><p>Checking encrypted vault…</p></div>
      : stage === "error" ? <div className="premium-feature-card"><h3>Vault status unavailable</h3><p>INFINITY could not verify whether this account already has a vault. To prevent replacing an existing encryption key, vault creation is disabled until the server can be checked.</p><button className="toolbar-button" onClick={() => window.location.reload()}>Retry</button></div>
      : stage === "none" ? <div className="premium-feature-card">
          <h3>Create your encryption vault</h3>
          <p>This creates a random data-encryption key and a separate recovery key. The server never receives either key in plaintext.</p>
          <label>Encryption passphrase<input type="password" autoComplete="new-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} placeholder="At least 12 characters" /></label>
          <label>Confirm passphrase<input type="password" autoComplete="new-password" value={confirmPassphrase} onChange={(event) => setConfirmPassphrase(event.target.value)} /></label>
          <button className="toolbar-button primary-button" disabled={busy || passphrase.length < 12 || !confirmPassphrase} onClick={() => void createNewVault()}>{busy ? "Creating…" : "Create private vault"}</button>
        </div>
      : stage === "new" && backup ? <div className="premium-feature-card">
          <h3>Save your recovery key</h3>
          <p>This key is shown only during vault creation. Keep it somewhere secure and separate from this device. If you lose both your passphrase and recovery key, INFINITY cannot recover your files.</p>
          <code className="vault-recovery-key">{backup.recoveryKey}</code>
          <button className="toolbar-button" onClick={() => downloadVaultRecoveryBackup(backup)}>Download recovery backup</button>
          <label>Enter the last 6 characters of your recovery key to confirm you saved it<input value={recoverySuffix} onChange={(event) => setRecoverySuffix(event.target.value.trim())} maxLength={6} autoComplete="off" /></label>
          <button className="toolbar-button primary-button" disabled={busy || recoverySuffix !== backup.recoveryKey.slice(-6)} onClick={() => void migrateSnapshot()}>{busy ? "Encrypting and uploading…" : "Encrypt and migrate local workspace"}</button>
        </div>
      : stage === "existing" && !dataKey ? <div className="premium-feature-card">
          <h3>Unlock encrypted vault</h3>
          <p>Only your passphrase or recovery key can unwrap the data key. Account password resets do not unlock this vault.</p>
          <label>Vault passphrase<input type="password" autoComplete="current-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} /></label>
          <button className="toolbar-button primary-button" disabled={busy || passphrase.length < 12} onClick={() => void unlockExisting(false)}>{busy ? "Unlocking…" : "Unlock with passphrase"}</button>
          <label>Recovery key<input value={recoveryInput} onChange={(event) => setRecoveryInput(event.target.value)} autoComplete="off" /></label>
          <button className="toolbar-button" disabled={busy || !recoveryInput} onClick={() => void unlockExisting(true)}>Recover vault</button>
        </div>
      : <div className="premium-feature-card">
          <h3>Vault unlocked</h3>
          <p>Encryption is performed in this browser. The server stores encrypted objects and wrapped-key metadata only.</p>
          <p>Local workspace records ready for snapshot: {localRecordCount}. Previously migrated legacy records: {snapshotCount || "Not measured in this session"}.</p>
          {backup?.recoveryKey && <button className="toolbar-button" onClick={() => downloadVaultRecoveryBackup(backup)}>Download recovery backup</button>}
          <button className="toolbar-button primary-button" disabled={busy || !canMigrate} onClick={() => void migrateSnapshot()}>{busy ? "Encrypting and uploading…" : "Encrypt and migrate local workspace"}</button>
          <p className="premium-free-note">Migration never deletes the original local data. Do not remove it until the app's regular save/load path has been switched to encrypted storage and independently verified.</p>
        </div>}
      {message && <p className="auth-message" role="status">{message}</p>}
    </section>
  );
}
