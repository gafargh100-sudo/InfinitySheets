import { describe, expect, it } from "vitest";
import { hasActiveUltraPlus, type SessionResponse } from "./premium";

describe("ULTRA PLUS entitlement", () => {
  it("requires an authenticated account, active subscription and explicit server entitlement", () => {
    const active: SessionResponse = {
      authenticated: true,
      user: { email: "member@example.com" },
      plan: "ultra_plus",
      subscription: { status: "active" },
      entitlements: { ultra_plus: true },
    };
    expect(hasActiveUltraPlus(active)).toBe(true);
    expect(hasActiveUltraPlus({ ...active, authenticated: false })).toBe(false);
    expect(hasActiveUltraPlus({ ...active, subscription: { status: "expired" } })).toBe(false);
    expect(hasActiveUltraPlus({ ...active, entitlements: { ultra_plus: false } })).toBe(false);
    expect(hasActiveUltraPlus({ ...active, entitlements: undefined })).toBe(false);
  });

  it("keeps Free, missing and unavailable sessions locked", () => {
    expect(hasActiveUltraPlus(null)).toBe(false);
    expect(hasActiveUltraPlus({ authenticated: false })).toBe(false);
    expect(hasActiveUltraPlus({ authenticated: true, plan: "free", entitlements: { ultra_plus: true } })).toBe(false);
  });
});
