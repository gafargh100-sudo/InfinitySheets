CREATE TABLE IF NOT EXISTS manual_usdt_payments (
  invoice_id uuid PRIMARY KEY REFERENCES invoices(id) ON DELETE CASCADE,
  network_id text NOT NULL,
  network_label text NOT NULL,
  asset_id text NOT NULL,
  receiving_address text NOT NULL,
  amount numeric(20,8) NOT NULL CHECK (amount > 0),
  confirmations_required integer NOT NULL CHECK (confirmations_required > 0),
  tx_hash text,
  status text NOT NULL CHECK (status IN ('awaiting_payment','submitted','approved','rejected')),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  review_notes text,
  verified_confirmations integer CHECK (verified_confirmations IS NULL OR verified_confirmations >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS manual_usdt_network_tx_unique
  ON manual_usdt_payments(network_id, lower(tx_hash)) WHERE tx_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS manual_usdt_review_queue_idx
  ON manual_usdt_payments(status, submitted_at) WHERE status='submitted';
