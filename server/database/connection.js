import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  return db;
}

/** Runs fn inside BEGIN IMMEDIATE. fn must be synchronous so the transaction stays short. */
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      throw new Error('Transaction callbacks must be synchronous');
    }
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Applies *.sql files in name order, once each. A changed applied file stops startup. */
export function migrate(db, directory) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT`);
  const known = new Map(db.prepare('SELECT name, checksum FROM schema_migrations').all()
    .map((row) => [row.name, row.checksum]));
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();

  for (const name of known.keys()) {
    if (!files.includes(name)) throw new Error(`Database has migration ${name} that this code does not. Use a newer build.`);
  }

  const applied = [];
  for (const name of files) {
    // Normalise line endings so a Windows checkout does not change the checksum.
    const sql = readFileSync(join(directory, name), 'utf8').replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (known.has(name)) {
      if (known.get(name) !== checksum) throw new Error(`Applied migration ${name} was modified.`);
      continue;
    }
    transaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)')
        .run(name, checksum, new Date().toISOString());
    });
    applied.push(name);
  }
  return applied;
}
