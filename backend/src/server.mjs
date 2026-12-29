import express from "express";
import { randomInt } from "node:crypto";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import nodemailer from "nodemailer";
import pg from "pg";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { cookie, keyedHash, normaliseEmail, parseCookies, randomToken, safeEqual, sha256 } from "./security.mjs";

const { Pool } = pg;
const app = express();
const production = process.env.NODE_ENV === "production";
const required = ["DATABASE_URL", "APP_ORIGIN", "SESSION_SECRET", "OTP_SECRET", "MAIL_HOST", "MAIL_USER", "MAIL_PASSWORD", "MAIL_FROM"];
const missing = required.filter((key) => !process.env[key]);
if (production && missing.length) throw new Error(`Missing required production configuration: ${missing.join(", ")}`);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: true }, max: 10, idleTimeoutMillis: 30000 });
const mailer = process.env.MAIL_HOST ? nodemailer.createTransport({ host: process.env.MAIL_HOST, port: Number(process.env.MAIL_PORT || 587), secure: process.env.MAIL_SECURE === "true", requireTLS: true, tls: { minVersion: "TLSv1.2" }, auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD } }) : null;
const appOrigin = process.env.APP_ORIGIN || "http://localhost:5173";
const cookieSecure = production;
const sessionDays = 30;
const prices = { ultra: 500, ultra_plus: 1000 };
const currency = "USD";
const interval = process.env.BILLING_INTERVAL;
const allowedPlans = ["free", "ultra", "ultra_plus"];

app.disable("x-powered-by");
app.set("trust proxy", production ? 1 : false);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginEmbedderPolicy: false, referrerPolicy: { policy: "strict-origin-when-cross-origin" } }));
app.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
app.use(express.json({ limit: "20mb", type: "application/json" }));
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && origin !== appOrigin) return res.status(403).json({ error: "Origin not allowed." });
  if (origin) { res.set("Access-Control-Allow-Origin", appOrigin); res.set("Access-Control-Allow-Credentials", "true"); res.set("Vary", "Origin"); }
  if (req.method === "OPTIONS") { res.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS"); res.set("Access-Control-Allow-Headers", "Content-Type,X-CSRF-Token"); return res.sendStatus(204); }
  next();
});
class PostgresRateLimitStore {
  constructor(database, prefix) { this.database = database; this.prefix = prefix; this.windowMs = 60_000; }
  init(options) { this.windowMs = options.windowMs; }
  async increment(key) {
    const result = await this.database.query(
      "INSERT INTO api_rate_limits(key,hits,reset_at) VALUES($1,1,now()+($2 * interval '1 millisecond')) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN api_rate_limits.reset_at<=now() THEN 1 ELSE api_rate_limits.hits+1 END, reset_at=CASE WHEN api_rate_limits.reset_at<=now() THEN now()+($2 * interval '1 millisecond') ELSE api_rate_limits.reset_at END RETURNING hits,reset_at",
      [this.prefix + key, this.windowMs]
    );
    return { totalHits: result.rows[0].hits, resetTime: new Date(result.rows[0].reset_at) };
  }
  async decrement(key) { await this.database.query("UPDATE api_rate_limits SET hits=GREATEST(0,hits-1) WHERE key=$1", [this.prefix + key]); }
  async resetKey(key) { await this.database.query("DELETE FROM api_rate_limits WHERE key=$1", [this.prefix + key]); }
}
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, store: new PostgresRateLimitStore(pool, "auth:") });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, store: new PostgresRateLimitStore(pool, "api:") });
app.use("/api", apiLimiter);

