import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { keyedHash, randomToken, sha256 } from "../src/security.mjs";

const enabled = Boolean(process.env.DATABASE_URL);
const { Pool } = pg;
const network = {
  id: "test-evm",
  label: "Test EVM",
  address: "0x1111111111111111111111111111111111111111",
  asset_id: "0x2222222222222222222222222222222222222222",
  confirmations: 12,
  explorer_tx_url: "https://explorer.invalid/tx/{tx}",
  enabled: true,
};

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("manual USDT payment flow enforces ownership, verification and atomic activation", { skip: !enabled }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: false });
  let child;
  let base;
  const secret = "integration-session-secret-at-least-32-characters";
  const otpSecret = "integration-otp-secret-at-least-32-characters";
  const reviewerEmail = "payments-reviewer@example.test";
  const buyerEmail = "buyer-one@example.test";
  const otherEmail = "buyer-two@example.test";

  try {
    for (const name of ["001_initial.sql", "002_manual_usdt.sql"]) {
      await pool.query(await readFile(new URL("../migrations/" + name, import.meta.url), "utf8"));
    }
    await pool.query("TRUNCATE payment_events, manual_usdt_payments, invoices, subscriptions, sessions, email_codes, oauth_identities, newsletter_consents, encrypted_objects, audit_events, accounts RESTART IDENTITY CASCADE");

    async function account(email) {
      const inserted = await pool.query("INSERT INTO accounts(email,email_verified_at) VALUES($1,now()) RETURNING id", [email]);
      const id = inserted.rows[0].id;
      const token = randomToken();
      const csrf = keyedHash("csrf:" + token, secret);
      await pool.query("INSERT INTO sessions(token_hash,account_id,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')", [keyedHash(token, secret), id, sha256(csrf)]);
      return { id, email, cookie: `infinity_session=${token}; infinity_csrf=${csrf}`, csrf };
    }

    const buyer = await account(buyerEmail);
    const other = await account(otherEmail);
    const reviewer = await account(reviewerEmail);
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ["src/server.mjs"], {
      cwd: new URL("..", import.meta.url),
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(port),
        APP_ORIGIN: base,
        DATABASE_URL: process.env.DATABASE_URL,
        PGSSL: "disable",
        SESSION_SECRET: secret,
        OTP_SECRET: otpSecret,
        BILLING_INTERVAL: "monthly",
        FLW_SECRET_KEY: "test-flutterwave-secret",
        FLW_SECRET_HASH: "test-flutterwave-webhook-secret",
        FLW_REDIRECT_URL: base + "/billing/return",
        NODE_OPTIONS: "--import=./test-support/mock-flutterwave.mjs",
        USDT_REVIEWER_EMAILS: reviewerEmail,
        USDT_NETWORKS_JSON: JSON.stringify([network]),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk) => { output += chunk.toString(); });

    async function waitReady() {
      for (let i = 0; i < 80; i += 1) {
        if (child.exitCode !== null) throw new Error("API exited before readiness: " + output);
        try {
          const response = await fetch(base + "/api/health");
          if (response.ok) return;
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error("API did not become ready: " + output);
    }
    await waitReady();

    async function request(path, session, { method = "GET", body } = {}) {
      const headers = { cookie: session.cookie };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (method !== "GET") headers["x-csrf-token"] = session.csrf;
      const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }
    async function invoice(session, plan = "ultra") {
      return request("/api/billing/usdt/invoices", session, { method: "POST", body: { plan, network: network.id, amount: "0.01" } });
    }
    await t.test("encrypted workspace objects are private, account-scoped and CSRF-protected", async () => {
      const objectId = "workbook-primary";
      const plaintextMarker = "never-store-this-workbook-in-plaintext";
      const envelope = {
        version: 1,
        algorithm: "xchacha20-poly1305",
        nonce: "dGVzdC1ub25jZS0xMjM0NTY3ODkwMTIzNDU2",
        ciphertext: Buffer.from(plaintextMarker, "utf8").toString("base64"),
        wrappedKey: JSON.stringify({ version: 1, kdf: "scrypt", wrappedKey: "wrapped-key-only" }),
      };
      const saved = await request(`/api/workspace/objects/${objectId}`, buyer, { method: "PUT", body: { envelope } });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.saved, true);

      const listed = await request("/api/workspace/objects", buyer);
      assert.equal(listed.status, 200);
      const record = listed.body.objects.find((item) => item.object_id === objectId);
      assert.ok(record);
      assert.deepEqual(record.envelope, envelope);
      assert.equal(JSON.stringify(listed.body).includes(plaintextMarker), false);

      const databaseRecord = await pool.query(
        "SELECT envelope::text AS envelope FROM encrypted_objects WHERE account_id=$1 AND object_id=$2",
        [buyer.id, objectId],
      );
      assert.equal(databaseRecord.rowCount, 1);
      assert.equal(databaseRecord.rows[0].envelope.includes(plaintextMarker), false);

      const otherAccountList = await request("/api/workspace/objects", other);
      assert.equal(otherAccountList.status, 200);
      assert.equal(otherAccountList.body.objects.some((item) => item.object_id === objectId), false);

      const invalid = await request(`/api/workspace/objects/${objectId}`, buyer, {
        method: "PUT",
        body: { envelope: { ...envelope, version: 2 } },
      });
      assert.equal(invalid.status, 400);

      const missingCsrf = await fetch(base + `/api/workspace/objects/${objectId}`, {
        method: "PUT",
        headers: { cookie: buyer.cookie, "content-type": "application/json" },
        body: JSON.stringify({ envelope }),
      });
      assert.equal(missingCsrf.status, 403);

      const foreignDelete = await request(`/api/workspace/objects/${objectId}`, other, { method: "DELETE" });
      assert.equal(foreignDelete.status, 200);
      const stillOwned = await request("/api/workspace/objects", buyer);
      assert.ok(stillOwned.body.objects.some((item) => item.object_id === objectId));

      const deleted = await request(`/api/workspace/objects/${objectId}`, buyer, { method: "DELETE" });
      assert.equal(deleted.status, 200);
      const afterDelete = await request("/api/workspace/objects", buyer);
      assert.equal(afterDelete.body.objects.some((item) => item.object_id === objectId), false);
    });

    const firstHash = "a".repeat(64);
    const secondHash = "b".repeat(64);

    await t.test("enabled network and server-priced invoice", async () => {
      const listed = await request("/api/billing/usdt/networks", buyer);
      assert.equal(listed.status, 200);
      assert.equal(listed.body.enabled, true);
      assert.equal(listed.body.networks[0].asset_id, network.asset_id);
      const badPlan = await request("/api/billing/usdt/invoices", buyer, { method: "POST", body: { plan: "free", network: network.id } });
      assert.equal(badPlan.status, 400);
      const badNetwork = await request("/api/billing/usdt/invoices", buyer, { method: "POST", body: { plan: "ultra", network: "not-enabled" } });
      assert.equal(badNetwork.status, 503);
      const created = await invoice(buyer);
      assert.equal(created.status, 201);
      assert.equal(created.body.amount, "5.00");
      assert.equal(created.body.asset_id, network.asset_id);
      assert.equal(created.body.receiving_address, network.address);
    });

    const first = await invoice(buyer);
    assert.equal(first.status, 201);
    const firstId = first.body.invoice_id;
    await t.test("transaction submission, ownership and no early entitlement", async () => {
      const invalid = await request(`/api/billing/usdt/invoices/${firstId}/submit`, buyer, { method: "POST", body: { transaction_hash: "short" } });
      assert.equal(invalid.status, 400);
      const submitted = await request(`/api/billing/usdt/invoices/${firstId}/submit`, buyer, { method: "POST", body: { transaction_hash: firstHash } });
      assert.equal(submitted.status, 200);
      assert.equal(submitted.body.status, "under_review");
      const foreign = await request(`/api/billing/usdt/invoices/${firstId}`, other);
      assert.equal(foreign.status, 404);
      const status = await request(`/api/billing/usdt/invoices/${firstId}`, buyer);
      assert.equal(status.body.invoice_status, "pending");
      assert.equal(status.body.payment_status, "submitted");
      const subs = await pool.query("SELECT id FROM subscriptions WHERE account_id=$1 AND status='active'", [buyer.id]);
      assert.equal(subs.rowCount, 0);
    });

    await t.test("duplicate transaction hash is rejected for the same network", async () => {
      const second = await invoice(other);
      assert.equal(second.status, 201);
      const duplicate = await request(`/api/billing/usdt/invoices/${second.body.invoice_id}/submit`, other, { method: "POST", body: { transaction_hash: firstHash } });
      assert.equal(duplicate.status, 409);
      const unique = await request(`/api/billing/usdt/invoices/${second.body.invoice_id}/submit`, other, { method: "POST", body: { transaction_hash: secondHash } });
      assert.equal(unique.status, 200);
    });

    await t.test("reviewer authorization and exact approval attestations", async () => {
      const forbidden = await request("/api/admin/usdt/reviews", buyer);
      assert.equal(forbidden.status, 403);
      const queue = await request("/api/admin/usdt/reviews", reviewer);
      assert.equal(queue.status, 200);
      assert.ok(queue.body.reviews.some((item) => item.invoice_id === firstId));
      const path = `/api/admin/usdt/reviews/${firstId}/decision`;
      const baseApproval = {
        decision: "approve",
        notes: "Verified against the test chain explorer.",
        verified: true,
        verified_success: true,
        verified_network: network.id,
        verified_asset_id: network.asset_id,
        verified_destination: network.address,
        verified_amount: "5.00",
        confirmations: 12,
      };
      const missing = await request(path, reviewer, { method: "POST", body: { decision: "approve", notes: "Missing attestations" } });
      assert.equal(missing.status, 400);
      for (const override of [
        { verified_network: "wrong-network" },
        { verified_asset_id: "wrong-asset" },
        { verified_destination: "0x3333333333333333333333333333333333333333" },
        { verified_amount: "4.99" },
        { confirmations: 11 },
      ]) {
        const mismatch = await request(path, reviewer, { method: "POST", body: { ...baseApproval, ...override } });
        assert.equal(mismatch.status, 409);
      }
      const approved = await request(path, reviewer, { method: "POST", body: baseApproval });
      assert.equal(approved.status, 200);
      assert.equal(approved.body.subscription_activated, true);
      const duplicateDecision = await request(path, reviewer, { method: "POST", body: baseApproval });
      assert.equal(duplicateDecision.status, 409);
      const [invoiceRow, paymentRow, entitlement] = await Promise.all([
        pool.query("SELECT status FROM invoices WHERE id=$1", [firstId]),
        pool.query("SELECT status,verified_confirmations FROM manual_usdt_payments WHERE invoice_id=$1", [firstId]),
        pool.query("SELECT plan FROM subscriptions WHERE account_id=$1 AND status='active'", [buyer.id]),
      ]);
      assert.equal(invoiceRow.rows[0].status, "paid");
      assert.equal(paymentRow.rows[0].status, "approved");
      assert.equal(paymentRow.rows[0].verified_confirmations, 12);
      assert.equal(entitlement.rows[0].plan, "ultra");
    });


    await t.test("Flutterwave checkout and signed webhook activate only a verified payment", async () => {
      const checkout = await request("/api/billing/checkout", other, {
        method: "POST",
        body: { plan: "ultra_plus" },
      });
      assert.equal(checkout.status, 200);
      assert.equal(checkout.body.checkout_url, "https://checkout.example.test/session");
      const invoice = await pool.query("SELECT * FROM invoices WHERE id=$1", [checkout.body.invoice_id]);
      assert.equal(invoice.rows[0].amount_minor, "1000");
      assert.equal(invoice.rows[0].status, "pending");

      const webhook = (id, signature = "test-flutterwave-webhook-secret") => fetch(base + "/api/billing/flutterwave/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "verif-hash": signature },
        body: JSON.stringify({ data: { id, tx_ref: invoice.rows[0].provider_reference } }),
      });

      assert.equal((await webhook("tx-flw-good", "invalid-signature")).status, 401);
      assert.equal((await webhook("tx-flw-wrong-amount")).status, 409);
      const unchanged = await pool.query("SELECT status FROM invoices WHERE id=$1", [checkout.body.invoice_id]);
      assert.equal(unchanged.rows[0].status, "pending");
      const notActivated = await pool.query("SELECT id FROM subscriptions WHERE account_id=$1 AND status='active'", [other.id]);
      assert.equal(notActivated.rowCount, 0);

      assert.equal((await webhook("tx-flw-good")).status, 200);
      assert.equal((await webhook("tx-flw-good")).status, 200);
      const [paid, subscriptions, events] = await Promise.all([
        pool.query("SELECT status FROM invoices WHERE id=$1", [checkout.body.invoice_id]),
        pool.query("SELECT plan FROM subscriptions WHERE account_id=$1 AND status='active'", [other.id]),
        pool.query("SELECT event_id FROM payment_events WHERE provider='flutterwave' AND invoice_id=$1", [checkout.body.invoice_id]),
      ]);
      assert.equal(paid.rows[0].status, "paid");
      assert.equal(subscriptions.rowCount, 1);
      assert.equal(subscriptions.rows[0].plan, "ultra_plus");
      assert.equal(events.rowCount, 1);
    });

    await t.test("rejection does not activate a subscription", async () => {
      const rejectBuyer = await account("buyer-three@example.test");
      const rejectedInvoice = await invoice(rejectBuyer, "ultra_plus");
      assert.equal(rejectedInvoice.status, 201);
      const hash = "c".repeat(64);
      const submit = await request(`/api/billing/usdt/invoices/${rejectedInvoice.body.invoice_id}/submit`, rejectBuyer, { method: "POST", body: { transaction_hash: hash } });
      assert.equal(submit.status, 200);
      const rejected = await request(`/api/admin/usdt/reviews/${rejectedInvoice.body.invoice_id}/decision`, reviewer, { method: "POST", body: { decision: "reject", notes: "Payment could not be verified." } });
      assert.equal(rejected.status, 200);
      assert.equal(rejected.body.subscription_activated, false);
      const [invoiceRow, paymentRow, subs] = await Promise.all([
        pool.query("SELECT status FROM invoices WHERE id=$1", [rejectedInvoice.body.invoice_id]),
        pool.query("SELECT status FROM manual_usdt_payments WHERE invoice_id=$1", [rejectedInvoice.body.invoice_id]),
        pool.query("SELECT id FROM subscriptions WHERE account_id=$1 AND status='active'", [rejectBuyer.id]),
      ]);
      assert.equal(invoiceRow.rows[0].status, "failed");
      assert.equal(paymentRow.rows[0].status, "rejected");
      assert.equal(subs.rowCount, 0);
    });
  } finally {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    await pool.end();
  }
});
