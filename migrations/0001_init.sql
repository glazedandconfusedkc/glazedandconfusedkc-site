-- Glazed & Confused KC order system. One small D1 (SQLite) database on Cloudflare's free plan.

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT UNIQUE,                 -- '0042', shown as #0042
  idem_key TEXT UNIQUE,                 -- one per form session: blocks double-submits
  created_at INTEGER NOT NULL,          -- UTC milliseconds
  week_key TEXT NOT NULL,               -- which bake week (announce time)
  flavor_no INTEGER, flavor_name TEXT,
  bake_day_id TEXT NOT NULL, bake_day_label TEXT, bake_date TEXT,
  stop_id TEXT, stop_where TEXT, stop_when TEXT,
  name TEXT NOT NULL, phone TEXT NOT NULL,          -- phone stored as 10 digits
  qty_flavor INTEGER NOT NULL DEFAULT 0, qty_og INTEGER NOT NULL DEFAULT 0,
  rolls INTEGER NOT NULL, total INTEGER NOT NULL, price_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | confirmed | completed | canceled
  paid INTEGER NOT NULL DEFAULT 0,                 -- 0 unpaid, 1 paid (Carlos marks it)
  admin_note TEXT,
  email_status TEXT NOT NULL DEFAULT 'pending',    -- pending | sending | sent | failed
  email_attempts INTEGER NOT NULL DEFAULT 0, email_claimed_at INTEGER, email_error TEXT, email_sent_at INTEGER,
  sms_status TEXT NOT NULL DEFAULT 'pending',
  sms_attempts INTEGER NOT NULL DEFAULT 0, sms_claimed_at INTEGER, sms_error TEXT, sms_sent_at INTEGER,
  ip_hash TEXT,
  test INTEGER NOT NULL DEFAULT 0                  -- 1 = test order (test site only)
);
CREATE INDEX IF NOT EXISTS orders_day ON orders (week_key, bake_day_id, status);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);
CREATE INDEX IF NOT EXISTS orders_phone ON orders (phone, created_at);
CREATE INDEX IF NOT EXISTS orders_ip ON orders (ip_hash, created_at);

-- Settings Carlos changes in /admin (override the defaults in shared/week.ts).
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- Confused Cast hearts: one vote per browser per flavor.
CREATE TABLE IF NOT EXISTS votes (
  voter TEXT NOT NULL, flavor_no INTEGER NOT NULL, created_at INTEGER NOT NULL, ip_hash TEXT,
  PRIMARY KEY (voter, flavor_no)
);
CREATE INDEX IF NOT EXISTS votes_ip ON votes (ip_hash, created_at);

-- Event log: failed notifications, admin logins, test-mode notification copies.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT
);
CREATE INDEX IF NOT EXISTS events_kind ON events (kind, at);
