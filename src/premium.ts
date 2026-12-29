export type SessionResponse = {
  authenticated?: boolean;
  user?: { email?: string };
  account?: { email?: string; entitlements?: { ultra?: boolean; ultra_plus?: boolean; ads?: boolean; plan?: "free" | "ultra" | "ultra_plus" } };
  plan?: "free" | "ultra" | "ultra_plus";
  subscription?: { status?: "active" | "grace_period" | "expired" | "cancelled" } | null;
  entitlements?: { ultra_plus?: boolean };
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export async function getAccountSession(): Promise<SessionResponse | null> {
  if (!API_BASE) return null;
  const response = await fetch(`${API_BASE}/api/auth/session`, {
    method: "GET",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (response.status === 401) return { authenticated: false };
  if (!response.ok) throw new Error("Account status is temporarily unavailable.");
  return await response.json() as SessionResponse;
}

export function hasActiveUltraPlus(session: SessionResponse | null): boolean {
  return session?.authenticated === true
    && (session.account?.entitlements?.plan === "ultra_plus" || session.plan === "ultra_plus")
    && (session.account?.entitlements?.ultra_plus === true || session.entitlements?.ultra_plus === true)
    && (!session.subscription || session.subscription.status === "active");
}
