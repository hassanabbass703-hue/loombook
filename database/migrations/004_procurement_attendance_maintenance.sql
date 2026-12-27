CREATE TABLE purchase_orders (
  id INTEGER PRIMARY KEY,
  no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  party_id INTEGER NOT NULL REFERENCES parties(id),
  yarn TEXT NOT NULL,
  count TEXT NOT NULL,
  ordered_g INTEGER NOT NULL CHECK (ordered_g > 0),
  received_g INTEGER NOT NULL DEFAULT 0 CHECK (received_g >= 0 AND received_g <= ordered_g),
  rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
  expected TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','received','closed','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE attendance (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  worker_id INTEGER NOT NULL REFERENCES workers(id),
  status TEXT NOT NULL CHECK (status IN ('present','absent','leave','half')),
  marked_by INTEGER NOT NULL REFERENCES users(id),
  marked_at TEXT NOT NULL,
  UNIQUE (date, worker_id)
) STRICT;

CREATE TABLE maintenance (
  id INTEGER PRIMARY KEY,
  loom_id INTEGER NOT NULL REFERENCES looms(id),
  title TEXT NOT NULL,
  due TEXT NOT NULL,
  done_on TEXT,
  cost_paisa INTEGER CHECK (cost_paisa IS NULL OR cost_paisa >= 0),
  note TEXT NOT NULL DEFAULT '',
  repeat_days INTEGER CHECK (repeat_days IS NULL OR repeat_days BETWEEN 1 AND 730),
  created_at TEXT NOT NULL
) STRICT;
