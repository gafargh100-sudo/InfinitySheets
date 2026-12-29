import { decryptWorkspaceObject, encryptWorkspaceObject, type EncryptedObject, type VaultBackup } from "./cryptoVault";

export const WORKSPACE_STATE_OBJECT_ID = "workspace-state-v1";

export type WorkspaceSnapshot = {
  version: 1;
  workbookFiles: unknown[];
  activeWorkbookId: string;
  documentFiles: unknown[];
  activeDocumentId: string;
  notes: unknown[];
};

type StoredEnvelope = EncryptedObject & {
  wrappedKey: string;
  recoveryEnvelope: VaultBackup["recoveryEnvelope"];
};

function endpoint(apiBase: string, path: string): string {
  const base = apiBase.replace(/\/$/, "");
  if (!base) throw new Error("Account API is not configured.");
  return base + path;
}

async function responseJson(response: Response, fallback: string): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof body.error === "string" ? body.error : fallback;
    throw new Error(message);
  }
  return body;
}

export async function saveEncryptedWorkspace(
  apiBase: string,
  dataKey: Uint8Array,
  backup: Pick<VaultBackup, "keyEnvelope" | "recoveryEnvelope">,
  snapshot: WorkspaceSnapshot,
): Promise<void> {
  const encrypted = await encryptWorkspaceObject(dataKey, WORKSPACE_STATE_OBJECT_ID, snapshot);
  const envelope: StoredEnvelope = {
    ...encrypted,
    wrappedKey: JSON.stringify(backup.keyEnvelope),
    recoveryEnvelope: backup.recoveryEnvelope,
  };
  const csrfResponse = await fetch(endpoint(apiBase, "/api/auth/csrf"), { credentials: "include" });
  const csrfBody = await responseJson(csrfResponse, "Could not establish a secure save session.");
  if (typeof csrfBody.csrf_token !== "string" || !csrfBody.csrf_token) {
    throw new Error("Your secure account session is missing. Sign in again.");
  }
  const saved = await fetch(endpoint(apiBase, "/api/workspace/objects/" + WORKSPACE_STATE_OBJECT_ID), {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfBody.csrf_token },
    body: JSON.stringify({ envelope }),
  });
  await responseJson(saved, "Encrypted workspace save failed.");
}

export async function loadEncryptedWorkspace<T extends WorkspaceSnapshot>(
  apiBase: string,
  dataKey: Uint8Array,
): Promise<T | null> {
  const response = await fetch(endpoint(apiBase, "/api/workspace/objects"), { credentials: "include" });
  const body = await responseJson(response, "Could not load encrypted workspace.");
  if (!Array.isArray(body.objects)) throw new Error("Encrypted workspace response is invalid.");
  const stored = body.objects.find((item) => item && typeof item === "object"
    && (item as { object_id?: unknown }).object_id === WORKSPACE_STATE_OBJECT_ID) as
    { envelope?: StoredEnvelope } | undefined;
  if (!stored) return null;
  if (!stored.envelope || stored.envelope.version !== 1
    || stored.envelope.algorithm !== "xchacha20-poly1305"
    || typeof stored.envelope.nonce !== "string"
    || typeof stored.envelope.ciphertext !== "string") {
    throw new Error("Stored workspace encryption format is unsupported.");
  }
  const snapshot = await decryptWorkspaceObject<T>(dataKey, WORKSPACE_STATE_OBJECT_ID, stored.envelope);
  if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.workbookFiles)
    || !Array.isArray(snapshot.documentFiles) || !Array.isArray(snapshot.notes)
    || typeof snapshot.activeWorkbookId !== "string" || typeof snapshot.activeDocumentId !== "string") {
    throw new Error("Decrypted workspace data is invalid.");
  }
  return snapshot;
}
