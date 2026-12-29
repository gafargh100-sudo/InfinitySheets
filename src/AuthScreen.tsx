import { useState } from "react";
import type { FormEvent } from "react";

type AuthScreenProps = {
  onClose: () => void;
  onAuthenticated: (email: string) => void;
};

type ApiResponse = { message?: string; error?: string; verified?: boolean };


const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

async function authRequest(path: string, body: Record<string, unknown>): Promise<ApiResponse> {
  if (!API_BASE) {
    throw new Error("Account services are not connected yet. Please try again when INFINITY account services are available.");
  }
  let csrfHeader: Record<string, string> = {};
  if (path === "/api/marketing/newsletter/subscribe") {
    const csrfResponse = await fetch(`${API_BASE}/api/auth/csrf`, { credentials: "include" });
    const csrfResult = await csrfResponse.json().catch(() => ({})) as { csrf_token?: string; error?: string };
    if (!csrfResponse.ok || !csrfResult.csrf_token) throw new Error(csrfResult.error || "Secure account session unavailable.");
    csrfHeader = { "X-CSRF-Token": csrfResult.csrf_token };
  }
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...csrfHeader },
    credentials: "include",
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as ApiResponse;
  if (!response.ok) throw new Error(result.error || result.message || "The request could not be completed. Please try again.");
  return result;
}

export default function AuthScreen({ onClose, onAuthenticated }: AuthScreenProps) {
  const [step, setStep] = useState<"email" | "verify">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newsletterOptIn, setNewsletterOptIn] = useState(false);
  const [busy, setBusy] = useState<"google" | "send" | "verify" | "resend" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const startGoogle = () => {
    setError("");
    if (!API_BASE) {
      setError("Google sign-in is not connected yet. Account services must be configured first.");
      return;
    }
    window.location.assign(`${API_BASE}/api/auth/google`);
  };

  const sendCode = async (resend = false) => {
    setError("");
    setNotice("");
    setBusy(resend ? "resend" : "send");
    try {
      const result = await authRequest("/api/auth/email/send-code", { email: email.trim().toLowerCase() });
      setStep("verify");
      setCode("");
      setNotice(result.message || "If this address can receive a code, we have sent one. Check your inbox and spam folder.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send a verification code.");
    } finally {
      setBusy(null);
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the six-digit verification code.");
      return;
    }
    setError("");
    setNotice("");
    setBusy("verify");
    try {
      const result = await authRequest("/api/auth/email/verify-code", {
        email: email.trim().toLowerCase(),
        code,
      });
      if (!result.verified) throw new Error("The code could not be verified. Check it and try again.");
      if (newsletterOptIn) {
        try {
          await authRequest("/api/marketing/newsletter/subscribe", {
            email: email.trim().toLowerCase(),
            consent: true,
            source: "account_registration",
            policy_version: "2026-12-29",
          });
        } catch {
          setNotice("Your account is ready. Newsletter signup could not be completed; you can opt in later in account settings.");
        }
      }
      if (!newsletterOptIn) setNotice("Email verified. Your account is ready.");
      onAuthenticated(email.trim().toLowerCase());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Verification failed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="auth-screen">
      <div className="auth-topbar">
        <a className="auth-brand" href="#home" onClick={(event) => { event.preventDefault(); onClose(); }}>
          <span className="auth-brand-mark">∞</span>
          <span><strong>INFINITY SHEETS</strong><small>Workspace for your work</small></span>
        </a>
        <button className="auth-back" onClick={onClose}>Back to workspace</button>
      </div>

      <section className="auth-content">
        <div className="auth-intro">
          <span className="auth-kicker">YOUR WORKSPACE, CONNECTED</span>
          <h1>Make room for<br /><span>what’s next.</span></h1>
          <p>One account for your spreadsheets, documents, notes and everything you create with INFINITY SHEETS.</p>
          <div className="auth-benefits">
            <span><i>✓</i> Your work, organised</span>
            <span><i>✓</i> Free access to core tools</span>
            <span><i>✓</i> Upgrade to ULTRA PLUS anytime</span>
          </div>
          <div className="auth-art" aria-hidden="true">
            <div className="auth-art-sheet">
              <div className="auth-art-toolbar"><i /><i /><i /><b>INFINITY WORKSPACE</b></div>
              <div className="auth-art-grid">{Array.from({ length: 24 }, (_, index) => <span key={index} className={index === 5 || index === 10 || index === 17 ? "auth-art-highlight" : ""} />)}</div>
            </div>
            <div className="auth-art-orbit auth-orbit-one" />
            <div className="auth-art-orbit auth-orbit-two" />
            <span className="auth-art-star">✳</span>
          </div>
        </div>

        <div className="auth-card">
          <div className="auth-card-heading">
            <span className="auth-step-label">{step === "email" ? "GET STARTED" : "EMAIL VERIFICATION"}</span>
            <h2>{step === "email" ? "Welcome to INFINITY" : "Check your inbox"}</h2>
            <p>{step === "email" ? "Create your account or sign in to continue." : <>We sent a verification code to <strong>{email}</strong>.</>}</p>
          </div>

          <button className="auth-google-button" onClick={startGoogle} disabled={busy !== null}>
            <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.72 5.99c4.51-4.17 7.07-10.3 7.07-17.64Z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.81l-7.72-5.99c-2.14 1.45-4.89 2.3-8.19 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
            Continue with Google
          </button>

          <div className="auth-divider"><span /> <small>OR CONTINUE WITH EMAIL</small> <span /></div>

          {step === "email" ? (
            <form className="auth-form" onSubmit={(event) => { event.preventDefault(); void sendCode(); }}>
              <label htmlFor="auth-email">Email address</label>
              <input id="auth-email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
              <label className="auth-newsletter-consent">
                <input type="checkbox" checked={newsletterOptIn} onChange={(event) => setNewsletterOptIn(event.target.checked)} />
                <span><strong>Send me the INFINITY programme newsletter.</strong><small>Product news, practical guides, feature releases and occasional programme updates. Optional; unsubscribe at any time.</small></span>
              </label>
              <button className="auth-submit" type="submit" disabled={!validEmail || busy !== null}>{busy === "send" ? "Sending code…" : "Continue with email"} <span>→</span></button>
              <p className="auth-legal">By continuing, you agree to the INFINITY SHEETS Terms of Service and Privacy Policy.</p>
            </form>
          ) : (
            <form className="auth-form" onSubmit={verifyCode}>
              <label htmlFor="auth-code">Six-digit verification code</label>
              <input id="auth-code" className="auth-code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
              <button className="auth-submit" type="submit" disabled={code.length !== 6 || busy !== null}>{busy === "verify" ? "Verifying…" : "Verify and continue"} <span>→</span></button>
              <div className="auth-code-actions">
                <button type="button" onClick={() => void sendCode(true)} disabled={busy !== null}>{busy === "resend" ? "Resending…" : "Resend code"}</button>
                <button type="button" onClick={() => { setStep("email"); setCode(""); setError(""); setNotice(""); }}>Change email</button>
              </div>
            </form>
          )}

          {error && <p className="auth-message auth-error" role="alert">{error}</p>}
          {notice && <p className="auth-message auth-success" role="status">{notice}</p>}
          <p className="auth-security"><span>♢</span> Your account is protected with secure verification.</p>
        </div>
      </section>
      <footer className="auth-footer"><span>© {new Date().getFullYear()} INFINITY SHEETS</span><span>Built for your next idea.</span></footer>
    </main>
  );
}