function sessionCookie(res, token, csrf) {
  res.append("Set-Cookie", cookie("infinity_session", token, { httpOnly: true, secure: cookieSecure, maxAge: sessionDays * 86400, sameSite: production ? "None" : "Lax" }));
  res.append("Set-Cookie", cookie("infinity_csrf", csrf, { httpOnly: false, secure: cookieSecure, maxAge: sessionDays * 86400 }));
}
async function createSession(accountId, res) {
  const token = randomToken();
  const csrf = randomToken(24);
  await pool.query("INSERT INTO sessions(token_hash,account_id,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 days')", [keyedHash(token, process.env.SESSION_SECRET), accountId, sha256(csrf)]);
  sessionCookie(res, token, csrf);
}
async function auth(req, res, next) {
  try {
    const token = parseCookies(req.headers.cookie).infinity_session;
    if (!token) return res.status(401).json({ error: "Authentication required." });
    const result = await pool.query("SELECT s.account_id,s.csrf_hash,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND s.revoked_at IS NULL AND a.disabled_at IS NULL", [sha256(token)]);
    if (!result.rowCount) return res.status(401).json({ error: "Session expired. Sign in again." });
    req.account = result.rows[0];
    req.sessionCsrfHash = result.rows[0].csrf_hash;
    req.sessionHash = sha256(token);
    next();
  } catch (error) { next(error); }
}
function csrf(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const supplied = req.get("x-csrf-token");
  if (!supplied || !cookies.infinity_csrf || !safeEqual(sha256(supplied), req.sessionCsrfHash) || !safeEqual(supplied, cookies.infinity_csrf)) return res.status(403).json({ error: "CSRF validation failed." });
  next();
}
async function entitlements(accountId) {
  const result = await pool.query("SELECT plan FROM subscriptions WHERE account_id=$1 AND status='active' AND (current_period_end IS NULL OR current_period_end>now()) ORDER BY CASE plan WHEN 'ultra_plus' THEN 2 ELSE 1 END DESC LIMIT 1", [accountId]);
  const plan = result.rows[0]?.plan || "free";
  return { plan, ads: plan === "free", ultra: plan === "ultra" || plan === "ultra_plus", ultra_plus: plan === "ultra_plus" };
}
function safeProfile(account, rights) { return { email: account.email, entitlements: rights }; }

