-- Operations and accounting. Integer units: grams (_g), millimetres (_mm), paisa (_paisa).

CREATE TABLE parties (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) > 0),
  name_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('customer','supplier','both','other')),
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '',
  credit_limit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit_paisa >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY,
  no TEXT NOT NULL UNIQUE,
  party_id INTEGER NOT NULL REFERENCES parties(id),
  fabric TEXT NOT NULL,
  planned_mm INTEGER NOT NULL CHECK (planned_mm > 0),
  required_g INTEGER NOT NULL DEFAULT 0 CHECK (required_g >= 0),
  rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
  est_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (est_cost_paisa >= 0),
  due TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','approved','in_progress','completed','settled','cancelled')),
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_jobs_status ON jobs(status, due);

CREATE TABLE lots (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  yarn TEXT NOT NULL, count TEXT NOT NULL,
  owner TEXT NOT NULL CHECK (owner IN ('mill','customer')),
  party_id INTEGER REFERENCES parties(id),
  location TEXT NOT NULL DEFAULT '',
  reorder_g INTEGER NOT NULL DEFAULT 0 CHECK (reorder_g >= 0),
  created_at TEXT NOT NULL,
  CHECK (owner = 'mill' OR party_id IS NOT NULL)
) STRICT;

CREATE TABLE moves (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  lot_id INTEGER NOT NULL REFERENCES lots(id),
  type TEXT NOT NULL CHECK (type IN ('receipt','issue','return','adjust')),
  g INTEGER NOT NULL CHECK (g <> 0),
  value_paisa INTEGER NOT NULL,
  job_id INTEGER REFERENCES jobs(id),
  ref TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_moves_lot ON moves(lot_id);
CREATE INDEX idx_moves_job ON moves(job_id);
CREATE INDEX idx_moves_date ON moves(date);
CREATE UNIQUE INDEX uq_moves_ref ON moves(lot_id, type, ref) WHERE ref <> '';
CREATE TRIGGER moves_no_update BEFORE UPDATE ON moves BEGIN SELECT RAISE(ABORT, 'stock ledger is append-only'); END;
CREATE TRIGGER moves_no_delete BEFORE DELETE ON moves BEGIN SELECT RAISE(ABORT, 'stock ledger is append-only'); END;

CREATE TABLE looms (
  id INTEGER PRIMARY KEY,
  no INTEGER NOT NULL UNIQUE CHECK (no > 0),
  hall TEXT NOT NULL, grp TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('running','idle','maintenance'))
) STRICT;

CREATE TABLE loom_events (
  id INTEGER PRIMARY KEY,
  loom_id INTEGER NOT NULL REFERENCES looms(id),
  status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL, user_id INTEGER REFERENCES users(id)
) STRICT;
CREATE INDEX idx_loom_events ON loom_events(loom_id, id);

CREATE TABLE workers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
) STRICT;

CREATE TABLE production (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('day','night')),
  loom_id INTEGER NOT NULL REFERENCES looms(id),
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  worker_id INTEGER NOT NULL REFERENCES workers(id),
  mm INTEGER NOT NULL CHECK (mm > 0),
  rej_mm INTEGER NOT NULL DEFAULT 0 CHECK (rej_mm >= 0 AND rej_mm <= mm),
  void_reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX uq_production ON production(date, shift, loom_id, job_id, worker_id) WHERE void_reason = '';
CREATE INDEX idx_production_date ON production(date);
CREATE INDEX idx_production_job ON production(job_id);

CREATE TABLE inspections (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id),
  date TEXT NOT NULL, grade TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('passed','failed')),
  notes TEXT NOT NULL DEFAULT '', user_id INTEGER REFERENCES users(id)
) STRICT;
CREATE INDEX idx_inspections_job ON inspections(job_id, id);

CREATE TABLE rates (
  id INTEGER PRIMARY KEY, paisa INTEGER NOT NULL CHECK (paisa > 0), from_date TEXT NOT NULL,
  worker_id INTEGER REFERENCES workers(id), loom_id INTEGER REFERENCES looms(id),
  job_id INTEGER REFERENCES jobs(id), fabric TEXT NOT NULL DEFAULT '',
  approved_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;

CREATE TABLE wages (
  id INTEGER PRIMARY KEY, worker_id INTEGER NOT NULL REFERENCES workers(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('gross','accepted')),
  gross_paisa INTEGER NOT NULL, adj_paisa INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  total_paisa INTEGER NOT NULL CHECK (total_paisa >= 0),
  status TEXT NOT NULL CHECK (status IN ('draft','approved','paid','cancelled')),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE wage_lines (
  id INTEGER PRIMARY KEY, wage_id INTEGER NOT NULL REFERENCES wages(id),
  production_id INTEGER NOT NULL REFERENCES production(id),
  mm INTEGER NOT NULL, rate_paisa INTEGER NOT NULL, amount_paisa INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
) STRICT;
-- A production entry can be on only one live wage statement.
CREATE UNIQUE INDEX uq_wage_line ON wage_lines(production_id) WHERE active = 1;
CREATE INDEX idx_wage_lines ON wage_lines(wage_id);

CREATE TABLE recons (
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id), data TEXT NOT NULL, note TEXT NOT NULL,
  at TEXT NOT NULL, user_id INTEGER REFERENCES users(id)
) STRICT;

CREATE TABLE deliveries (
  id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, job_id INTEGER NOT NULL REFERENCES jobs(id),
  date TEXT NOT NULL, mm INTEGER NOT NULL CHECK (mm > 0), invoiced INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_deliveries_job ON deliveries(job_id);

CREATE TABLE accounts (
  code TEXT PRIMARY KEY, name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense'))
) STRICT;
INSERT INTO accounts VALUES
 ('1000','Cash','asset'), ('1010','Bank','asset'), ('1100','Accounts receivable','asset'),
 ('1200','Yarn inventory','asset'), ('1210','Work in progress','asset'),
 ('2000','Accounts payable','liability'), ('2100','Wages payable','liability'),
 ('3000','Opening balance equity','equity'), ('4000','Job work income','income'),
 ('5000','Cost of jobs','expense'), ('5100','Stock adjustments','expense'), ('6100','Wage adjustments','expense');

CREATE TABLE journals (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, memo TEXT NOT NULL,
  source_type TEXT NOT NULL, source_id INTEGER, reversal_of INTEGER UNIQUE REFERENCES journals(id),
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_journals_source ON journals(source_type, source_id);

CREATE TABLE journal_lines (
  id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL REFERENCES journals(id),
  account TEXT NOT NULL REFERENCES accounts(code),
  party_id INTEGER REFERENCES parties(id), job_id INTEGER REFERENCES jobs(id),
  debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
  credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
  CHECK ((debit_paisa = 0) <> (credit_paisa = 0))
) STRICT;
CREATE INDEX idx_lines_journal ON journal_lines(journal_id);
CREATE INDEX idx_lines_account ON journal_lines(account, party_id);
CREATE INDEX idx_lines_job ON journal_lines(job_id);
CREATE TRIGGER journals_no_update BEFORE UPDATE ON journals BEGIN SELECT RAISE(ABORT, 'posted journals are immutable'); END;
CREATE TRIGGER journals_no_delete BEFORE DELETE ON journals BEGIN SELECT RAISE(ABORT, 'posted journals are immutable'); END;
CREATE TRIGGER lines_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT, 'posted journals are immutable'); END;
CREATE TRIGGER lines_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT, 'posted journals are immutable'); END;

CREATE TABLE sequences (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;

CREATE TABLE idempotency (
  user_id INTEGER NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL,
  response TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (user_id, key)
) STRICT;
