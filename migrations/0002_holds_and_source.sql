-- Rolls Carlos sets aside by hand (coworkers, businesses, walk-ups). They count against the day's limits.
CREATE TABLE IF NOT EXISTS holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  week_key TEXT NOT NULL,
  bake_day_id TEXT NOT NULL,
  kind TEXT NOT NULL,                       -- coworkers | business | walkup | other
  label TEXT,
  qty_flavor INTEGER NOT NULL DEFAULT 0,
  qty_og INTEGER NOT NULL DEFAULT 0,
  released_at INTEGER                       -- set when Carlos releases the rolls; the row is kept as history
);
CREATE INDEX IF NOT EXISTS holds_day ON holds (week_key, bake_day_id, released_at);

-- Where an order came from: web (the form) | manual (typed in by Carlos) | backup (typed in from a backup email).
ALTER TABLE orders ADD COLUMN source TEXT NOT NULL DEFAULT 'web';