app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "infinity-sheets-api" }));
app.post("/api/auth/email/send-code", authLimiter, async (req, res, next) => {
  try {
    const email = normaliseEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });
    const previous = await pool.query("SELECT last_sent_at FROM email_codes WHERE email=$1", [email]);
    if (previous.rowCount && Date.now() - new Date(previous.rows[0].last_sent_at).getTime() < 60_000) return res.json({ message: "If this address can receive a code, we have sent one." });
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await pool.query("INSERT INTO email_codes(email,code_hash,expires_at,attempts,last_sent_at) VALUES($1,$2,now()+interval '10 minutes',0,now()) ON CONFLICT(email) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0,last_sent_at=now()", [email, keyedHash(code, process.env.OTP_SECRET)]);
    if (mailer) await mailer.sendMail({ from: process.env.MAIL_FROM, to: email, subject: "Your INFINITY SHEETS verification code", text: `Your verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.` });
    else if (production) throw new Error("Transactional email is not configured.");
    else console.info("Development verification code:", email, code);
    res.json({ message: "If this address can receive a code, we have sent one." });
  } catch (error) { next(error); }
});
app.post("/api/auth/email/verify-code", authLimiter, async (req, res, next) => {
  const email = normaliseEmail(req.body?.email);
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return res.status(400).json({ error: "Invalid verification code." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT * FROM email_codes WHERE email=$1 FOR UPDATE", [email]);
    if (!found.rowCount || found.rows[0].expires_at < new Date() || found.rows[0].attempts >= 5 || !safeEqual(found.rows[0].code_hash, keyedHash(code, process.env.OTP_SECRET))) {
      if (found.rowCount) await client.query("UPDATE email_codes SET attempts=attempts+1 WHERE email=$1", [email]);
      await client.query("COMMIT");
      return res.status(400).json({ error: "Invalid or expired verification code." });
    }
    await client.query("DELETE FROM email_codes WHERE email=$1", [email]);
    const account = await client.query("INSERT INTO accounts(email,email_verified_at) VALUES($1,now()) ON CONFLICT(email) DO UPDATE SET email_verified_at=COALESCE(accounts.email_verified_at,now()) WHERE accounts.disabled_at IS NULL RETURNING id,email", [email]);
    if (!account.rowCount) { await client.query("ROLLBACK"); return res.status(403).json({ error: "This account is unavailable." }); }
    await client.query("INSERT INTO audit_events(account_id,event_type) VALUES($1,'account.email_verified')", [account.rows[0].id]);
    await client.query("COMMIT");
    await createSession(account.rows[0].id, res);
    res.json({ verified: true, email });
  } catch (error) { await client.query("ROLLBACK"); next(error); } finally { client.release(); }
});
app.get("/api/auth/google", authLimiter, (req, res) => {
  const { GOOGLE_CLIENT_ID, GOOGLE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_REDIRECT_URI) return res.status(503).json({ error: "Google sign-in is not configured." });
  const state = randomToken(24), nonce = randomToken(24);
  res.append("Set-Cookie", cookie("google_state", state, { secure: cookieSecure, maxAge: 600, sameSite: "Lax" }));
  res.append("Set-Cookie", cookie("google_nonce", nonce, { secure: cookieSecure, maxAge: 600, sameSite: "Lax" }));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [key, value] of Object.entries({ client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_REDIRECT_URI, response_type: "code", scope: "openid email profile", state, nonce, prompt: "select_account" })) url.searchParams.set(key, value);
  res.redirect(url.toString());
});
app.get("/api/auth/google/callback", async (req, res, next) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    if (!req.query.code || !safeEqual(String(req.query.state || ""), cookies.google_state || "") || !cookies.google_nonce) return res.status(400).send("Google sign-in could not be validated.");
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code: String(req.query.code), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: process.env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code" }) });
    if (!tokenResponse.ok) throw new Error("Google token exchange failed.");
    const tokens = await tokenResponse.json();
    const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
    const { payload } = await jwtVerify(tokens.id_token, jwks, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: process.env.GOOGLE_CLIENT_ID });
    if (payload.nonce !== cookies.google_nonce || !payload.email_verified || !payload.email || !payload.sub) return res.status(403).send("Google identity verification failed.");
    const email = normaliseEmail(payload.email);
    const client = await pool.connect();
    let accountId;
    try {
      await client.query("BEGIN");
      const identity = await client.query("SELECT account_id FROM oauth_identities WHERE issuer='https://accounts.google.com' AND subject=$1 FOR UPDATE", [payload.sub]);
      if (identity.rowCount) accountId = identity.rows[0].account_id;
      else {
        const existing = await client.query("SELECT id FROM accounts WHERE email=$1 AND disabled_at IS NULL FOR UPDATE", [email]);
        if (existing.rowCount) accountId = existing.rows[0].id;
        else accountId = (await client.query("INSERT INTO accounts(email,email_verified_at) VALUES($1,now()) RETURNING id", [email])).rows[0].id;
        await client.query("INSERT INTO oauth_identities(issuer,subject,account_id,email) VALUES('https://accounts.google.com',$1,$2,$3)", [payload.sub, accountId, email]);
      }
      await client.query("INSERT INTO audit_events(account_id,event_type) VALUES($1,'account.google_verified')", [accountId]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    await createSession(accountId, res);
    res.redirect(appOrigin);
  } catch (error) { next(error); }
});
app.get("/api/auth/session", auth, async (req, res, next) => {
  try { res.json({ authenticated: true, account: safeProfile(req.account, await entitlements(req.account.id)) }); } catch (error) { next(error); }
});
app.post("/api/auth/logout", auth, csrf, async (req, res, next) => {
  try {
    await pool.query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1", [req.sessionHash]);
    res.append("Set-Cookie", cookie("infinity_session", "", { secure: cookieSecure, maxAge: 1 }));
    res.append("Set-Cookie", cookie("infinity_csrf", "", { httpOnly: false, secure: cookieSecure, maxAge: 1 }));
    res.json({ logged_out: true });
  } catch (error) { next(error); }
});
app.get("/api/plans", (_req, res) => res.json({ plans: [{ id: "free", price: 0, currency: "USD" }, { id: "ultra", price: 5, currency: "USD" }, { id: "ultra_plus", price: 10, currency: "USD" }], billing_interval: interval || null, checkout_enabled: Boolean(interval && ["monthly","annual"].includes(interval) && process.env.FLW_SECRET_KEY), note: "Paid checkout stays disabled until the billing interval and merchant configuration are confirmed." }));
app.post("/api/account/plan", auth, csrf, async (req, res, next) => {
  try {
    if (req.body?.plan !== "free") return res.status(400).json({ error: "Paid editions must be selected through verified checkout." });
    await pool.query("UPDATE subscriptions SET status='cancelled' WHERE account_id=$1 AND status='active'", [req.account.id]);
    await pool.query("INSERT INTO audit_events(account_id,event_type) VALUES($1,'plan.free_selected')", [req.account.id]);
    res.json({ plan: "free", entitlements: { plan: "free", ads: true, ultra: false, ultra_plus: false } });
  } catch (error) { next(error); }
});
app.post("/api/billing/checkout", auth, csrf, async (req, res, next) => {
  try {
    const plan = req.body?.plan;
    if (!["ultra","ultra_plus"].includes(plan)) return res.status(400).json({ error: "Choose a valid paid edition." });
    if (!interval || !["monthly","annual"].includes(interval)) return res.status(503).json({ error: "Paid checkout is not enabled until the billing interval is confirmed." });
    if (!process.env.FLW_SECRET_KEY || !process.env.FLW_REDIRECT_URL) return res.status(503).json({ error: "Payment processing is not configured." });
    const amount = prices[plan] * (interval === "annual" ? 12 : 1);
    const reference = `is_${randomToken(18)}`;
    const invoice = await pool.query("INSERT INTO invoices(account_id,plan,billing_interval,amount_minor,currency,provider,provider_reference,status) VALUES($1,$2,$3,$4,$5,'flutterwave',$6,'pending') RETURNING id", [req.account.id, plan, interval, amount * 100, currency, reference]);
    const response = await fetch("https://api.flutterwave.com/v3/payments", { method: "POST", headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ tx_ref: reference, amount: String(amount), currency, redirect_url: process.env.FLW_REDIRECT_URL, customer: { email: req.account.email }, customizations: { title: "INFINITY SHEETS", description: `${plan} subscription` }, meta: { invoice_id: invoice.rows[0].id, plan } }) });
    const result = await response.json();
    if (!response.ok || result.status !== "success" || !result.data?.link) { await pool.query("UPDATE invoices SET status='failed' WHERE id=$1", [invoice.rows[0].id]); return res.status(502).json({ error: "The payment provider could not create checkout." }); }
    await pool.query("UPDATE invoices SET checkout_url=$1 WHERE id=$2", [result.data.link, invoice.rows[0].id]);
    res.json({ checkout_url: result.data.link, invoice_id: invoice.rows[0].id });
  } catch (error) { next(error); }
});
async function verifyFlutterwave(transactionId, txRef) {
  const response = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`, { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` } });
  if (!response.ok) throw new Error("Payment verification provider request failed.");
  const body = await response.json();
  const data = body.data;
  if (body.status !== "success" || data?.status !== "successful" || data?.tx_ref !== txRef || data?.currency !== currency) throw new Error("Payment verification did not match invoice.");
  return data;
}
app.post("/api/billing/flutterwave/webhook", async (req, res, next) => {
  try {
    const signature = req.get("verif-hash");
    if (!process.env.FLW_SECRET_HASH || !safeEqual(signature || "", process.env.FLW_SECRET_HASH)) return res.sendStatus(401);
    const event = req.body;
    const transactionId = event?.data?.id;
    const txRef = event?.data?.tx_ref;
    if (!transactionId || !txRef) return res.sendStatus(400);
    const verified = await verifyFlutterwave(transactionId, txRef);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const invoice = await client.query("SELECT * FROM invoices WHERE provider_reference=$1 FOR UPDATE", [txRef]);
      if (!invoice.rowCount) { await client.query("ROLLBACK"); return res.sendStatus(404); }
      const row = invoice.rows[0];
      const expected = Number(row.amount_minor) / 100;
      if (Number(verified.amount) !== expected || verified.currency !== row.currency) { await client.query("ROLLBACK"); return res.sendStatus(409); }
      const eventId = String(transactionId);
      const inserted = await client.query("INSERT INTO payment_events(provider,event_id,invoice_id,payload_hash) VALUES('flutterwave',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id", [eventId, row.id, sha256(JSON.stringify(event))]);
      if (inserted.rowCount && row.status !== "paid") {
        await client.query("UPDATE invoices SET status='paid',verified_at=now() WHERE id=$1", [row.id]);
        await client.query("UPDATE subscriptions SET status='cancelled' WHERE account_id=$1 AND status='active'", [row.account_id]);
        await client.query("INSERT INTO subscriptions(account_id,plan,status,billing_interval,currency,amount_minor,current_period_end) VALUES($1,$2,'active',$3,$4,$5,now()+CASE WHEN $3='annual' THEN interval '1 year' ELSE interval '1 month' END)", [row.account_id,row.plan,row.billing_interval,row.currency,row.amount_minor]);
        await client.query("INSERT INTO audit_events(account_id,event_type,metadata) VALUES($1,'billing.payment_verified',$2)", [row.account_id, JSON.stringify({ invoice_id: row.id, provider: "flutterwave" })]);
      }
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    res.sendStatus(200);
  } catch (error) { next(error); }
});
app.post("/api/marketing/newsletter/subscribe", auth, csrf, async (req, res, next) => {
  try {
    if (req.body?.consent !== true || typeof req.body?.source !== "string" || typeof req.body?.policy_version !== "string") return res.status(400).json({ error: "Explicit newsletter consent is required." });
    await pool.query("INSERT INTO newsletter_consents(account_id,consented_at,source,policy_version) VALUES($1,now(),$2,$3) ON CONFLICT(account_id) DO UPDATE SET consented_at=now(),source=EXCLUDED.source,policy_version=EXCLUDED.policy_version,unsubscribed_at=NULL", [req.account.id, req.body.source.slice(0,80), req.body.policy_version.slice(0,40)]);
    res.json({ subscribed: true });
  } catch (error) { next(error); }
});
app.post("/api/marketing/newsletter/unsubscribe", auth, csrf, async (req, res, next) => {
  try { await pool.query("UPDATE newsletter_consents SET unsubscribed_at=now() WHERE account_id=$1", [req.account.id]); res.json({ unsubscribed: true }); } catch (error) { next(error); }
});
app.get("/api/ads/slot", auth, async (req, res) => {
  if (process.env.ADS_PROVIDER_APPROVED !== "true" || !process.env.ADS_PROVIDER || !process.env.ADS_PUBLISHER_ID) return res.json({ available: false });
  const rights = await entitlements(req.account.id);
  if (!rights.ads) return res.json({ available: false });
  // Context-only slot. Never accept or transmit workspace/file/editor data.
  res.json({ available: true, provider: process.env.ADS_PROVIDER, publisher_id: process.env.ADS_PUBLISHER_ID, placement: "session-start" });
});
app.put("/api/workspace/objects/:objectId", auth, csrf, async (req, res, next) => {
  try {
    const { objectId } = req.params;
    const envelope = req.body?.envelope;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(objectId) || !envelope || envelope.version !== 1 || typeof envelope.ciphertext !== "string" || typeof envelope.nonce !== "string" || typeof envelope.wrappedKey !== "string" || envelope.wrappedKey.length > 4096 || JSON.stringify(envelope).length > 20_000_000) return res.status(400).json({ error: "Invalid encrypted object envelope." });
    await pool.query("INSERT INTO encrypted_objects(account_id,object_id,format_version,envelope,updated_at) VALUES($1,$2,1,$3,now()) ON CONFLICT(account_id,object_id) DO UPDATE SET envelope=EXCLUDED.envelope,updated_at=now()", [req.account.id, objectId, JSON.stringify(envelope)]);
    res.json({ saved: true });
  } catch (error) { next(error); }
});
app.get("/api/workspace/objects", auth, async (req, res, next) => {
  try { const result = await pool.query("SELECT object_id,format_version,envelope,updated_at FROM encrypted_objects WHERE account_id=$1 ORDER BY updated_at DESC LIMIT 1000", [req.account.id]); res.json({ objects: result.rows }); } catch (error) { next(error); }
});
app.delete("/api/workspace/objects/:objectId", auth, csrf, async (req, res, next) => {
  try { await pool.query("DELETE FROM encrypted_objects WHERE account_id=$1 AND object_id=$2", [req.account.id, req.params.objectId]); res.json({ deleted: true }); } catch (error) { next(error); }
});
app.use((error, _req, res, _next) => {
  console.error("API request failed", { name: error?.name, message: production ? "Internal server error" : error?.message });
  if (res.headersSent) return;
  res.status(500).json({ error: "The request could not be completed." });
});
const server = app.listen(Number(process.env.PORT || 8080), () => console.info(`INFINITY SHEETS API listening on ${process.env.PORT || 8080}`));
for (const signal of ["SIGTERM","SIGINT"]) process.on(signal, () => server.close(async () => { await pool.end(); process.exit(0); }));
export { app };
