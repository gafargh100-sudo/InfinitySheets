import { afterEach, describe, expect, it, vi } from "vitest";
import { createVault } from "./cryptoVault";
import { loadEncryptedWorkspace, saveEncryptedWorkspace, WORKSPACE_STATE_OBJECT_ID, type WorkspaceSnapshot } from "./workspaceSync";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("encrypted workspace sync", () => {
  it("encrypts a workspace snapshot before sending it to the API and restores it locally", async () => {
    const vault = await createVault("workspace-sync-test-passphrase-2026");
    const snapshot: WorkspaceSnapshot = {
      version: 1,
      workbookFiles: [{ id: "book-1", name: "Private workbook", workbook: { sheets: [{ cells: { A1: "confidential-value" } }] }, updatedAt: 1 }],
      activeWorkbookId: "book-1",
      documentFiles: [{ id: "doc-1", title: "Private document", body: "confidential-body", updatedAt: 2 }],
      activeDocumentId: "doc-1",
      notes: [{ id: "note-1", title: "Private note", body: "confidential-note", updatedAt: 3 }],
    };
    let storedEnvelope: Record<string, unknown> | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/auth/csrf")) {
        return new Response(JSON.stringify({ csrf_token: "test-csrf-token" }), { status: 200 });
      }
      if (url.endsWith("/api/workspace/objects/" + WORKSPACE_STATE_OBJECT_ID) && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        storedEnvelope = body.envelope;
        return new Response(JSON.stringify({ saved: true }), { status: 200 });
      }
      if (url.endsWith("/api/workspace/objects") && (!init || init.method === undefined)) {
        return new Response(JSON.stringify({ objects: [{ object_id: WORKSPACE_STATE_OBJECT_ID, envelope: storedEnvelope }] }), { status: 200 });
      }
      throw new Error("Unexpected request: " + url);
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveEncryptedWorkspace("https://api.example.test", vault.dataKey, vault.backup, snapshot);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const putCall = fetchMock.mock.calls[1];
    const putInit = putCall[1] as RequestInit;
    const serialized = String(putInit.body);
    expect(serialized).not.toContain("confidential-value");
    expect(serialized).not.toContain("confidential-body");
    expect(serialized).not.toContain("confidential-note");
    expect(putInit.credentials).toBe("include");
    expect((putInit.headers as Record<string, string>)["X-CSRF-Token"]).toBe("test-csrf-token");

    const restored = await loadEncryptedWorkspace<WorkspaceSnapshot>("https://api.example.test", vault.dataKey);
    expect(restored).toEqual(snapshot);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  }, 30000);

  it("uses relative API paths for same-origin deployments", async () => {
    const vault = await createVault("workspace-sync-same-origin-test-2026");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      if (String(input).endsWith("/api/auth/csrf")) return new Response(JSON.stringify({ csrf_token: "same-origin-csrf" }), { status: 200 });
      return new Response(JSON.stringify({ saved: true }), { status: 200 });
    }));
    const snapshot: WorkspaceSnapshot = {
      version: 1, workbookFiles: [], activeWorkbookId: "",
      documentFiles: [], activeDocumentId: "", notes: [],
    };
    await saveEncryptedWorkspace("", vault.dataKey, vault.backup, snapshot);
    expect(urls).toEqual([
      "/api/auth/csrf",
      "/api/workspace/objects/" + WORKSPACE_STATE_OBJECT_ID,
    ]);
  }, 30000);

  it("rejects an API error instead of reporting a successful save", async () => {
    const vault = await createVault("workspace-sync-error-test-2026");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Session expired." }), { status: 401 })));
    const snapshot: WorkspaceSnapshot = {
      version: 1,
      workbookFiles: [],
      activeWorkbookId: "",
      documentFiles: [],
      activeDocumentId: "",
      notes: [],
    };
    await expect(saveEncryptedWorkspace("https://api.example.test", vault.dataKey, vault.backup, snapshot)).rejects.toThrow("Session expired.");
  }, 30000);
});
