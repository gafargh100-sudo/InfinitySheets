import express from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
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
const required = ["DATABASE_URL", "APP_ORIGIN", "SESSION_SECRET", "OTP_SECRET", "MAIL_FROM"];
const missing = required.filter((key) => !process.env[key]);
if (production && missing.length) throw new Error(`Missing required production configuration: ${missing.join(", ")}`);
if (production && !process.env.RESEND_API_KEY && !(process.env.MAIL_HOST && process.env.MAIL_USER && process.env.MAIL_PASSWORD)) {
  throw new Error("Configure RESEND_API_KEY or complete SMTP credentials for transactional email.");
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: process.env.PGSSL === "verify-full", ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}) }, max: 10, idleTimeoutMillis: 30000 });
const mailer = process.env.MAIL_HOST ? nodemailer.createTransport({ host: process.env.MAIL_HOST, port: Number(process.env.MAIL_PORT || 587), secure: process.env.MAIL_SECURE === "true", auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD } }) : null;

async function sendVerificationEmail(email, code) {
  const subject = "Your INFINITY SHEETS verification code";
  const message = `Your verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`;
  if (process.env.RESEND_API_KEY) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [email], subject, text: message })
    });
    if (!response.ok) throw new Error(`Transactional email delivery failed with status ${response.status}.`);
    return;
  }
  if (mailer) {
    await mailer.sendMail({ from: process.env.MAIL_FROM, to: email, subject, text: message });
    return;
  }
  if (production) throw new Error("Transactional email is not configured.");
  console.info("Development verification code:", email, code);
}
const appOrigin = process.env.APP_ORIGIN || "http://localhost:5173";
if (production) {
  const parsedOrigin = new URL(appOrigin);
  if (parsedOrigin.protocol !== "https:" || parsedOrigin.origin !== appOrigin) throw new Error("APP_ORIGIN must be an exact HTTPS origin.");
  if (process.env.SESSION_SECRET.length < 32 || process.env.OTP_SECRET.length < 32) throw new Error("SESSION_SECRET and OTP_SECRET must each be at least 32 characters.");
  const googleSettings = [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI];
  if (googleSettings.some(Boolean) && !googleSettings.every(Boolean)) throw new Error("Google OAuth requires client ID, client secret and redirect URI together.");
  const paymentSettings = [process.env.FLW_SECRET_KEY, process.env.FLW_SECRET_HASH, process.env.FLW_REDIRECT_URL];
  if (paymentSettings.some(Boolean) && !paymentSettings.every(Boolean)) throw new Error("Flutterwave requires secret key, secret hash and redirect URL together.");
}
const cookieSecure = production;
const sessionDays = 30;
const prices = { ultra: 5, ultra_plus: 10 };
const currency = "USD";
const interval = process.env.BILLING_INTERVAL;
const manualReviewers = new Set((process.env.USDT_REVIEWER_EMAILS || "").split(",").map((v) => normaliseEmail(v)).filter(Boolean));
function usdtNetworks() {
  try { const parsed = JSON.parse(process.env.USDT_NETWORKS_JSON || "[]"); if (!Array.isArray(parsed)) return []; return parsed.filter((n) => n && n.enabled === true && typeof n.id === "string" && /^[a-z0-9-]{2,32}$/.test(n.id) && typeof n.label === "string" && typeof n.address === "string" && n.address.length >= 20 && typeof n.asset_id === "string" && n.asset_id.length >= 10 && Number.isInteger(n.confirmations) && n.confirmations >= 1 && n.confirmations <= 1000 && typeof n.explorer_tx_url === "string" && n.explorer_tx_url.includes("{tx}")); } catch { return []; }
}
function isReviewer(email) { return manualReviewers.has(normaliseEmail(email)); }
function sameAmount(left, right) {
  const normalise = (value) => {
    if (typeof value !== "string" && typeof value !== "number") return null;
    const input = String(value);
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(input)) return null;
    const [whole, fraction = ""] = input.split(".");
    return BigInt(whole).toString() + "." + fraction.padEnd(8, "0");
  };
  const a = normalise(left);
  const b = normalise(right);
  return a !== null && b !== null && a === b;
}

