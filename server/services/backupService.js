import { backup, DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Throws unless the file is a healthy LoomBook database. */
export function verifyDatabaseFile(file) {
  if (!existsSync(file)) throw new Error(`File not found: ${file}`);
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('integrity check failed');
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('foreign key check failed');
    const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('schema_migrations', 'users', 'audit_log')").get().n;
    if (tables !== 3) throw new Error('not a LoomBook database');
  } catch (error) {
    throw new Error(`Invalid backup ${file}: ${error.message}`);
  } finally {
    db?.close();
  }
}

/** Safe while the server is running (SQLite online backup). */
export async function createBackup(databaseFile, backupDir) {
  if (!existsSync(databaseFile)) throw new Error(`No database at ${databaseFile}`);
  mkdirSync(backupDir, { recursive: true });
  const target = join(backupDir, `loombook-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  const source = new DatabaseSync(databaseFile);
  try {
    await backup(source, target);
  } finally {
    source.close();
  }
  verifyDatabaseFile(target);
  return target;
}

/** Refuses when another process (normally the running server) has the database open. */
function assertNotInUse(databaseFile) {
  const db = new DatabaseSync(databaseFile);
  try {
    db.exec('PRAGMA locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE');
    db.exec('COMMIT');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (error) {
    if (/locked|busy/i.test(error.message)) {
      throw new Error('The database is in use. Stop the LoomBook server, then restore again.');
    }
    // A damaged file cannot be locked or checkpointed; it is still set aside below.
  } finally {
    db.close();
  }
}

/** The server must be stopped. The replaced database is kept next to the original. */
export function restoreBackup(backupFile, databaseFile) {
  verifyDatabaseFile(backupFile);
  if (existsSync(databaseFile)) assertNotInUse(databaseFile);
  const staged = `${databaseFile}.restoring`;
  copyFileSync(backupFile, staged);
  let previous = null;
  if (existsSync(databaseFile)) {
    previous = `${databaseFile}.before-restore-${Date.now()}`;
    renameSync(databaseFile, previous);
  }
  rmSync(`${databaseFile}-wal`, { force: true });
  rmSync(`${databaseFile}-shm`, { force: true });
  renameSync(staged, databaseFile);
  return previous;
}
