-- Stage 1: identity, permissions, sessions, settings, audit.
-- Timestamps are UTC ISO-8601 text. Booleans are 0/1 integers.

CREATE TABLE roles (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  is_owner    INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0,1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

CREATE TABLE permissions (
  code         TEXT PRIMARY KEY,
  module       TEXT NOT NULL,
  is_available INTEGER NOT NULL CHECK (is_available IN (0,1))
) STRICT;

CREATE TABLE role_permissions (
  role_id         INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_code TEXT    NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_code)
) STRICT;

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY,
  username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name         TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  role_id              INTEGER NOT NULL REFERENCES roles(id),
  is_active            INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
) STRICT;
CREATE INDEX idx_users_role ON users(role_id);

-- Per-user exceptions on top of the role: allowed = 1 grants, 0 denies.
CREATE TABLE user_permissions (
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_code TEXT    NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  allowed         INTEGER NOT NULL CHECK (allowed IN (0,1)),
  PRIMARY KEY (user_id, permission_code)
) STRICT;

-- Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token   TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  id           INTEGER PRIMARY KEY,
  username     TEXT NOT NULL,
  ip           TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_attempts_user ON login_attempts(username, ip, attempted_at);
CREATE INDEX idx_attempts_ip ON login_attempts(ip, attempted_at);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
) STRICT;

CREATE TABLE audit_log (
  id            INTEGER PRIMARY KEY,
  occurred_at   TEXT NOT NULL,
  actor_user_id INTEGER REFERENCES users(id),
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT,
  details       TEXT,
  ip            TEXT
) STRICT;
CREATE INDEX idx_audit_time ON audit_log(occurred_at);
CREATE INDEX idx_audit_action ON audit_log(action, id);

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