app.disable("x-powered-by");
app.set("trust proxy", production ? 1 : false);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, referrerPolicy: { policy: "strict-origin-when-cross-origin" } }));
app.use(express.json({ limit: "20mb", type: "application/json" }));
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && origin !== appOrigin) return res.status(403).json({ error: "Origin not allowed." });
  if (origin) { res.set("Access-Control-Allow-Origin", appOrigin); res.set("Access-Control-Allow-Credentials", "true"); res.set("Vary", "Origin"); }
  if (req.method === "OPTIONS") { res.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS"); res.set("Access-Control-Allow-Headers", "Content-Type,X-CSRF-Token"); return res.sendStatus(204); }
  next();
});
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
app.use("/api", apiLimiter);

function sessionCookie(res, token, csrf) {
  res.append("Set-Cookie", cookie("infinity_session", token, { httpOnly: true, secure: cookieSecure, maxAge: sessionDays * 86400, sameSite: production ? "None" : "Lax" }));
  res.append("Set-Cookie", cookie("infinity_csrf", csrf, { httpOnly: false, secure: cookieSecure, maxAge: sessionDays * 86400 }));
}
async function createSession(accountId, res) {
  const token = randomToken();
  const csrf = keyedHash("csrf:" + token, process.env.SESSION_SECRET);
  await pool.query("INSERT INTO sessions(token_hash,account_id,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 days')", [keyedHash(token, process.env.SESSION_SECRET), accountId, sha256(csrf)]);
  sessionCookie(res, token, csrf);
}
async function auth(req, res, next) {
  try {
    const token = parseCookies(req.headers.cookie).infinity_session;
    if (!token) return res.status(401).json({ error: "Authentication required." });
    const result = await pool.query("SELECT s.account_id AS id,s.account_id,s.csrf_hash,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND s.revoked_at IS NULL AND a.disabled_at IS NULL", [keyedHash(token, process.env.SESSION_SECRET)]);
    if (!result.rowCount) return res.status(401).json({ error: "Session expired. Sign in again." });
    req.account = result.rows[0];
    req.sessionCsrfHash = result.rows[0].csrf_hash;
    req.sessionHash = keyedHash(token, process.env.SESSION_SECRET);
    next();
  } catch (error) { next(error); }
}
function csrf(req, res, next) {
  const supplied = req.get("x-csrf-token");
  if (!supplied || !safeEqual(sha256(supplied), req.sessionCsrfHash)) return res.status(403).json({ error: "CSRF validation failed." });
  next();
}
async function entitlements(accountId) {
  const result = await pool.query("SELECT plan FROM subscriptions WHERE account_id=$1 AND status='active' AND (current_period_end IS NULL OR current_period_end>now()) ORDER BY CASE plan WHEN 'ultra_plus' THEN 2 ELSE 1 END DESC LIMIT 1", [accountId]);
  const plan = result.rows[0]?.plan || "free";
  return { plan, ads: plan === "free", ultra: plan === "ultra" || plan === "ultra_plus", ultra_plus: plan === "ultra_plus" };
}
function safeProfile(account, rights) { return { email: account.email, entitlements: rights }; }

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok", service: "infinity-sheets-api" }); }
  catch { res.status(503).json({ status: "unavailable", service: "infinity-sheets-api" }); }
});
app.post("/api/auth/email/send-code", authLimiter, async (req, res, next) => {
  try {
    const email = normaliseEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });
    const previous = await pool.query("SELECT last_sent_at FROM email_codes WHERE email=$1", [email]);
    if (previous.rowCount && Date.now() - new Date(previous.rows[0].last_sent_at).getTime() < 60_000) return res.json({ message: "If this address can receive a code, we have sent one." });
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await pool.query("INSERT INTO email_codes(email,code_hash,expires_at,attempts,last_sent_at) VALUES($1,$2,now()+interval '10 minutes',0,now()) ON CONFLICT(email) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0,last_sent_at=now()", [email, keyedHash(code, process.env.OTP_SECRET)]);
    await sendVerificationEmail(email, code);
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
  try { res.json({ authenticated: true, account: safeProfile(req.account, await entitlements(req.account.account_id)) }); } catch (error) { next(error); }
});
app.get("/api/auth/csrf", auth, async (req, res, next) => {
  try {
    const sessionToken = parseCookies(req.headers.cookie).infinity_session;
    const token = keyedHash("csrf:" + sessionToken, process.env.SESSION_SECRET);
    res.json({ csrf_token: token });
  } catch (error) { next(error); }
});
app.post("/api/auth/logout", auth, csrf, async (req, res, next) => {
  try {
    await pool.query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1", [req.sessionHash]);
    res.append("Set-Cookie", cookie("infinity_session", "", { secure: cookieSecure, maxAge: 1 }));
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

app.get("/api/billing/usdt/networks", auth, async (_req, res) => {
  const networks = usdtNetworks().map(({ id, label, address, asset_id, confirmations }) => ({ id, label, address, asset_id, confirmations }));
  res.json({ networks, enabled: networks.length > 0, notice: process.env.TRUST_WALLET_MANUAL_REVIEW_NOTICE || "USDT payments are verified manually. Verification may take several minutes. Your subscription activates only after we confirm the transaction." });
});
app.post("/api/billing/usdt/invoices", auth, csrf, async (req, res, next) => {
  try {
    const plan = req.body?.plan;
    const network = usdtNetworks().find((n) => n.id === req.body?.network);
    if (!["ultra","ultra_plus"].includes(plan)) return res.status(400).json({ error: "Choose a valid paid edition." });
    if (!network) return res.status(503).json({ error: "That USDT network is not enabled for customer payments." });
    if (interval !== "monthly") return res.status(503).json({ error: "USDT invoices are not configured for monthly billing." });
    const amount = prices[plan];
    const reference = "usdt_" + randomToken(18);
    const inserted = await pool.query("INSERT INTO invoices(account_id,plan,billing_interval,amount_minor,currency,provider,provider_reference,status) VALUES($1,$2,'monthly',$3,'USD','trust_wallet_usdt',$4,'pending') RETURNING id,created_at", [req.account.account_id, plan, amount * 100, reference]);
    const invoice = inserted.rows[0];
    await pool.query("INSERT INTO manual_usdt_payments(invoice_id,network_id,network_label,asset_id,receiving_address,amount,confirmations_required,tx_hash,status) VALUES($1,$2,$3,$4,$5,$6,$7,NULL,'awaiting_payment')", [invoice.id, network.id, network.label, network.asset_id, network.address, amount.toFixed(2), network.confirmations]);
    await pool.query("INSERT INTO audit_events(account_id,event_type,metadata) VALUES($1,'billing.usdt_invoice_created',$2)", [req.account.account_id, JSON.stringify({ invoice_id: invoice.id, network: network.id, amount })]);
    res.status(201).json({ invoice_id: invoice.id, reference, plan, amount: amount.toFixed(2), currency: "USD", billing_interval: "monthly", network: network.label, network_id: network.id, asset_id: network.asset_id, receiving_address: network.address, notice: process.env.TRUST_WALLET_MANUAL_REVIEW_NOTICE || "USDT payments are verified manually. Verification may take several minutes. Your subscription activates only after we confirm the transaction." });
  } catch (error) { next(error); }
});
app.post("/api/billing/usdt/invoices/:invoiceId/submit", auth, csrf, async (req, res, next) => {
  try {
    const txHash = typeof req.body?.transaction_hash === "string" ? req.body.transaction_hash.trim() : "";
    if (!/^[a-zA-Z0-9_-]{32,160}$/.test(txHash)) return res.status(400).json({ error: "Enter a valid transaction hash for the selected network." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query("SELECT i.id,i.account_id,i.status,p.network_id,p.status AS payment_status FROM invoices i JOIN manual_usdt_payments p ON p.invoice_id=i.id WHERE i.id=$1 FOR UPDATE OF i,p", [req.params.invoiceId]);
      if (!found.rowCount || found.rows[0].account_id !== req.account.account_id) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Invoice not found." }); }
      if (found.rows[0].status !== "pending" || found.rows[0].payment_status !== "awaiting_payment") { await client.query("ROLLBACK"); return res.status(409).json({ error: "This invoice is no longer accepting payment submissions." }); }
      try {
        await client.query("UPDATE manual_usdt_payments SET tx_hash=$1,status='submitted',submitted_at=now() WHERE invoice_id=$2", [txHash, req.params.invoiceId]);
      } catch (error) {
        if (error?.code === "23505") {
          await client.query("ROLLBACK");
          return res.status(409).json({ error: "This transaction hash has already been submitted for this network." });
        }
        throw error;
      }
      await client.query("INSERT INTO audit_events(account_id,event_type,metadata) VALUES($1,'billing.usdt_tx_submitted',$2)", [req.account.account_id, JSON.stringify({ invoice_id: req.params.invoiceId, network: found.rows[0].network_id, tx_hash: txHash })]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    res.json({ submitted: true, status: "under_review", message: "Transaction submitted. Verification may take several minutes. Your subscription remains inactive until verification is complete." });
  } catch (error) { next(error); }
});
app.get("/api/billing/usdt/invoices/:invoiceId", auth, async (req, res, next) => {
  try {
    const result = await pool.query("SELECT i.id,i.plan,i.amount_minor,i.currency,i.status AS invoice_status,i.created_at,p.network_id,p.network_label,p.asset_id,p.receiving_address,p.amount,p.tx_hash,p.status AS payment_status,p.submitted_at,p.reviewed_at,p.review_notes FROM invoices i JOIN manual_usdt_payments p ON p.invoice_id=i.id WHERE i.id=$1 AND i.account_id=$2", [req.params.invoiceId, req.account.account_id]);
    if (!result.rowCount) return res.status(404).json({ error: "Invoice not found." });
    const row = result.rows[0];
    res.json({ invoice_id: row.id, plan: row.plan, amount: row.amount, currency: row.currency, invoice_status: row.invoice_status, network: row.network_label, network_id: row.network_id, asset_id: row.asset_id, receiving_address: row.receiving_address, transaction_hash: row.tx_hash, payment_status: row.payment_status, submitted_at: row.submitted_at, reviewed_at: row.reviewed_at, review_notes: row.review_notes });
  } catch (error) { next(error); }
});
app.get("/api/admin/usdt/reviews", auth, async (req, res, next) => {
  try {
    if (!isReviewer(req.account.email)) return res.status(403).json({ error: "Authorised payment reviewer access required." });
    const result = await pool.query("SELECT p.invoice_id,i.account_id,a.email,i.plan,i.amount_minor,i.currency,p.network_id,p.network_label,p.asset_id,p.receiving_address,p.amount,p.confirmations_required,p.tx_hash,p.submitted_at,p.status FROM manual_usdt_payments p JOIN invoices i ON i.id=p.invoice_id JOIN accounts a ON a.id=i.account_id WHERE p.status='submitted' ORDER BY p.submitted_at ASC LIMIT 200");
    res.json({ reviews: result.rows });
  } catch (error) { next(error); }
});
app.post("/api/admin/usdt/reviews/:invoiceId/decision", auth, csrf, async (req, res, next) => {
  const decision = req.body?.decision;
  const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0,1000) : "";
  if (!["approve","reject"].includes(decision) || notes.length < 8) return res.status(400).json({ error: "A decision and at least eight characters of review notes are required." });
  if (decision === "approve" && (req.body?.verified !== true || req.body?.verified_success !== true || typeof req.body?.verified_network !== "string" || !Number.isInteger(req.body?.confirmations) || req.body.confirmations < 1 || typeof req.body?.verified_asset_id !== "string" || typeof req.body?.verified_destination !== "string" || typeof req.body?.verified_amount !== "string")) return res.status(400).json({ error: "Approval requires explicit verification of asset, destination, exact amount and confirmations." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reviewer = await client.query("SELECT id,email FROM accounts WHERE id=$1 AND disabled_at IS NULL", [req.account.account_id]);
    if (!reviewer.rowCount || !isReviewer(reviewer.rows[0].email)) { await client.query("ROLLBACK"); return res.status(403).json({ error: "Authorised payment reviewer access required." }); }
    const found = await client.query("SELECT p.*,i.account_id,i.plan,i.billing_interval,i.amount_minor,i.currency,i.status AS invoice_status FROM manual_usdt_payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.invoice_id=$1 FOR UPDATE OF p,i", [req.params.invoiceId]);
    if (!found.rowCount || found.rows[0].status !== "submitted" || found.rows[0].invoice_status !== "pending") { await client.query("ROLLBACK"); return res.status(409).json({ error: "This payment is not awaiting review." }); }
    const payment = found.rows[0];
    if (decision === "approve") {
      if (req.body.verified_network !== payment.network_id || req.body.verified_asset_id !== payment.asset_id || req.body.verified_destination.toLowerCase() !== payment.receiving_address.toLowerCase() || !sameAmount(req.body.verified_amount, payment.amount) || req.body.confirmations < payment.confirmations_required) { await client.query("ROLLBACK"); return res.status(409).json({ error: "Verified asset, destination and amount must exactly match the invoice." }); }
      const duplicate = await client.query("SELECT invoice_id FROM manual_usdt_payments WHERE network_id=$1 AND lower(tx_hash)=lower($2) AND invoice_id<>$3", [payment.network_id,payment.tx_hash,payment.invoice_id]);
      if (duplicate.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({ error: "This transaction hash has already been used." }); }
      await client.query("UPDATE manual_usdt_payments SET status='approved',reviewed_at=now(),reviewer_account_id=$1,review_notes=$2,verified_confirmations=$3 WHERE invoice_id=$4", [req.account.account_id,notes,req.body.confirmations,payment.invoice_id]);
      await client.query("UPDATE invoices SET status='paid',verified_at=now() WHERE id=$1", [payment.invoice_id]);
      await client.query("UPDATE subscriptions SET status='cancelled' WHERE account_id=$1 AND status='active'", [payment.account_id]);
      await client.query("INSERT INTO subscriptions(account_id,plan,status,billing_interval,currency,amount_minor,current_period_end) VALUES($1,$2,'active','monthly',$3,$4,now()+interval '1 month')", [payment.account_id,payment.plan,payment.currency,payment.amount_minor]);
      await client.query("INSERT INTO payment_events(provider,event_id,invoice_id,payload_hash) VALUES('trust_wallet_usdt',$1,$2,$3)", [payment.network_id + ":" + payment.tx_hash.toLowerCase(),payment.invoice_id,sha256(JSON.stringify({network:payment.network_id,tx_hash:payment.tx_hash,reviewer:req.account.account_id}))]);
      await client.query("INSERT INTO audit_events(account_id,event_type,metadata) VALUES($1,'billing.usdt_payment_approved',$2)", [payment.account_id,JSON.stringify({invoice_id:payment.invoice_id,network:payment.network_id,tx_hash:payment.tx_hash,reviewer:req.account.account_id,confirmations:req.body.confirmations,notes})]);
    } else {
      await client.query("UPDATE manual_usdt_payments SET status='rejected',reviewed_at=now(),reviewer_account_id=$1,review_notes=$2 WHERE invoice_id=$3", [req.account.account_id,notes,payment.invoice_id]);
      await client.query("UPDATE invoices SET status='failed' WHERE id=$1", [payment.invoice_id]);
      await client.query("INSERT INTO audit_events(account_id,event_type,metadata) VALUES($1,'billing.usdt_payment_rejected',$2)", [payment.account_id,JSON.stringify({invoice_id:payment.invoice_id,network:payment.network_id,tx_hash:payment.tx_hash,reviewer:req.account.account_id,notes})]);
    }
    await client.query("COMMIT");
    res.json({ decided: true, decision, subscription_activated: decision === "approve" });
  } catch (error) { await client.query("ROLLBACK"); next(error); } finally { client.release(); }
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
const staticDir = process.env.STATIC_DIR || join(process.cwd(), "public");
if (existsSync(join(staticDir, "index.html"))) {
  app.use(express.static(staticDir, { index: false, etag: true, maxAge: production ? "1h" : 0 }));
  app.get(new RegExp("^(?!/api(?:/|$)).*"), (_req, res) => res.sendFile(join(staticDir, "index.html")));
}

app.use((error, _req, res, _next) => {
  console.error("API request failed", { name: error?.name, message: production ? "Internal server error" : error?.message });
  if (res.headersSent) return;
  res.status(500).json({ error: "The request could not be completed." });
});
const server = app.listen(Number(process.env.PORT || 8080), () => console.info(`INFINITY SHEETS API listening on ${process.env.PORT || 8080}`));
for (const signal of ["SIGTERM","SIGINT"]) process.on(signal, () => server.close(async () => { await pool.end(); process.exit(0); }));
export { app };
